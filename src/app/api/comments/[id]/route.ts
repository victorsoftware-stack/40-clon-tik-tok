import { count, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { comments, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'comments:delete', limit: 30, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return jsonError('Invalid comment ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const [comment] = await db.select().from(comments).where(eq(comments.id, id)).limit(1);
    if (!comment) {
      return jsonError('Comment not found.', 'NOT_FOUND', 404);
    }

    const [video] = await db
      .select({ id: videos.id, authorId: videos.authorId })
      .from(videos)
      .where(eq(videos.id, comment.videoId))
      .limit(1);

    const user = guard.user!;
    const isStaff = user.role === 'ADMIN' || user.role === 'MODERATOR';
    const isOwner = comment.authorId === user.id || video?.authorId === user.id;

    if (!isOwner && !isStaff) {
      return jsonError(
        'You are not authorized to delete this comment.',
        'FORBIDDEN_NOT_OWNER',
        403,
      );
    }

    await db.transaction(async (tx) => {
      const [childCount] = await tx
        .select({ value: count() })
        .from(comments)
        .where(eq(comments.parentId, id));

      const totalRemoved = 1 + (childCount?.value ?? 0);

      await tx.delete(comments).where(eq(comments.parentId, id));
      await tx.delete(comments).where(eq(comments.id, id));

      if (comment.parentId) {
        await tx
          .update(comments)
          .set({ repliesCount: sql`GREATEST(0, ${comments.repliesCount} - 1)` })
          .where(eq(comments.id, comment.parentId));
      }

      await tx
        .update(videos)
        .set({ commentsCount: sql`GREATEST(0, ${videos.commentsCount} - ${totalRemoved})` })
        .where(eq(videos.id, comment.videoId));
    });

    return jsonOk({ deleted: true, id }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
