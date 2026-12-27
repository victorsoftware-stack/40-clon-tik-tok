import crypto from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { getDb } from '@/db';
import { sessions, users, type User } from '@/db/schema';

export const SESSION_COOKIE_NAME = 'pulsereel_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 24) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('AUTH_SECRET must be set and at least 24 characters in production.');
    }
    return 'dev-fallback-secret-pulsereel-local-minimum-32-chars';
  }
  return secret;
}

function signTokenId(rawId: string): string {
  return crypto.createHmac('sha256', getAuthSecret()).update(rawId).digest('hex');
}

function hashSessionToken(signedToken: string): string {
  return crypto.createHash('sha256').update(signedToken).digest('hex');
}

export function createSignedSessionToken(): { signedToken: string; tokenHash: string } {
  const rawId = crypto.randomBytes(32).toString('hex');
  const signature = signTokenId(rawId);
  const signedToken = `${rawId}.${signature}`;
  const tokenHash = hashSessionToken(signedToken);
  return { signedToken, tokenHash };
}

export function verifySignedSessionToken(signedToken: string): string | null {
  const parts = signedToken.split('.');
  if (parts.length !== 2) return null;
  const [rawId, providedSig] = parts;
  if (!rawId || !providedSig || rawId.length !== 64 || providedSig.length !== 64) {
    return null;
  }
  const expectedSig = signTokenId(rawId);
  const a = Buffer.from(providedSig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return hashSessionToken(signedToken);
}

export interface SafeUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
  showLikedVideos: boolean;
  isSuspended: boolean;
  followersCount: number;
  followingCount: number;
  likesReceivedCount: number;
  createdAt: string;
}

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    role: user.role,
    showLikedVideos: user.showLikedVideos,
    isSuspended: user.isSuspended,
    followersCount: user.followersCount,
    followingCount: user.followingCount,
    likesReceivedCount: user.likesReceivedCount,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function createUserSession(params: {
  userId: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ signedToken: string; expiresAt: Date }> {
  const { signedToken, tokenHash } = createSignedSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  const db = getDb();

  await db.insert(sessions).values({
    userId: params.userId,
    tokenHash,
    ipAddress: params.ipAddress?.slice(0, 64) ?? null,
    userAgent: params.userAgent?.slice(0, 255) ?? null,
    expiresAt,
  });

  return { signedToken, expiresAt };
}

export function buildSessionCookieOptions(expiresAt: Date) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function extractSessionTokenFromRequest(request?: Request): string | null {
  if (request) {
    const cookieHeader = request.headers.get('cookie');
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(';')) {
      const [rawName, ...rest] = part.trim().split('=');
      if (rawName === SESSION_COOKIE_NAME) {
        return decodeURIComponent(rest.join('='));
      }
    }
    return null;
  }
  return null;
}

export async function getSessionUserFromToken(signedToken: string | null): Promise<User | null> {
  if (!signedToken) return null;
  const tokenHash = verifySignedSessionToken(signedToken);
  if (!tokenHash) return null;

  const db = getDb();
  const rows = await db
    .select({
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
        eq(users.isSuspended, false),
      ),
    )
    .limit(1);

  return rows[0]?.user ?? null;
}

export async function getCurrentUser(request?: Request): Promise<User | null> {
  if (request) {
    const token = extractSessionTokenFromRequest(request);
    return getSessionUserFromToken(token);
  }
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
  return getSessionUserFromToken(token);
}

export async function revokeSessionByToken(signedToken: string | null): Promise<void> {
  if (!signedToken) return;
  const tokenHash = verifySignedSessionToken(signedToken);
  if (!tokenHash) return;
  const db = getDb();
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.tokenHash, tokenHash));
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  const db = getDb();
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
