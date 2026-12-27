import { desc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { sounds, users } from '@/db/schema';
import { handleRouteError, jsonOk } from '@/lib/api/http';

export async function GET() {
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: sounds.id,
        title: sounds.title,
        artistName: sounds.artistName,
        isOriginal: sounds.isOriginal,
        durationSeconds: sounds.durationSeconds,
        usageCount: sounds.usageCount,
        createdAt: sounds.createdAt,
        creatorUsername: users.username,
      })
      .from(sounds)
      .leftJoin(users, eq(sounds.creatorId, users.id))
      .orderBy(desc(sounds.usageCount), desc(sounds.createdAt))
      .limit(30);

    return jsonOk({ sounds: rows });
  } catch (err) {
    return handleRouteError(err);
  }
}
