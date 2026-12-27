import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { follows, notifications, users } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { normalizeUsername } from '@/lib/security/sanitize';
import { areUsersBlocked } from '@/lib/services/access';

async function mutateFollow(
  request: Request,
  rawUsername: string,
  explicitMode?: 'follow' | 'unfollow',
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'users:follow', limit: 45, windowSeconds: 60 },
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

    if (!target || target.isSuspended) {
      return jsonError('Target user not found.', 'NOT_FOUND', 404);
    }

    const actor = guard.user!;
    if (actor.id === target.id) {
      return jsonError('You cannot follow yourself.', 'SELF_FOLLOW_FORBIDDEN', 400);
    }

    if (await areUsersBlocked(actor.id, target.id)) {
      return jsonError(
        'Cannot follow this account due to an active block.',
        'BLOCKED_RELATIONSHIP',
        403,
      );
    }

    let mode: 'follow' | 'unfollow' | 'toggle' = explicitMode ?? 'toggle';
    if (!explicitMode) {
      try {
        const body = await request.json();
        if (
          body?.action === 'follow' ||
          body?.action === 'unfollow' ||
          body?.action === 'toggle'
        ) {
          mode = body.action;
        }
      } catch {
        // Default toggle
      }
    }

    const result = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ followerId: follows.followerId })
        .from(follows)
        .where(and(eq(follows.followerId, actor.id), eq(follows.followingId, target.id)))
        .limit(1);

      const currentlyFollowing = existing.length > 0;
      const shouldFollow = mode === 'toggle' ? !currentlyFollowing : mode === 'follow';

      if (shouldFollow) {
        const inserted = await tx
          .insert(follows)
          .values({ followerId: actor.id, followingId: target.id })
          .onConflictDoNothing()
          .returning({ followerId: follows.followerId });

        if (inserted.length > 0) {
          const [updatedTarget] = await tx
            .update(users)
            .set({ followersCount: sql`${users.followersCount} + 1` })
            .where(eq(users.id, target.id))
            .returning({ followersCount: users.followersCount });

          await tx
            .update(users)
            .set({ followingCount: sql`${users.followingCount} + 1` })
            .where(eq(users.id, actor.id));

          await tx.insert(notifications).values({
            recipientId: target.id,
            actorId: actor.id,
            type: 'follow',
          });

          return {
            following: true,
            followersCount: updatedTarget!.followersCount,
          };
        }

        const [fresh] = await tx
          .select({ followersCount: users.followersCount })
          .from(users)
          .where(eq(users.id, target.id));
        return {
          following: true,
          followersCount: fresh?.followersCount ?? target.followersCount,
        };
      }

      const deleted = await tx
        .delete(follows)
        .where(and(eq(follows.followerId, actor.id), eq(follows.followingId, target.id)))
        .returning({ followerId: follows.followerId });

      if (deleted.length > 0) {
        const [updatedTarget] = await tx
          .update(users)
          .set({ followersCount: sql`GREATEST(0, ${users.followersCount} - 1)` })
          .where(eq(users.id, target.id))
          .returning({ followersCount: users.followersCount });

        await tx
          .update(users)
          .set({ followingCount: sql`GREATEST(0, ${users.followingCount} - 1)` })
          .where(eq(users.id, actor.id));

        return {
          following: false,
          followersCount: updatedTarget!.followersCount,
        };
      }

      const [fresh] = await tx
        .select({ followersCount: users.followersCount })
        .from(users)
        .where(eq(users.id, target.id));
      return {
        following: false,
        followersCount: fresh?.followersCount ?? target.followersCount,
      };
    });

    return jsonOk(result, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ username: string }> },
) {
  const { username } = await context.params;
  return mutateFollow(request, username);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ username: string }> },
) {
  const { username } = await context.params;
  return mutateFollow(request, username, 'unfollow');
}
