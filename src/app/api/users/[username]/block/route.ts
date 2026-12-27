import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { blocks, follows, users } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { normalizeUsername } from '@/lib/security/sanitize';

async function mutateBlock(
  request: Request,
  rawUsername: string,
  action: 'block' | 'unblock',
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'users:block', limit: 30, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const username = normalizeUsername(decodeURIComponent(rawUsername));
    const db = getDb();
    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.username, username))
      .limit(1);

    if (!target) {
      return jsonError('Target user not found.', 'NOT_FOUND', 404);
    }

    const actor = guard.user!;
    if (actor.id === target.id) {
      return jsonError('You cannot block yourself.', 'SELF_BLOCK_FORBIDDEN', 400);
    }

    if (action === 'block') {
      await db.transaction(async (tx) => {
        await tx
          .insert(blocks)
          .values({ blockerId: actor.id, blockedId: target.id })
          .onConflictDoNothing();

        // Sever bidirectional follow edges and adjust counts cleanly
        const actorFollowedTarget = await tx
          .delete(follows)
          .where(and(eq(follows.followerId, actor.id), eq(follows.followingId, target.id)))
          .returning({ followerId: follows.followerId });

        if (actorFollowedTarget.length > 0) {
          await tx
            .update(users)
            .set({ followingCount: sql`GREATEST(0, ${users.followingCount} - 1)` })
            .where(eq(users.id, actor.id));
          await tx
            .update(users)
            .set({ followersCount: sql`GREATEST(0, ${users.followersCount} - 1)` })
            .where(eq(users.id, target.id));
        }

        const targetFollowedActor = await tx
          .delete(follows)
          .where(and(eq(follows.followerId, target.id), eq(follows.followingId, actor.id)))
          .returning({ followerId: follows.followerId });

        if (targetFollowedActor.length > 0) {
          await tx
            .update(users)
            .set({ followingCount: sql`GREATEST(0, ${users.followingCount} - 1)` })
            .where(eq(users.id, target.id));
          await tx
            .update(users)
            .set({ followersCount: sql`GREATEST(0, ${users.followersCount} - 1)` })
            .where(eq(users.id, actor.id));
        }
      });

      return jsonOk({ blocked: true }, 200, guard.rlHeaders);
    }

    await db
      .delete(blocks)
      .where(and(eq(blocks.blockerId, actor.id), eq(blocks.blockedId, target.id)));

    return jsonOk({ blocked: false }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ username: string }> },
) {
  const { username } = await context.params;
  return mutateBlock(request, username, 'block');
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ username: string }> },
) {
  const { username } = await context.params;
  return mutateBlock(request, username, 'unblock');
}
