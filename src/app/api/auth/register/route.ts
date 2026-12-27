import { metric } from '@vercel/functions';
import { eq, or } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { hashPassword } from '@/lib/auth/password';
import { buildSessionCookieOptions, createUserSession, toSafeUser } from '@/lib/auth/session';
import { extractClientIp } from '@/lib/security/rate-limit';
import { sanitizeText } from '@/lib/security/sanitize';
import { registerSchema } from '@/lib/validation/schemas';

export async function POST(request: Request) {
  const startedAt = performance.now();
  const guard = await guardMutation(request, {
    rateLimit: { bucket: 'auth:register', limit: 10, windowSeconds: 900 },
  });
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const parsed = registerSchema.parse(body);
    const cleanDisplayName = sanitizeText(parsed.displayName, 80);

    if (cleanDisplayName.length < 2) {
      return jsonError('Display name is invalid after sanitization.', 'INVALID_DISPLAY_NAME', 400);
    }

    const db = getDb();
    const existing = await db
      .select({ id: users.id, username: users.username, email: users.email })
      .from(users)
      .where(or(eq(users.username, parsed.username), eq(users.email, parsed.email)))
      .limit(1);

    if (existing[0]) {
      const field = existing[0].username === parsed.username ? 'username' : 'email';
      metric('auth.register', 1, { outcome: 'conflict' });
      return jsonError(
        `An account with this ${field} already exists.`,
        'ACCOUNT_EXISTS',
        409,
        guard.rlHeaders,
      );
    }

    const passwordHash = await hashPassword(parsed.password);
    const [created] = await db
      .insert(users)
      .values({
        username: parsed.username,
        email: parsed.email,
        passwordHash,
        displayName: cleanDisplayName,
        bio: '',
        role: 'USER',
      })
      .returning();

    const session = await createUserSession({
      userId: created!.id,
      ipAddress: extractClientIp(request),
      userAgent: request.headers.get('user-agent') ?? undefined,
    });

    const response = jsonOk({ user: toSafeUser(created!) }, 201, guard.rlHeaders);
    response.cookies.set(
      buildSessionCookieOptions(session.expiresAt).name,
      session.signedToken,
      buildSessionCookieOptions(session.expiresAt),
    );

    metric('auth.register', 1, { outcome: 'success' });
    return response;
  } catch (err) {
    metric('auth.register', 1, { outcome: 'error' });
    return handleRouteError(err);
  } finally {
    metric('auth.register.duration_ms', performance.now() - startedAt);
  }
}
