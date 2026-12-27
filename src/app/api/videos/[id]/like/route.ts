import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { notifications, users, videoLikes, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { canViewerAccessVideo } from '@/lib/services/access';

async function mutateLike(
  request: Request,
  videoId: string,
  explicitMode?: 'like' | 'unlike',
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'videos:like', limit: 60, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    if (!/^[0-9a-f-]{36}$/i.test(videoId)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    let mode: 'like' | 'unlike' | 'toggle' = explicitMode ?? 'toggle';
    if (!explicitMode) {
      try {
        const body = await request.json();
        if (body?.action === 'like' || body?.action === 'unlike' || body?.action === 'toggle') {
          mode = body.action;
        }
      } catch {
        // Empty body defaults to toggle
      }
    }

    const db = getDb();
    const [video] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!video) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    const user = guard.user!;
    const canAccess = await canViewerAccessVideo(video, user);
    if (!canAccess) {
      return jsonError('Forbidden access to video.', 'FORBIDDEN_VIDEO_ACCESS', 403);
    }

    const result = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ userId: videoLikes.userId })
        .from(videoLikes)
        .where(and(eq(videoLikes.userId, user.id), eq(videoLikes.videoId, videoId)))
        .limit(1);

      const currentlyLiked = existing.length > 0;
      const shouldLike = mode === 'toggle' ? !currentlyLiked : mode === 'like';

      if (shouldLike) {
        const inserted = await tx
          .insert(videoLikes)
          .values({ userId: user.id, videoId })
          .onConflictDoNothing()
          .returning({ userId: videoLikes.userId });

        if (inserted.length > 0) {
          const [updated] = await tx
            .update(videos)
            .set({ likesCount: sql`${videos.likesCount} + 1` })
            .where(eq(videos.id, videoId))
            .returning({ likesCount: videos.likesCount });

          await tx
            .update(users)
            .set({ likesReceivedCount: sql`${users.likesReceivedCount} + 1` })
            .where(eq(users.id, video.authorId));

          if (video.authorId !== user.id) {
            await tx.insert(notifications).values({
              recipientId: video.authorId,
              actorId: user.id,
              type: 'like_video',
              videoId,
            });
          }
          return { liked: true, likesCount: updated!.likesCount };
        }
        const [fresh] = await tx
          .select({ likesCount: videos.likesCount })
          .from(videos)
          .where(eq(videos.id, videoId));
        return { liked: true, likesCount: fresh?.likesCount ?? video.likesCount };
      }

      const deleted = await tx
        .delete(videoLikes)
        .where(and(eq(videoLikes.userId, user.id), eq(videoLikes.videoId, videoId)))
        .returning({ userId: videoLikes.userId });

      if (deleted.length > 0) {
        const [updated] = await tx
          .update(videos)
          .set({ likesCount: sql`GREATEST(0, ${videos.likesCount} - 1)` })
          .where(eq(videos.id, videoId))
          .returning({ likesCount: videos.likesCount });

        await tx
          .update(users)
          .set({ likesReceivedCount: sql`GREATEST(0, ${users.likesReceivedCount} - 1)` })
          .where(eq(users.id, video.authorId));

        return { liked: false, likesCount: updated!.likesCount };
      }

      const [fresh] = await tx
        .select({ likesCount: videos.likesCount })
        .from(videos)
        .where(eq(videos.id, videoId));
      return { liked: false, likesCount: fresh?.likesCount ?? video.likesCount };
    });

    return jsonOk(result, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return mutateLike(request, id);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return mutateLike(request, id, 'unlike');
}
