import { and, desc, eq, gt, ilike, notInArray, or } from 'drizzle-orm';
import { getDb } from '@/db';
import { hashtags, sounds, users, videos } from '@/db/schema';
import { handleRouteError, jsonOk } from '@/lib/api/http';
import { getCurrentUser } from '@/lib/auth/session';
import { sanitizeText } from '@/lib/security/sanitize';
import { getBlockedUserIds } from '@/lib/services/access';

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const rawQuery = sanitizeText(url.searchParams.get('q') || '', 80);
    const cleanQuery = rawQuery.replace(/^[@#]+/, '').trim();

    const viewer = await getCurrentUser(request);
    const blockedIds = await getBlockedUserIds(viewer?.id);
    const db = getDb();

    if (!cleanQuery) {
      const creatorFilters = [eq(users.isSuspended, false)];
      if (blockedIds.length > 0) {
        creatorFilters.push(notInArray(users.id, blockedIds));
      }

      const [trendingTags, featuredSounds, topCreators] = await Promise.all([
        db
          .select()
          .from(hashtags)
          .where(gt(hashtags.videosCount, 0))
          .orderBy(desc(hashtags.videosCount))
          .limit(12),
        db
          .select()
          .from(sounds)
          .orderBy(desc(sounds.usageCount), desc(sounds.createdAt))
          .limit(8),
        db
          .select({
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            bio: users.bio,
            avatarUrl: users.avatarUrl,
            followersCount: users.followersCount,
            likesReceivedCount: users.likesReceivedCount,
          })
          .from(users)
          .where(and(...creatorFilters))
          .orderBy(desc(users.followersCount), desc(users.likesReceivedCount))
          .limit(8),
      ]);

      return jsonOk({
        query: '',
        hashtags: trendingTags,
        sounds: featuredSounds,
        users: topCreators,
        videos: [],
      });
    }

    const pattern = `%${escapeLikePattern(cleanQuery)}%`;

    const userFilters = [
      eq(users.isSuspended, false),
      or(ilike(users.username, pattern), ilike(users.displayName, pattern))!,
    ];
    if (blockedIds.length > 0) {
      userFilters.push(notInArray(users.id, blockedIds));
    }

    const videoFilters = [
      eq(videos.isHidden, false),
      eq(videos.privacy, 'public'),
      eq(users.isSuspended, false),
      ilike(videos.caption, pattern),
    ];
    if (blockedIds.length > 0) {
      videoFilters.push(notInArray(videos.authorId, blockedIds));
    }

    const [matchedTags, matchedSounds, matchedUsers, matchedVideos] = await Promise.all([
      db
        .select()
        .from(hashtags)
        .where(and(gt(hashtags.videosCount, 0), ilike(hashtags.tag, pattern)))
        .orderBy(desc(hashtags.videosCount))
        .limit(12),
      db
        .select()
        .from(sounds)
        .where(or(ilike(sounds.title, pattern), ilike(sounds.artistName, pattern)))
        .orderBy(desc(sounds.usageCount))
        .limit(12),
      db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          bio: users.bio,
          avatarUrl: users.avatarUrl,
          followersCount: users.followersCount,
          likesReceivedCount: users.likesReceivedCount,
        })
        .from(users)
        .where(and(...userFilters))
        .orderBy(desc(users.followersCount))
        .limit(12),
      db
        .select({
          id: videos.id,
          caption: videos.caption,
          videoUrl: videos.videoUrl,
          thumbnailUrl: videos.thumbnailUrl,
          viewsCount: videos.viewsCount,
          likesCount: videos.likesCount,
          durationSeconds: videos.durationSeconds,
          createdAt: videos.createdAt,
          authorUsername: users.username,
          authorDisplayName: users.displayName,
        })
        .from(videos)
        .innerJoin(users, eq(videos.authorId, users.id))
        .where(and(...videoFilters))
        .orderBy(desc(videos.likesCount), desc(videos.createdAt))
        .limit(16),
    ]);

    return jsonOk({
      query: cleanQuery,
      hashtags: matchedTags,
      sounds: matchedSounds,
      users: matchedUsers,
      videos: matchedVideos,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
