import { sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { rateLimits } from '@/db/schema';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return '127.0.0.1';
}

/**
 * Atomic PostgreSQL-backed rate limiter safe for serverless Vercel instances.
 */
export async function checkRateLimit(params: {
  bucket: string;
  identifier: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const { bucket, identifier, limit, windowSeconds } = params;
  const nowMs = Date.now();
  const windowMs = windowSeconds * 1000;
  const bucketStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowStart = new Date(bucketStartMs);
  const resetAt = new Date(bucketStartMs + windowMs);
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt.getTime() - nowMs) / 1000));

  const key = `${bucket}:${identifier}`.slice(0, 180);
  const db = getDb();

  const [row] = await db
    .insert(rateLimits)
    .values({
      key,
      windowStart,
      hits: 1,
    })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: {
        hits: sql`${rateLimits.hits} + 1`,
      },
    })
    .returning({ hits: rateLimits.hits });

  const hits = row?.hits ?? 1;
  const allowed = hits <= limit;
  const remaining = Math.max(0, limit - hits);

  return {
    allowed,
    limit,
    remaining,
    resetAt,
    retryAfterSeconds,
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetAt.getTime() / 1000)),
    ...(result.allowed ? {} : { 'Retry-After': String(result.retryAfterSeconds) }),
  };
}
