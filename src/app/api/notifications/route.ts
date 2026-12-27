import { and, desc, eq, notInArray } from 'drizzle-orm';
import { getDb } from '@/db';
import { notifications, users, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { getCurrentUser } from '@/lib/auth/session';
import { getBlockedUserIds } from '@/lib/services/access';

export async function GET(request: Request) {
  try {
    const viewer = await getCurrentUser(request);
    if (!viewer) {
      return jsonError('Authentication required.', 'UNAUTHORIZED', 401);
    }

    const blockedIds = await getBlockedUserIds(viewer.id);
    const db = getDb();

    const filters = [eq(notifications.recipientId, viewer.id)];
    if (blockedIds.length > 0) {
      filters.push(notInArray(notifications.actorId, blockedIds));
    }

    const rows = await db
      .select({
        notification: notifications,
        actor: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
        video: {
          id: videos.id,
          thumbnailUrl: videos.thumbnailUrl,
          caption: videos.caption,
        },
      })
      .from(notifications)
      .innerJoin(users, eq(notifications.actorId, users.id))
      .leftJoin(videos, eq(notifications.videoId, videos.id))
      .where(and(...filters))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return jsonOk({
      notifications: rows.map((r) => ({
        id: r.notification.id,
        type: r.notification.type,
        previewText: r.notification.previewText,
        isRead: r.notification.isRead,
        createdAt: r.notification.createdAt.toISOString(),
        actor: r.actor,
        video: r.video?.id ? r.video : null,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'notifications:read', limit: 30, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const db = getDb();
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(eq(notifications.recipientId, guard.user!.id), eq(notifications.isRead, false)),
      );

    return jsonOk({ ok: true }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
