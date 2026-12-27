import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { getCurrentUser } from '@/lib/auth/session';
import type { User } from '@/db/schema';
import { verifyCsrfRequest } from '@/lib/security/csrf';
import {
  checkRateLimit,
  extractClientIp,
  rateLimitHeaders,
  type RateLimitResult,
} from '@/lib/security/rate-limit';

export function jsonOk<T>(data: T, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function jsonError(
  error: string,
  code: string,
  status: number,
  extraHeaders?: Record<string, string>,
) {
  return NextResponse.json(
    {
      error,
      code,
    },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        ...extraHeaders,
      },
    },
  );
}

export function handleRouteError(err: unknown) {
  if (err instanceof ZodError) {
    const message = err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    return jsonError(message, 'VALIDATION_ERROR', 400);
  }
  console.error('[API Error]', err);
  return jsonError('Internal server error', 'INTERNAL_ERROR', 500);
}

export async function guardMutation(
  request: Request,
  options?: {
    requireAuth?: boolean;
    requireRoles?: Array<'USER' | 'MODERATOR' | 'ADMIN'>;
    rateLimit?: {
      bucket: string;
      limit: number;
      windowSeconds: number;
    };
  },
): Promise<
  | { ok: true; user: User | null; rlHeaders: Record<string, string> }
  | { ok: false; response: NextResponse }
> {
  const csrf = verifyCsrfRequest(request);
  if (!csrf.ok) {
    return {
      ok: false,
      response: jsonError(csrf.reason || 'CSRF validation failed', 'CSRF_FORBIDDEN', 403),
    };
  }

  const user = await getCurrentUser(request);
  if (options?.requireAuth && !user) {
    return {
      ok: false,
      response: jsonError('Authentication required', 'UNAUTHORIZED', 401),
    };
  }

  if (options?.requireRoles && (!user || !options.requireRoles.includes(user.role))) {
    return {
      ok: false,
      response: jsonError('Insufficient role permissions', 'FORBIDDEN', 403),
    };
  }

  let rlHeaders: Record<string, string> = {};
  if (options?.rateLimit) {
    const identifier = user ? `u:${user.id}` : `ip:${extractClientIp(request)}`;
    const rl: RateLimitResult = await checkRateLimit({
      bucket: options.rateLimit.bucket,
      identifier,
      limit: options.rateLimit.limit,
      windowSeconds: options.rateLimit.windowSeconds,
    });
    rlHeaders = rateLimitHeaders(rl);
    if (!rl.allowed) {
      return {
        ok: false,
        response: jsonError(
          'Too many requests. Please wait before trying again.',
          'RATE_LIMITED',
          429,
          rlHeaders,
        ),
      };
    }
  }

  return { ok: true, user, rlHeaders };
}
