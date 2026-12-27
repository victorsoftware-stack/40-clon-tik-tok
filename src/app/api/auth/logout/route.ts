import { guardMutation, jsonOk } from '@/lib/api/http';
import {
  extractSessionTokenFromRequest,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';

export async function POST(request: Request) {
  const guard = await guardMutation(request);
  if (!guard.ok) return guard.response;

  const token = extractSessionTokenFromRequest(request);
  await revokeSessionByToken(token);

  const response = jsonOk({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
