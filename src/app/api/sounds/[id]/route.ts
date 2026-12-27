import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { sounds, users } from '@/db/schema';
import { handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { getCurrentUser } from '@/lib/auth/session';
import { queryVideoFeed } from '@/lib/services/feed';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return jsonError('Invalid sound ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const rows = await db
      .select({
        sound: sounds,
        creator: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(sounds)
      .leftJoin(users, eq(sounds.creatorId, users.id))
      .where(eq(sounds.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return jsonError('Sound not found.', 'NOT_FOUND', 404);
    }

    const url = new URL(request.url);
    const cursorRaw = url.searchParams.get('cursor');
    const viewer = await getCurrentUser(request);

    const feed = await queryVideoFeed({
      tab: 'foryou',
      viewer,
      soundId: id,
      cursorRaw,
      limit: 12,
    });

    return jsonOk({
      sound: {
        ...row.sound,
        createdAt: row.sound.createdAt.toISOString(),
        creator: row.creator?.id ? row.creator : null,
      },
      videos: feed.items,
      nextCursor: feed.nextCursor,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
