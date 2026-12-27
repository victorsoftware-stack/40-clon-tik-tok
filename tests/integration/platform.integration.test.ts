import { inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { POST as logoutPost } from '@/app/api/auth/logout/route';
import { GET as meGet } from '@/app/api/auth/me/route';
import { POST as registerPost } from '@/app/api/auth/register/route';
import { PUT as localPut } from '@/app/api/upload/local-put/route';
import { POST as presignPost } from '@/app/api/upload/presign/route';
import {
  DELETE as blockDelete,
  POST as blockPost,
} from '@/app/api/users/[username]/block/route';
import { POST as followPost } from '@/app/api/users/[username]/follow/route';
import { POST as bookmarkPost } from '@/app/api/videos/[id]/bookmark/route';
import {
  GET as commentsGet,
  POST as commentsPost,
} from '@/app/api/videos/[id]/comments/route';
import { POST as likePost } from '@/app/api/videos/[id]/like/route';
import { GET as videoDetailGet, PATCH as videoPatch } from '@/app/api/videos/[id]/route';
import { POST as viewPost } from '@/app/api/videos/[id]/view/route';
import { GET as feedGet } from '@/app/api/videos/feed/route';
import { POST as publishVideoPost } from '@/app/api/videos/route';
import { getDb } from '@/db';
import { rateLimits, sounds, users } from '@/db/schema';
import {
  buildApiRequest,
  createSampleWebmBuffer,
  extractCookieFromResponse,
} from '../helpers/http-test';

const RUN_TAG = `int_${Date.now().toString(36)}`;

describe('PulseReel Platform Integration Suite (PostgreSQL + Presigned Uploads + Social Graph)', () => {
  const createdUserIds: string[] = [];
  let aliceToken = '';
  let aliceUsername = '';
  let bobToken = '';
  let bobUsername = '';
  let publicVideoId = '';
  let followersVideoId = '';
  let privateVideoId = '';

  beforeAll(async () => {
    const db = getDb();
    await db.delete(rateLimits).where(like(rateLimits.key, '%'));
  });

  afterAll(async () => {
    const db = getDb();
    if (createdUserIds.length > 0) {
      await db.delete(sounds).where(inArray(sounds.creatorId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  });

  async function uploadAndPublishTestVideo(params: {
    sessionToken: string;
    caption: string;
    privacy: 'public' | 'followers' | 'private';
    allowComments?: boolean;
  }): Promise<string> {
    const webm = createSampleWebmBuffer(4096);
    const presignRes = await presignPost(
      buildApiRequest('/api/upload/presign', {
        method: 'POST',
        sessionToken: params.sessionToken,
        body: {
          kind: 'video',
          mimeType: 'video/webm',
          extension: '.webm',
          fileSize: webm.byteLength,
          durationSeconds: 12.5,
        },
      }),
    );
    expect(presignRes.status).toBe(201);
    const presignJson = await presignRes.json();
    expect(presignJson.upload.provider).toBe('local');

    const putRes = await localPut(
      buildApiRequest(presignJson.upload.uploadUrl, {
        method: 'PUT',
        sessionToken: params.sessionToken,
        rawBody: webm,
        contentType: 'video/webm',
      }),
    );
    expect(putRes.status).toBe(200);
    const putJson = await putRes.json();

    const pubRes = await publishVideoPost(
      buildApiRequest('/api/videos', {
        method: 'POST',
        sessionToken: params.sessionToken,
        body: {
          videoTicketId: presignJson.upload.ticketId,
          videoUrl: putJson.url,
          caption: params.caption,
          privacy: params.privacy,
          allowComments: params.allowComments ?? true,
          durationSeconds: 12.5,
          width: 540,
          height: 960,
          soundMode: 'original',
          customSoundTitle: 'Integration Synth Loop',
        },
      }),
    );
    expect(pubRes.status).toBe(201);
    const pubJson = await pubRes.json();
    return pubJson.video.id as string;
  }

  it('registers two creators, sets HttpOnly session cookies, and authenticates login/logout', async () => {
    aliceUsername = `alice_${RUN_TAG}`;
    bobUsername = `bob_${RUN_TAG}`;

    const regAlice = await registerPost(
      buildApiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          username: aliceUsername,
          email: `${aliceUsername}@pulsereel.test`,
          displayName: 'Alice Creator',
          password: 'StrongPassword123!',
        },
      }),
    );
    expect(regAlice.status).toBe(201);
    const setCookieHeader = regAlice.headers.get('set-cookie') || '';
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader.toLowerCase()).toContain('samesite=lax');

    aliceToken = extractCookieFromResponse(regAlice)!;
    expect(aliceToken).toBeTruthy();
    const aliceJson = await regAlice.json();
    createdUserIds.push(aliceJson.user.id);

    const regBob = await registerPost(
      buildApiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          username: bobUsername,
          email: `${bobUsername}@pulsereel.test`,
          displayName: 'Bob Viewer',
          password: 'StrongPassword123!',
        },
      }),
    );
    expect(regBob.status).toBe(201);
    bobToken = extractCookieFromResponse(regBob)!;
    const bobJson = await regBob.json();
    createdUserIds.push(bobJson.user.id);

    // Verify /api/auth/me
    const meRes = await meGet(buildApiRequest('/api/auth/me', { sessionToken: aliceToken }));
    const meJson = await meRes.json();
    expect(meJson.user.username).toBe(aliceUsername);

    // Logout & re-login Bob to verify revocation
    const logoutRes = await logoutPost(
      buildApiRequest('/api/auth/logout', { method: 'POST', sessionToken: bobToken }),
    );
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await meGet(
      buildApiRequest('/api/auth/me', { sessionToken: bobToken }),
    );
    expect((await meAfterLogout.json()).user).toBeNull();

    const reloginBob = await loginPost(
      buildApiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: `@${bobUsername}`,
          password: 'StrongPassword123!',
        },
      }),
    );
    expect(reloginBob.status).toBe(200);
    bobToken = extractCookieFromResponse(reloginBob)!;
  });

  it('authorizes presigned uploads, rejects out-of-policy sizes/durations, and extracts #hashtags', async () => {
    // Reject duration > 60s
    const tooLong = await presignPost(
      buildApiRequest('/api/upload/presign', {
        method: 'POST',
        sessionToken: aliceToken,
        body: {
          kind: 'video',
          mimeType: 'video/mp4',
          extension: '.mp4',
          fileSize: 1024 * 1024,
          durationSeconds: 75,
        },
      }),
    );
    expect(tooLong.status).toBe(400);

    // Reject fileSize > 40MB
    const tooBig = await presignPost(
      buildApiRequest('/api/upload/presign', {
        method: 'POST',
        sessionToken: aliceToken,
        body: {
          kind: 'video',
          mimeType: 'video/mp4',
          extension: '.mp4',
          fileSize: 55 * 1024 * 1024,
          durationSeconds: 15,
        },
      }),
    );
    expect(tooBig.status).toBe(400);

    // Publish public, followers-only, and private videos
    const uniqueTag = `tag_${RUN_TAG}`;
    publicVideoId = await uploadAndPublishTestVideo({
      sessionToken: aliceToken,
      caption: `Public synth jam #${uniqueTag} @${bobUsername}`,
      privacy: 'public',
    });
    followersVideoId = await uploadAndPublishTestVideo({
      sessionToken: aliceToken,
      caption: `Followers-only exclusive clip #${uniqueTag}`,
      privacy: 'followers',
    });
    privateVideoId = await uploadAndPublishTestVideo({
      sessionToken: aliceToken,
      caption: 'Private studio draft',
      privacy: 'private',
    });

    // Feed filtered by extracted hashtag returns Alice's public video to Bob
    const tagFeed = await feedGet(
      buildApiRequest(`/api/videos/feed?hashtag=${uniqueTag}`, { sessionToken: bobToken }),
    );
    const tagFeedJson = await tagFeed.json();
    expect(tagFeedJson.items.map((v: { id: string }) => v.id)).toContain(publicVideoId);
    expect(tagFeedJson.items.map((v: { id: string }) => v.id)).not.toContain(followersVideoId);
  });

  it('enforces public / followers / private visibility, follow graph, and bidirectional blocking', async () => {
    // Bob cannot view followers-only or private video before following Alice
    const followersDenied = await videoDetailGet(
      buildApiRequest(`/api/videos/${followersVideoId}`, { sessionToken: bobToken }),
      { params: Promise.resolve({ id: followersVideoId }) },
    );
    expect(followersDenied.status).toBe(403);

    const privateDenied = await videoDetailGet(
      buildApiRequest(`/api/videos/${privateVideoId}`, { sessionToken: bobToken }),
      { params: Promise.resolve({ id: privateVideoId }) },
    );
    expect(privateDenied.status).toBe(403);

    // Bob follows Alice (idempotent when sent twice)
    const f1 = await followPost(
      buildApiRequest(`/api/users/${aliceUsername}/follow`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'follow' },
      }),
      { params: Promise.resolve({ username: aliceUsername }) },
    );
    expect(f1.status).toBe(200);
    const f1Json = await f1.json();
    expect(f1Json.following).toBe(true);

    const f2 = await followPost(
      buildApiRequest(`/api/users/${aliceUsername}/follow`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'follow' },
      }),
      { params: Promise.resolve({ username: aliceUsername }) },
    );
    expect((await f2.json()).followersCount).toBe(f1Json.followersCount);

    // Now Bob CAN view followers-only video, and it appears in Bob's Following feed, while private remains 403!
    const followersAllowed = await videoDetailGet(
      buildApiRequest(`/api/videos/${followersVideoId}`, { sessionToken: bobToken }),
      { params: Promise.resolve({ id: followersVideoId }) },
    );
    expect(followersAllowed.status).toBe(200);

    const privateStillDenied = await videoDetailGet(
      buildApiRequest(`/api/videos/${privateVideoId}`, { sessionToken: bobToken }),
      { params: Promise.resolve({ id: privateVideoId }) },
    );
    expect(privateStillDenied.status).toBe(403);

    // Alice blocks Bob -> severs follow and blocks Bob from even public videos!
    const blockRes = await blockPost(
      buildApiRequest(`/api/users/${bobUsername}/block`, {
        method: 'POST',
        sessionToken: aliceToken,
      }),
      { params: Promise.resolve({ username: bobUsername }) },
    );
    expect(blockRes.status).toBe(200);

    const publicBlocked = await videoDetailGet(
      buildApiRequest(`/api/videos/${publicVideoId}`, { sessionToken: bobToken }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect(publicBlocked.status).toBe(403);

    // Unblock restores public access
    const unblockRes = await blockDelete(
      buildApiRequest(`/api/users/${bobUsername}/block`, {
        method: 'DELETE',
        sessionToken: aliceToken,
      }),
      { params: Promise.resolve({ username: bobUsername }) },
    );
    expect(unblockRes.status).toBe(200);

    const publicRestored = await videoDetailGet(
      buildApiRequest(`/api/videos/${publicVideoId}`, { sessionToken: bobToken }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect(publicRestored.status).toBe(200);
  });

  it('guarantees idempotent likes/bookmarks, anti-inflated views, nested comments, and allowComments toggle', async () => {
    // Idempotent like twice -> count increments by 1
    const l1 = await likePost(
      buildApiRequest(`/api/videos/${publicVideoId}/like`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'like' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    const l1Json = await l1.json();
    expect(l1Json.liked).toBe(true);
    expect(l1Json.likesCount).toBe(1);

    const l2 = await likePost(
      buildApiRequest(`/api/videos/${publicVideoId}/like`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'like' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect((await l2.json()).likesCount).toBe(1);

    // Idempotent unlike twice -> count returns to 0 and never goes negative
    await likePost(
      buildApiRequest(`/api/videos/${publicVideoId}/like`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'unlike' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    const u2 = await likePost(
      buildApiRequest(`/api/videos/${publicVideoId}/like`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'unlike' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect((await u2.json()).likesCount).toBe(0);

    // Idempotent bookmark
    const b1 = await bookmarkPost(
      buildApiRequest(`/api/videos/${publicVideoId}/bookmark`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'bookmark' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect((await b1.json()).bookmarksCount).toBe(1);
    const b2 = await bookmarkPost(
      buildApiRequest(`/api/videos/${publicVideoId}/bookmark`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { action: 'bookmark' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect((await b2.json()).bookmarksCount).toBe(1);

    // Controlled view registration (anti-inflating within 15-min bucket)
    const v1 = await viewPost(
      buildApiRequest(`/api/videos/${publicVideoId}/view`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { watchSeconds: 4 },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    const v1Json = await v1.json();
    expect(v1Json.counted).toBe(true);
    expect(v1Json.viewsCount).toBe(1);

    const v2 = await viewPost(
      buildApiRequest(`/api/videos/${publicVideoId}/view`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { watchSeconds: 8 },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    const v2Json = await v2.json();
    expect(v2Json.counted).toBe(false);
    expect(v2Json.viewsCount).toBe(1);

    // Post root comment + nested reply
    const rootCommentRes = await commentsPost(
      buildApiRequest(`/api/videos/${publicVideoId}/comments`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { content: 'Awesome modular groove!' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect(rootCommentRes.status).toBe(201);
    const rootId = (await rootCommentRes.json()).comment.id as string;

    const replyRes = await commentsPost(
      buildApiRequest(`/api/videos/${publicVideoId}/comments`, {
        method: 'POST',
        sessionToken: aliceToken,
        body: { content: 'Thank you!', parentId: rootId },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect(replyRes.status).toBe(201);

    const threadRes = await commentsGet(
      buildApiRequest(`/api/videos/${publicVideoId}/comments`, { sessionToken: bobToken }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    const threadJson = await threadRes.json();
    expect(threadJson.comments).toHaveLength(1);
    expect(threadJson.comments[0].replies).toHaveLength(1);

    // Alice disables comments -> Bob receives 403 COMMENTS_DISABLED
    const disableRes = await videoPatch(
      buildApiRequest(`/api/videos/${publicVideoId}`, {
        method: 'PATCH',
        sessionToken: aliceToken,
        body: { allowComments: false },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect(disableRes.status).toBe(200);

    const blockedComment = await commentsPost(
      buildApiRequest(`/api/videos/${publicVideoId}/comments`, {
        method: 'POST',
        sessionToken: bobToken,
        body: { content: 'Trying to comment when disabled' },
      }),
      { params: Promise.resolve({ id: publicVideoId }) },
    );
    expect(blockedComment.status).toBe(403);
    expect((await blockedComment.json()).code).toBe('COMMENTS_DISABLED');
  });

  it('paginates For You feed by cursor with zero duplicate videos across pages', async () => {
    // Publish two extra public clips so we have multiple pages at limit=2
    await uploadAndPublishTestVideo({
      sessionToken: aliceToken,
      caption: 'Cursor test clip A',
      privacy: 'public',
    });
    await uploadAndPublishTestVideo({
      sessionToken: aliceToken,
      caption: 'Cursor test clip B',
      privacy: 'public',
    });

    const seenIds = new Set<string>();
    let cursor: string | null = null;
    let pagesFetched = 0;

    do {
      const qs = new URLSearchParams({ tab: 'foryou', limit: '2' });
      if (cursor) qs.set('cursor', cursor);
      const res = await feedGet(
        buildApiRequest(`/api/videos/feed?${qs.toString()}`, { sessionToken: bobToken }),
      );
      expect(res.status).toBe(200);
      const page = await res.json();

      for (const item of page.items as Array<{ id: string }>) {
        expect(seenIds.has(item.id)).toBe(false);
        seenIds.add(item.id);
      }

      cursor = page.nextCursor;
      pagesFetched += 1;
    } while (cursor && pagesFetched < 4);

    expect(pagesFetched).toBeGreaterThanOrEqual(2);
    expect(seenIds.size).toBeGreaterThanOrEqual(3);
  });
});
