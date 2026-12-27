import { and, desc, eq, inArray, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from '@/db';
import {
  bookmarks,
  follows,
  hashtags,
  sounds,
  users,
  videoHashtags,
  videoLikes,
  videos,
  type User,
} from '@/db/schema';
import { getBlockedUserIds } from '@/lib/services/access';
import { feedCursorSchema } from '@/lib/validation/schemas';

export interface EncodedFeedCursor {
  score?: number;
  createdAt: string;
  id: string;
}

export function encodeFeedCursor(cursor: EncodedFeedCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeFeedCursor(raw: string | null | undefined): EncodedFeedCursor | null {
  if (!raw) return null;
  const json = Buffer.from(raw, 'base64url').toString('utf8');
  return feedCursorSchema.parse(JSON.parse(json));
}

export interface FeedVideoItem {
  id: string;
  caption: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  width: number;
  height: number;
  privacy: 'public' | 'followers' | 'private';
  allowComments: boolean;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  bookmarksCount: number;
  sharesCount: number;
  createdAt: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    isFollowing: boolean;
  };
  sound: {
    id: string;
    title: string;
    artistName: string;
    isOriginal: boolean;
  } | null;
  viewerState: {
    liked: boolean;
    bookmarked: boolean;
    canEdit: boolean;
  };
}

export interface FeedPageResult {
  items: FeedVideoItem[];
  nextCursor: string | null;
}

/**
 * Deterministic time-invariant ranking expression for "For You" feed:
 * Combines recency (epoch hours since 2024-01-01), likes, comments, bookmarks, shares, and capped views.
 */
const FOR_YOU_SCORE_SQL = sql<number>`ROUND((
  ((EXTRACT(EPOCH FROM ${videos.createdAt}) - 1704067200.0) / 3600.0) * 0.35
  + (${videos.likesCount} * 4.0)
  + (${videos.commentsCount} * 5.0)
  + (${videos.bookmarksCount} * 6.0)
  + (${videos.sharesCount} * 2.5)
  + (LEAST(${videos.viewsCount}, 5000) * 0.04)
)::numeric, 4)::double precision`;

export async function queryVideoFeed(params: {
  tab: 'foryou' | 'following';
  viewer: User | null;
  cursorRaw?: string | null;
  limit?: number;
  hashtag?: string | null;
  soundId?: string | null;
  authorUsername?: string | null;
  collection?: 'videos' | 'bookmarks' | 'liked';
}): Promise<FeedPageResult> {
  const db = getDb();
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 24);
  const cursor = decodeFeedCursor(params.cursorRaw);
  const viewerId = params.viewer?.id ?? null;

  const blockedIds = await getBlockedUserIds(viewerId);

  // Determine who the viewer follows
  let followingIds: string[] = [];
  if (viewerId) {
    const fRows = await db
      .select({ followingId: follows.followingId })
      .from(follows)
      .where(eq(follows.followerId, viewerId));
    followingIds = fRows.map((r) => r.followingId).filter((id) => !blockedIds.includes(id));
  }

  if (params.tab === 'following' && !params.authorUsername && !params.hashtag && !params.soundId) {
    if (!viewerId || followingIds.length === 0) {
      return { items: [], nextCursor: null };
    }
  }

  const conditions: SQL[] = [eq(videos.isHidden, false), eq(users.isSuspended, false)];

  if (blockedIds.length > 0) {
    conditions.push(notInArray(videos.authorId, blockedIds));
  }

  // Visibility conditions
  if (params.tab === 'following' && !params.authorUsername) {
    conditions.push(inArray(videos.authorId, followingIds));
    conditions.push(inArray(videos.privacy, ['public', 'followers']));
  } else if (viewerId) {
    const visibilityOr: SQL[] = [
      eq(videos.privacy, 'public'),
      eq(videos.authorId, viewerId),
    ];
    if (followingIds.length > 0) {
      visibilityOr.push(
        and(eq(videos.privacy, 'followers'), inArray(videos.authorId, followingIds))!,
      );
    }
    conditions.push(or(...visibilityOr)!);
  } else {
    conditions.push(eq(videos.privacy, 'public'));
  }

  // Optional filters: soundId, hashtag, authorUsername + collection
  if (params.soundId) {
    conditions.push(eq(videos.soundId, params.soundId));
  }

  if (params.hashtag) {
    const cleanTag = params.hashtag.trim().toLowerCase().replace(/^#+/, '');
    const matchingVideoSub = db
      .select({ videoId: videoHashtags.videoId })
      .from(videoHashtags)
      .innerJoin(hashtags, eq(videoHashtags.hashtagId, hashtags.id))
      .where(eq(hashtags.tag, cleanTag));
    conditions.push(inArray(videos.id, matchingVideoSub));
  }

  if (params.authorUsername) {
    const targetUsers = await db
      .select()
      .from(users)
      .where(eq(users.username, params.authorUsername.toLowerCase()))
      .limit(1);
    const targetUser = targetUsers[0];
    if (!targetUser || blockedIds.includes(targetUser.id)) {
      return { items: [], nextCursor: null };
    }

    const collection = params.collection ?? 'videos';
    if (collection === 'videos') {
      conditions.push(eq(videos.authorId, targetUser.id));
    } else if (collection === 'bookmarks') {
      if (viewerId !== targetUser.id) {
        return { items: [], nextCursor: null };
      }
      const bookmarkedSub = db
        .select({ videoId: bookmarks.videoId })
        .from(bookmarks)
        .where(eq(bookmarks.userId, targetUser.id));
      conditions.push(inArray(videos.id, bookmarkedSub));
    } else if (collection === 'liked') {
      if (viewerId !== targetUser.id && !targetUser.showLikedVideos) {
        return { items: [], nextCursor: null };
      }
      const likedSub = db
        .select({ videoId: videoLikes.videoId })
        .from(videoLikes)
        .where(eq(videoLikes.userId, targetUser.id));
      conditions.push(inArray(videos.id, likedSub));
    }
  }

  const useRanking =
    params.tab === 'foryou' &&
    !params.authorUsername &&
    !params.hashtag &&
    !params.soundId;

  if (cursor) {
    const cursorDate = new Date(cursor.createdAt);
    if (useRanking && typeof cursor.score === 'number') {
      conditions.push(
        sql`(
          ${FOR_YOU_SCORE_SQL} < ${cursor.score}
          OR (
            ${FOR_YOU_SCORE_SQL} = ${cursor.score}
            AND (
              ${videos.createdAt} < ${cursorDate}
              OR (${videos.createdAt} = ${cursorDate} AND ${videos.id} < ${cursor.id})
            )
          )
        )`,
      );
    } else {
      conditions.push(
        sql`(
          ${videos.createdAt} < ${cursorDate}
          OR (${videos.createdAt} = ${cursorDate} AND ${videos.id} < ${cursor.id})
        )`,
      );
    }
  }

  const rows = await db
    .select({
      video: videos,
      author: {
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
      },
      sound: {
        id: sounds.id,
        title: sounds.title,
        artistName: sounds.artistName,
        isOriginal: sounds.isOriginal,
      },
      score: FOR_YOU_SCORE_SQL,
    })
    .from(videos)
    .innerJoin(users, eq(videos.authorId, users.id))
    .leftJoin(sounds, eq(videos.soundId, sounds.id))
    .where(and(...conditions))
    .orderBy(
      ...(useRanking
        ? [desc(FOR_YOU_SCORE_SQL), desc(videos.createdAt), desc(videos.id)]
        : [desc(videos.createdAt), desc(videos.id)]),
    )
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const videoIds = pageRows.map((r) => r.video.id);

  const likedSet = new Set<string>();
  const bookmarkedSet = new Set<string>();
  const followingSet = new Set<string>(followingIds);

  if (viewerId && videoIds.length > 0) {
    const [likeRows, bookmarkRows] = await Promise.all([
      db
        .select({ videoId: videoLikes.videoId })
        .from(videoLikes)
        .where(and(eq(videoLikes.userId, viewerId), inArray(videoLikes.videoId, videoIds))),
      db
        .select({ videoId: bookmarks.videoId })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, viewerId), inArray(bookmarks.videoId, videoIds))),
    ]);
    for (const l of likeRows) likedSet.add(l.videoId);
    for (const b of bookmarkRows) bookmarkedSet.add(b.videoId);
  }

  const items: FeedVideoItem[] = pageRows.map((row) => ({
    id: row.video.id,
    caption: row.video.caption,
    videoUrl: row.video.videoUrl,
    thumbnailUrl: row.video.thumbnailUrl,
    durationSeconds: row.video.durationSeconds,
    width: row.video.width,
    height: row.video.height,
    privacy: row.video.privacy,
    allowComments: row.video.allowComments,
    viewsCount: row.video.viewsCount,
    likesCount: row.video.likesCount,
    commentsCount: row.video.commentsCount,
    bookmarksCount: row.video.bookmarksCount,
    sharesCount: row.video.sharesCount,
    createdAt: row.video.createdAt.toISOString(),
    author: {
      id: row.author.id,
      username: row.author.username,
      displayName: row.author.displayName,
      avatarUrl: row.author.avatarUrl,
      isFollowing: followingSet.has(row.author.id),
    },
    sound: row.sound?.id
      ? {
          id: row.sound.id,
          title: row.sound.title,
          artistName: row.sound.artistName,
          isOriginal: row.sound.isOriginal,
        }
      : null,
    viewerState: {
      liked: likedSet.has(row.video.id),
      bookmarked: bookmarkedSet.has(row.video.id),
      canEdit:
        Boolean(viewerId && viewerId === row.video.authorId) ||
        params.viewer?.role === 'ADMIN' ||
        params.viewer?.role === 'MODERATOR',
    },
  }));

  let nextCursor: string | null = null;
  if (hasMore && pageRows.length > 0) {
    const last = pageRows[pageRows.length - 1]!;
    nextCursor = encodeFeedCursor({
      ...(useRanking ? { score: Number(last.score) } : {}),
      createdAt: last.video.createdAt.toISOString(),
      id: last.video.id,
    });
  }

  return { items, nextCursor };
}
