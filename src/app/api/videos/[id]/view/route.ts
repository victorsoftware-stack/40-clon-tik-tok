import crypto from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { videoViews, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { extractClientIp } from '@/lib/security/rate-limit';
import { canViewerAccessVideo } from '@/lib/services/access';
import { recordViewSchema } from '@/lib/validation/schemas';

const VIEW_DEDUPE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes anti-view-botting window

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    rateLimit: { bucket: 'videos:view', limit: 45, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id: videoId } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(videoId)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    let rawBody: unknown = {};
    try {
      rawBody = await request.json();
    } catch {
      rawBody = {};
    }
    const parsed = recordViewSchema.parse(rawBody);

    const db = getDb();
    const [video] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!video) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    const canAccess = await canViewerAccessVideo(video, guard.user);
    if (!canAccess) {
      return jsonError('Forbidden access to video.', 'FORBIDDEN_VIDEO_ACCESS', 403);
    }

    const viewerKey = guard.user
      ? `user:${guard.user.id}`
      : `anon:${crypto
          .createHash('sha256')
          .update(`${extractClientIp(request)}|${request.headers.get('user-agent') || ''}`)
          .digest('hex')
          .slice(0, 48)}`;

    const bucketStart = new Date(
      Math.floor(Date.now() / VIEW_DEDUPE_WINDOW_MS) * VIEW_DEDUPE_WINDOW_MS,
    );

    const result = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(videoViews)
        .values({
          videoId,
          viewerKey,
          bucketStart,
          watchSeconds: parsed.watchSeconds,
        })
        .onConflictDoNothing()
        .returning({ id: videoViews.id });

      if (inserted.length > 0) {
        const [updated] = await tx
          .update(videos)
          .set({ viewsCount: sql`${videos.viewsCount} + 1` })
          .where(eq(videos.id, videoId))
          .returning({ viewsCount: videos.viewsCount });

        return { counted: true, viewsCount: updated!.viewsCount };
      }

      return { counted: false, viewsCount: video.viewsCount };
    });

    return jsonOk(result, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
