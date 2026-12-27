import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { bookmarks, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { canViewerAccessVideo } from '@/lib/services/access';

async function mutateBookmark(
  request: Request,
  videoId: string,
  explicitMode?: 'bookmark' | 'unbookmark',
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'videos:bookmark', limit: 60, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    if (!/^[0-9a-f-]{36}$/i.test(videoId)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    let mode: 'bookmark' | 'unbookmark' | 'toggle' = explicitMode ?? 'toggle';
    if (!explicitMode) {
      try {
        const body = await request.json();
        if (
          body?.action === 'bookmark' ||
          body?.action === 'unbookmark' ||
          body?.action === 'toggle'
        ) {
          mode = body.action;
        }
      } catch {
        // Default toggle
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
        .select({ userId: bookmarks.userId })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, user.id), eq(bookmarks.videoId, videoId)))
        .limit(1);

      const currentlyBookmarked = existing.length > 0;
      const shouldBookmark = mode === 'toggle' ? !currentlyBookmarked : mode === 'bookmark';

      if (shouldBookmark) {
        const inserted = await tx
          .insert(bookmarks)
          .values({ userId: user.id, videoId })
          .onConflictDoNothing()
          .returning({ userId: bookmarks.userId });

        if (inserted.length > 0) {
          const [updated] = await tx
            .update(videos)
            .set({ bookmarksCount: sql`${videos.bookmarksCount} + 1` })
            .where(eq(videos.id, videoId))
            .returning({ bookmarksCount: videos.bookmarksCount });
          return { bookmarked: true, bookmarksCount: updated!.bookmarksCount };
        }
        const [fresh] = await tx
          .select({ bookmarksCount: videos.bookmarksCount })
          .from(videos)
          .where(eq(videos.id, videoId));
        return { bookmarked: true, bookmarksCount: fresh?.bookmarksCount ?? video.bookmarksCount };
      }

      const deleted = await tx
        .delete(bookmarks)
        .where(and(eq(bookmarks.userId, user.id), eq(bookmarks.videoId, videoId)))
        .returning({ userId: bookmarks.userId });

      if (deleted.length > 0) {
        const [updated] = await tx
          .update(videos)
          .set({ bookmarksCount: sql`GREATEST(0, ${videos.bookmarksCount} - 1)` })
          .where(eq(videos.id, videoId))
          .returning({ bookmarksCount: videos.bookmarksCount });
        return { bookmarked: false, bookmarksCount: updated!.bookmarksCount };
      }

      const [fresh] = await tx
        .select({ bookmarksCount: videos.bookmarksCount })
        .from(videos)
        .where(eq(videos.id, videoId));
      return { bookmarked: false, bookmarksCount: fresh?.bookmarksCount ?? video.bookmarksCount };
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
  return mutateBookmark(request, id);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return mutateBookmark(request, id, 'unbookmark');
}
