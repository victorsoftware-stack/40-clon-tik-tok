import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { comments, reports, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonOk } from '@/lib/api/http';
import { sanitizeText } from '@/lib/security/sanitize';
import { createReportSchema } from '@/lib/validation/schemas';

export async function POST(request: Request) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'reports:create', limit: 10, windowSeconds: 900 },
  });
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const parsed = createReportSchema.parse(body);
    const db = getDb();

    let resolvedTargetUserId = parsed.targetUserId ?? null;

    if (parsed.targetType === 'video' && parsed.targetVideoId && !resolvedTargetUserId) {
      const [v] = await db
        .select({ authorId: videos.authorId })
        .from(videos)
        .where(eq(videos.id, parsed.targetVideoId))
        .limit(1);
      resolvedTargetUserId = v?.authorId ?? null;
    } else if (
      parsed.targetType === 'comment' &&
      parsed.targetCommentId &&
      !resolvedTargetUserId
    ) {
      const [c] = await db
        .select({ authorId: comments.authorId })
        .from(comments)
        .where(eq(comments.id, parsed.targetCommentId))
        .limit(1);
      resolvedTargetUserId = c?.authorId ?? null;
    }

    const [created] = await db
      .insert(reports)
      .values({
        reporterId: guard.user!.id,
        targetType: parsed.targetType,
        targetVideoId: parsed.targetVideoId ?? null,
        targetCommentId: parsed.targetCommentId ?? null,
        targetUserId: resolvedTargetUserId,
        reason: parsed.reason,
        details: sanitizeText(parsed.details, 500),
        status: 'pending',
      })
      .returning();

    return jsonOk({ report: created }, 201, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
