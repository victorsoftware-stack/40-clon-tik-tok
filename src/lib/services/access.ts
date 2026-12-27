import { and, eq, or } from 'drizzle-orm';
import { getDb } from '@/db';
import { blocks, follows, type User, type Video } from '@/db/schema';

/**
 * Checks whether a bidirectional block exists between two user IDs.
 */
export async function areUsersBlocked(
  userA: string | null | undefined,
  userB: string | null | undefined,
): Promise<boolean> {
  if (!userA || !userB || userA === userB) return false;
  const db = getDb();
  const rows = await db
    .select({ blockerId: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, userA), eq(blocks.blockedId, userB)),
        and(eq(blocks.blockerId, userB), eq(blocks.blockedId, userA)),
      ),
    )
    .limit(1);

  return rows.length > 0;
}

/**
 * Returns all user IDs blocked by or blocking `viewerId`.
 */
export async function getBlockedUserIds(viewerId: string | null | undefined): Promise<string[]> {
  if (!viewerId) return [];
  const db = getDb();
  const rows = await db
    .select({
      blockerId: blocks.blockerId,
      blockedId: blocks.blockedId,
    })
    .from(blocks)
    .where(or(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, viewerId)));

  const ids = new Set<string>();
  for (const row of rows) {
    if (row.blockerId !== viewerId) ids.add(row.blockerId);
    if (row.blockedId !== viewerId) ids.add(row.blockedId);
  }
  return Array.from(ids);
}

export async function isFollowingUser(
  followerId: string | null | undefined,
  followingId: string,
): Promise<boolean> {
  if (!followerId || followerId === followingId) return false;
  const db = getDb();
  const rows = await db
    .select({ followerId: follows.followerId })
    .from(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, followingId)))
    .limit(1);
  return rows.length > 0;
}

/**
 * Enforces strict video visibility rules (public / followers / private, hidden, and bidirectional blocking).
 */
export async function canViewerAccessVideo(
  video: Pick<Video, 'id' | 'authorId' | 'privacy' | 'isHidden'>,
  viewer: Pick<User, 'id' | 'role'> | null,
): Promise<boolean> {
  if (video.isHidden) {
    return viewer?.role === 'ADMIN' || viewer?.role === 'MODERATOR';
  }

  if (viewer && viewer.id === video.authorId) {
    return true;
  }

  if (viewer) {
    const blocked = await areUsersBlocked(viewer.id, video.authorId);
    if (blocked) return false;
  }

  if (video.privacy === 'public') {
    return true;
  }

  if (video.privacy === 'private') {
    return false;
  }

  // video.privacy === 'followers'
  if (!viewer) {
    return false;
  }

  return isFollowingUser(viewer.id, video.authorId);
}
