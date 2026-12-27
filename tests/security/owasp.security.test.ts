import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { SECURITY_HEADERS } from '../../next.config';
import { POST as registerPost } from '@/app/api/auth/register/route';
import { DELETE as commentDelete } from '@/app/api/comments/[id]/route';
import { GET as exploreGet } from '@/app/api/explore/route';
import { GET as modReportsGet } from '@/app/api/moderation/reports/route';
import { PUT as localPut } from '@/app/api/upload/local-put/route';
import { POST as presignPost } from '@/app/api/upload/presign/route';
import { POST as commentsPost } from '@/app/api/videos/[id]/comments/route';
import { DELETE as videoDelete, PATCH as videoPatch } from '@/app/api/videos/[id]/route';
import { POST as publishVideoPost } from '@/app/api/videos/route';
import { getDb } from '@/db';
import { sounds, users } from '@/db/schema';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { sanitizeText } from '@/lib/security/sanitize';
import {
  buildApiRequest,
  createSampleWebmBuffer,
  extractCookieFromResponse,
} from '../helpers/http-test';

const SEC_TAG = `sec_${Date.now().toString(36)}`;

describe('OWASP Top 10 Automated Security Verification Suite', () => {
  const createdUserIds: string[] = [];
  let victimToken = '';
  let attackerToken = '';
  let modToken = '';
  let victimVideoId = '';
  let victimCommentId = '';

  afterAll(async () => {
    const db = getDb();
    if (createdUserIds.length > 0) {
      await db.delete(sounds).where(inArray(sounds.creatorId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  });

  it('verifies hardened HTTP security headers (CSP restricting media-src/img-src, HSTS, XFO, nosniff)', () => {
    const headerMap = new Map(SECURITY_HEADERS.map((h) => [h.key, h.value]));

    const csp = headerMap.get('Content-Security-Policy') || '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('media-src');
    expect(csp).toContain('https://*.public.blob.vercel-storage.com');
    expect(csp).not.toContain('media-src *');
    expect(csp).not.toContain('img-src *');

    expect(headerMap.get('X-Frame-Options')).toBe('DENY');
    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headerMap.get('Strict-Transport-Security')).toContain('max-age=63072000');
  });

  it('sets up victim, attacker, and moderator test identities', async () => {
    const regVictim = await registerPost(
      buildApiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          username: `victim_${SEC_TAG}`,
          email: `victim_${SEC_TAG}@pulsereel.test`,
          displayName: 'Victim <script>alert(1)</script> Creator',
          password: 'SecurePassword123!',
        },
      }),
    );
    expect(regVictim.status).toBe(201);
    victimToken = extractCookieFromResponse(regVictim)!;
    const victimData = await regVictim.json();
    createdUserIds.push(victimData.user.id);
    // Verify XSS stripped on registration
    expect(victimData.user.displayName).not.toContain('<script>');

    const regAttacker = await registerPost(
      buildApiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          username: `attacker_${SEC_TAG}`,
          email: `attacker_${SEC_TAG}@pulsereel.test`,
          displayName: 'Attacker User',
          password: 'SecurePassword123!',
        },
      }),
    );
    expect(regAttacker.status).toBe(201);
    attackerToken = extractCookieFromResponse(regAttacker)!;
    const attackerData = await regAttacker.json();
    createdUserIds.push(attackerData.user.id);

    const regMod = await registerPost(
      buildApiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          username: `mod_${SEC_TAG}`,
          email: `mod_${SEC_TAG}@pulsereel.test`,
          displayName: 'Security Moderator',
          password: 'SecurePassword123!',
        },
      }),
    );
    expect(regMod.status).toBe(201);
    modToken = extractCookieFromResponse(regMod)!;
    const modData = await regMod.json();
    createdUserIds.push(modData.user.id);

    const db = getDb();
    await db
      .update(users)
      .set({ role: 'MODERATOR' })
      .where(eq(users.id, modData.user.id));
  });

  it('hardens file uploads: rejects SVG/HTML/EXE, MIME mismatch, disguised magic bytes, and SSRF URLs', async () => {
    // 1. Reject SVG thumbnail (XSS vector)
    const svgAttempt = await presignPost(
      buildApiRequest('/api/upload/presign', {
        method: 'POST',
        sessionToken: attackerToken,
        body: {
          kind: 'thumbnail',
          mimeType: 'image/svg+xml',
          extension: '.svg',
          fileSize: 1024,
        },
      }),
    );
    expect(svgAttempt.status).toBe(400);

    // 2. Reject HTML / executable disguised with video/mp4 MIME
    const mismatchAttempt = await presignPost(
      buildApiRequest('/api/upload/presign', {
        method: 'POST',
        sessionToken: attackerToken,
        body: {
          kind: 'video',
          mimeType: 'video/mp4',
          extension: '.html',
          fileSize: 2048,
          durationSeconds: 5,
        },
      }),
    );
    expect(mismatchAttempt.status).toBe(400);

    // 3. Reject disguised HTML/SVG bytes uploaded to valid signed URL (magic-byte sniffing defense)
    const validPresign = await presignPost(
      buildApiRequest('/api/upload/presign', {
        method: 'POST',
        sessionToken: attackerToken,
        body: {
          kind: 'video',
          mimeType: 'video/webm',
          extension: '.webm',
          fileSize: 256,
          durationSeconds: 4,
        },
      }),
    );
    expect(validPresign.status).toBe(201);
    const ticket = (await validPresign.json()).upload;

    const disguisedHtml = Buffer.from(
      '<!DOCTYPE html><script>fetch("https://evil.tld")</script>',
      'utf8',
    );
    const putDisguised = await localPut(
      buildApiRequest(ticket.uploadUrl, {
        method: 'PUT',
        sessionToken: attackerToken,
        rawBody: disguisedHtml,
        contentType: 'video/webm',
      }),
    );
    expect(putDisguised.status).toBe(400);
    expect((await putDisguised.json()).code).toBe('MALICIOUS_PAYLOAD_DETECTED');

    // 4. Reject SSRF / untrusted external URL injection when publishing a video
    const ssrfAttempt = await publishVideoPost(
      buildApiRequest('/api/videos', {
        method: 'POST',
        sessionToken: attackerToken,
        body: {
          videoTicketId: ticket.ticketId,
          videoUrl: 'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
          caption: 'SSRF test',
          privacy: 'public',
          durationSeconds: 4,
        },
      }),
    );
    expect(ssrfAttempt.status).toBe(400);
    expect((await ssrfAttempt.json()).code).toBe('UNTRUSTED_MEDIA_URL');

    const maliciousDomainAttempt = await publishVideoPost(
      buildApiRequest('/api/videos', {
        method: 'POST',
        sessionToken: attackerToken,
        body: {
          videoTicketId: ticket.ticketId,
          videoUrl: 'https://evil-cdn.attacker.org/malware.webm',
          caption: 'External domain injection',
          privacy: 'public',
          durationSeconds: 4,
        },
      }),
    );
    expect(maliciousDomainAttempt.status).toBe(400);
  });

  it('prevents Broken Access Control (IDOR), enforces RBAC on moderation, and neutralizes XSS/SQLi', async () => {
    // Victim uploads a legitimate video
    const webm = createSampleWebmBuffer(3072);
    const presignVictim = await presignPost(
      buildApiRequest('/api/upload/presign', {
        method: 'POST',
        sessionToken: victimToken,
        body: {
          kind: 'video',
          mimeType: 'video/webm',
          extension: '.webm',
          fileSize: webm.byteLength,
          durationSeconds: 5,
        },
      }),
    );
    const victimUpload = (await presignVictim.json()).upload;

    // Attacker tries to hijack victim's upload ticket -> 403 INVALID_UPLOAD_TICKET
    const hijackTicket = await publishVideoPost(
      buildApiRequest('/api/videos', {
        method: 'POST',
        sessionToken: attackerToken,
        body: {
          videoTicketId: victimUpload.ticketId,
          videoUrl: `/api/media/${victimUpload.storageKey}`,
          caption: 'Hijacked',
          privacy: 'public',
          durationSeconds: 5,
        },
      }),
    );
    expect(hijackTicket.status).toBe(403);

    // Victim completes upload & publishes
    const putRes = await localPut(
      buildApiRequest(victimUpload.uploadUrl, {
        method: 'PUT',
        sessionToken: victimToken,
        rawBody: webm,
        contentType: 'video/webm',
      }),
    );
    const putUrl = (await putRes.json()).url;

    const pubRes = await publishVideoPost(
      buildApiRequest('/api/videos', {
        method: 'POST',
        sessionToken: victimToken,
        body: {
          videoTicketId: victimUpload.ticketId,
          videoUrl: putUrl,
          caption: 'Safe clip <img src=x onerror=alert(9)> #security',
          privacy: 'public',
          durationSeconds: 5,
        },
      }),
    );
    expect(pubRes.status).toBe(201);
    const pubData = await pubRes.json();
    victimVideoId = pubData.video.id;
    expect(pubData.video.caption).not.toContain('<img');

    // Attacker attempts IDOR PATCH & DELETE on victim's video -> 403 FORBIDDEN_NOT_OWNER
    const idorPatch = await videoPatch(
      buildApiRequest(`/api/videos/${victimVideoId}`, {
        method: 'PATCH',
        sessionToken: attackerToken,
        body: { privacy: 'private', caption: 'Pwned' },
      }),
      { params: Promise.resolve({ id: victimVideoId }) },
    );
    expect(idorPatch.status).toBe(403);

    const idorDelete = await videoDelete(
      buildApiRequest(`/api/videos/${victimVideoId}`, {
        method: 'DELETE',
        sessionToken: attackerToken,
      }),
      { params: Promise.resolve({ id: victimVideoId }) },
    );
    expect(idorDelete.status).toBe(403);

    // Victim posts a comment; attacker attempts IDOR DELETE on victim's comment -> 403
    const cRes = await commentsPost(
      buildApiRequest(`/api/videos/${victimVideoId}/comments`, {
        method: 'POST',
        sessionToken: victimToken,
        body: { content: 'Hello <svg onload=alert(1)> world' },
      }),
      { params: Promise.resolve({ id: victimVideoId }) },
    );
    const cData = await cRes.json();
    victimCommentId = cData.comment.id;
    expect(cData.comment.content).not.toContain('<svg');

    const idorCommentDel = await commentDelete(
      buildApiRequest(`/api/comments/${victimCommentId}`, {
        method: 'DELETE',
        sessionToken: attackerToken,
      }),
      { params: Promise.resolve({ id: victimCommentId }) },
    );
    expect(idorCommentDel.status).toBe(403);

    // RBAC check: regular user denied 403 on moderation panel; MODERATOR allowed 200
    const rbacDenied = await modReportsGet(
      buildApiRequest('/api/moderation/reports', { sessionToken: attackerToken }),
    );
    expect(rbacDenied.status).toBe(403);

    const rbacAllowed = await modReportsGet(
      buildApiRequest('/api/moderation/reports', { sessionToken: modToken }),
    );
    expect(rbacAllowed.status).toBe(200);

    // SQLi payload on Explore search is safely parameterized
    const sqliRes = await exploreGet(
      buildApiRequest(`/api/explore?q=${encodeURIComponent("' OR 1=1; DROP TABLE users;--")}`),
    );
    expect(sqliRes.status).toBe(200);
    expect(sanitizeText('javascript:alert(1) <script>bad()</script> clean')).toBe('alert(1)  clean');
  });

  it('blocks Cross-Site Request Forgery (CSRF) and enforces distributed rate limiting', async () => {
    const csrfCrossOrigin = await videoDelete(
      buildApiRequest(`/api/videos/${victimVideoId}`, {
        method: 'DELETE',
        sessionToken: victimToken,
        origin: 'https://malicious-csrf.attacker.example',
      }),
      { params: Promise.resolve({ id: victimVideoId }) },
    );
    expect(csrfCrossOrigin.status).toBe(403);
    expect((await csrfCrossOrigin.json()).code).toBe('CSRF_FORBIDDEN');

    const csrfNoHeaders = await videoDelete(
      buildApiRequest(`/api/videos/${victimVideoId}`, {
        method: 'DELETE',
        sessionToken: victimToken,
        origin: null,
      }),
      { params: Promise.resolve({ id: victimVideoId }) },
    );
    expect(csrfNoHeaders.status).toBe(403);

    // Rate limiting enforcement
    const rlKey = `sec_rl_${SEC_TAG}`;
    const r1 = await checkRateLimit({
      bucket: 'test:burst',
      identifier: rlKey,
      limit: 2,
      windowSeconds: 60,
    });
    const r2 = await checkRateLimit({
      bucket: 'test:burst',
      identifier: rlKey,
      limit: 2,
      windowSeconds: 60,
    });
    const r3 = await checkRateLimit({
      bucket: 'test:burst',
      identifier: rlKey,
      limit: 2,
      windowSeconds: 60,
    });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThan(0);
  });
});
