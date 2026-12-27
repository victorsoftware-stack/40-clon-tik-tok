import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { canViewerAccessVideo } from '@/lib/services/access';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    rateLimit: { bucket: 'videos:share', limit: 20, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id: videoId } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(videoId)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const [video] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!video) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    const canAccess = await canViewerAccessVideo(video, guard.user);
    if (!canAccess) {
      return jsonError('Forbidden access to video.', 'FORBIDDEN_VIDEO_ACCESS', 403);
    }

    const [updated] = await db
      .update(videos)
      .set({ sharesCount: sql`${videos.sharesCount} + 1` })
      .where(eq(videos.id, videoId))
      .returning({ sharesCount: videos.sharesCount });

    return jsonOk({ sharesCount: updated!.sharesCount }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
