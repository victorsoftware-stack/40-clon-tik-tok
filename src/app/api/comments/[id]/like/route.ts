import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { commentLikes, comments, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { canViewerAccessVideo } from '@/lib/services/access';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'comments:like', limit: 60, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id: commentId } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(commentId)) {
      return jsonError('Invalid comment ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const [comment] = await db
      .select()
      .from(comments)
      .where(eq(comments.id, commentId))
      .limit(1);

    if (!comment || comment.isHidden) {
      return jsonError('Comment not found.', 'NOT_FOUND', 404);
    }

    const [video] = await db
      .select()
      .from(videos)
      .where(eq(videos.id, comment.videoId))
      .limit(1);

    if (!video || !(await canViewerAccessVideo(video, guard.user!))) {
      return jsonError('Forbidden access to comment.', 'FORBIDDEN_VIDEO_ACCESS', 403);
    }

    const userId = guard.user!.id;
    const result = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ userId: commentLikes.userId })
        .from(commentLikes)
        .where(and(eq(commentLikes.userId, userId), eq(commentLikes.commentId, commentId)))
        .limit(1);

      if (existing.length === 0) {
        const inserted = await tx
          .insert(commentLikes)
          .values({ userId, commentId })
          .onConflictDoNothing()
          .returning({ userId: commentLikes.userId });

        if (inserted.length > 0) {
          const [updated] = await tx
            .update(comments)
            .set({ likesCount: sql`${comments.likesCount} + 1` })
            .where(eq(comments.id, commentId))
            .returning({ likesCount: comments.likesCount });
          return { liked: true, likesCount: updated!.likesCount };
        }
      } else {
        const deleted = await tx
          .delete(commentLikes)
          .where(and(eq(commentLikes.userId, userId), eq(commentLikes.commentId, commentId)))
          .returning({ userId: commentLikes.userId });

        if (deleted.length > 0) {
          const [updated] = await tx
            .update(comments)
            .set({ likesCount: sql`GREATEST(0, ${comments.likesCount} - 1)` })
            .where(eq(comments.id, commentId))
            .returning({ likesCount: comments.likesCount });
          return { liked: false, likesCount: updated!.likesCount };
        }
      }

      return { liked: existing.length === 0, likesCount: comment.likesCount };
    });

    return jsonOk(result, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
