import { metric } from '@vercel/functions';
import { eq, or } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { verifyPassword } from '@/lib/auth/password';
import { buildSessionCookieOptions, createUserSession, toSafeUser } from '@/lib/auth/session';
import { extractClientIp } from '@/lib/security/rate-limit';
import { normalizeUsername } from '@/lib/security/sanitize';
import { loginSchema } from '@/lib/validation/schemas';

// Precomputed bcrypt cost-12 hash used to equalize timing when user does not exist
const DUMMY_BCRYPT_HASH = '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewdBPj4tbQJ8lW6e';

export async function POST(request: Request) {
  const startedAt = performance.now();
  const guard = await guardMutation(request, {
    rateLimit: { bucket: 'auth:login', limit: 10, windowSeconds: 900 },
  });
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const parsed = loginSchema.parse(body);
    const identifierLower = parsed.identifier.trim().toLowerCase();
    const candidateUsername = normalizeUsername(identifierLower);

    const db = getDb();
    const found = await db
      .select()
      .from(users)
      .where(
        or(
          eq(users.email, identifierLower),
          eq(users.username, candidateUsername || '__invalid__'),
        ),
      )
      .limit(1);

    const user = found[0];
    const passwordValid = await verifyPassword(
      parsed.password,
      user ? user.passwordHash : DUMMY_BCRYPT_HASH,
    );

    if (!user || !passwordValid) {
      metric('auth.login', 1, { outcome: 'invalid_credentials' });
      return jsonError(
        'Invalid email/username or password.',
        'INVALID_CREDENTIALS',
        401,
        guard.rlHeaders,
      );
    }

    if (user.isSuspended) {
      metric('auth.login', 1, { outcome: 'suspended' });
      return jsonError(
        'This account has been suspended by moderation.',
        'ACCOUNT_SUSPENDED',
        403,
        guard.rlHeaders,
      );
    }

    const session = await createUserSession({
      userId: user.id,
      ipAddress: extractClientIp(request),
      userAgent: request.headers.get('user-agent') ?? undefined,
    });

    const response = jsonOk({ user: toSafeUser(user) }, 200, guard.rlHeaders);
    const cookieOpts = buildSessionCookieOptions(session.expiresAt);
    response.cookies.set(cookieOpts.name, session.signedToken, cookieOpts);

    metric('auth.login', 1, { outcome: 'success' });
    return response;
  } catch (err) {
    metric('auth.login', 1, { outcome: 'error' });
    return handleRouteError(err);
  } finally {
    metric('auth.login.duration_ms', performance.now() - startedAt);
  }
}
