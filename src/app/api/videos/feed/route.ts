import { metric } from '@vercel/functions';
import { handleRouteError, jsonOk } from '@/lib/api/http';
import { getCurrentUser } from '@/lib/auth/session';
import { queryVideoFeed } from '@/lib/services/feed';

export async function GET(request: Request) {
  const startedAt = performance.now();
  try {
    const url = new URL(request.url);
    const tab = url.searchParams.get('tab') === 'following' ? 'following' : 'foryou';
    const cursorRaw = url.searchParams.get('cursor');
    const limitRaw = url.searchParams.get('limit');
    const limit = limitRaw ? Number(limitRaw) : 8;
    const hashtag = url.searchParams.get('hashtag');
    const soundId = url.searchParams.get('soundId');
    const authorUsername = url.searchParams.get('username');
    const collectionParam = url.searchParams.get('collection');
    const collection =
      collectionParam === 'bookmarks' || collectionParam === 'liked'
        ? collectionParam
        : 'videos';

    const viewer = await getCurrentUser(request);
    const result = await queryVideoFeed({
      tab,
      viewer,
      cursorRaw,
      limit: Number.isFinite(limit) ? limit : 8,
      hashtag,
      soundId,
      authorUsername,
      collection,
    });

    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  } finally {
    metric('feed.query_ms', performance.now() - startedAt);
  }
}
