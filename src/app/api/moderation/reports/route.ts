import { desc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { comments, reports, users, videos } from '@/db/schema';
import { handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { getCurrentUser } from '@/lib/auth/session';

export async function GET(request: Request) {
  try {
    const viewer = await getCurrentUser(request);
    if (!viewer) {
      return jsonError('Authentication required.', 'UNAUTHORIZED', 401);
    }
    if (viewer.role !== 'MODERATOR' && viewer.role !== 'ADMIN') {
      return jsonError('Moderation privileges required.', 'FORBIDDEN_RBAC', 403);
    }

    const url = new URL(request.url);
    const statusParam = url.searchParams.get('status');
    const statusFilter =
      statusParam === 'resolved' || statusParam === 'dismissed' || statusParam === 'pending'
        ? statusParam
        : null;

    const db = getDb();
    const rows = await db
      .select({
        report: reports,
        reporter: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        },
        video: {
          id: videos.id,
          caption: videos.caption,
          isHidden: videos.isHidden,
        },
        comment: {
          id: comments.id,
          content: comments.content,
          isHidden: comments.isHidden,
        },
      })
      .from(reports)
      .innerJoin(users, eq(reports.reporterId, users.id))
      .leftJoin(videos, eq(reports.targetVideoId, videos.id))
      .leftJoin(comments, eq(reports.targetCommentId, comments.id))
      .where(statusFilter ? eq(reports.status, statusFilter) : undefined)
      .orderBy(desc(reports.createdAt))
      .limit(50);

    return jsonOk({
      reports: rows.map((r) => ({
        ...r.report,
        createdAt: r.report.createdAt.toISOString(),
        reviewedAt: r.report.reviewedAt ? r.report.reviewedAt.toISOString() : null,
        reporter: r.reporter,
        video: r.video?.id ? r.video : null,
        comment: r.comment?.id ? r.comment : null,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
