import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { comments, reports, users, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { revokeAllUserSessions } from '@/lib/auth/session';
import { sanitizeText } from '@/lib/security/sanitize';
import { moderateReportSchema } from '@/lib/validation/schemas';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    requireRoles: ['MODERATOR', 'ADMIN'],
    rateLimit: { bucket: 'moderation:act', limit: 60, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return jsonError('Invalid report ID format.', 'INVALID_ID', 400);
    }

    const body = await request.json();
    const parsed = moderateReportSchema.parse(body);
    const db = getDb();

    const [report] = await db.select().from(reports).where(eq(reports.id, id)).limit(1);
    if (!report) {
      return jsonError('Report not found.', 'NOT_FOUND', 404);
    }

    const moderator = guard.user!;
    const cleanNote = parsed.resolutionNote ? sanitizeText(parsed.resolutionNote, 300) : null;

    if (parsed.action === 'suspend_user' && report.targetUserId) {
      const [targetUser] = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, report.targetUserId))
        .limit(1);

      if (targetUser?.role === 'ADMIN') {
        return jsonError('Cannot suspend an administrator account.', 'FORBIDDEN_TARGET_ADMIN', 403);
      }
      if (targetUser?.role === 'MODERATOR' && moderator.role !== 'ADMIN') {
        return jsonError('Only ADMIN can suspend a moderator.', 'FORBIDDEN_TARGET_MOD', 403);
      }
    }

    const updatedReport = await db.transaction(async (tx) => {
      if (parsed.action === 'remove_target') {
        if (report.targetVideoId) {
          await tx
            .update(videos)
            .set({ isHidden: true, updatedAt: new Date() })
            .where(eq(videos.id, report.targetVideoId));
        }
        if (report.targetCommentId) {
          await tx
            .update(comments)
            .set({ isHidden: true })
            .where(eq(comments.id, report.targetCommentId));
        }
      } else if (parsed.action === 'suspend_user' && report.targetUserId) {
        await tx
          .update(users)
          .set({ isSuspended: true, updatedAt: new Date() })
          .where(eq(users.id, report.targetUserId));
      }

      const [updated] = await tx
        .update(reports)
        .set({
          status: parsed.action === 'dismiss' ? 'dismissed' : 'resolved',
          reviewedById: moderator.id,
          resolutionNote: cleanNote ?? parsed.action,
          reviewedAt: new Date(),
        })
        .where(eq(reports.id, id))
        .returning();

      return updated!;
    });

    if (parsed.action === 'suspend_user' && report.targetUserId) {
      await revokeAllUserSessions(report.targetUserId);
    }

    return jsonOk({ report: updatedReport }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
