import type { NextRequest } from 'next/server';

/**
 * Strict CSRF protection for mutating API requests (POST, PUT, PATCH, DELETE).
 * Verifies Fetch Metadata (Sec-Fetch-Site) and Origin/Referer host matching.
 */
export function verifyCsrfRequest(request: Request | NextRequest): {
  ok: boolean;
  reason?: string;
} {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite.toLowerCase() === 'cross-site') {
    return { ok: false, reason: 'Cross-site request blocked by Sec-Fetch-Site policy.' };
  }

  const allowedHosts = new Set<string>();
  const hostHeader = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (hostHeader) {
    allowedHosts.add(hostHeader.toLowerCase());
  }

  try {
    const reqUrl = new URL(request.url);
    allowedHosts.add(reqUrl.host.toLowerCase());
  } catch {
    // Ignore malformed URL fallback
  }

  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      allowedHosts.add(new URL(process.env.NEXT_PUBLIC_APP_URL).host.toLowerCase());
    } catch {
      // Ignore invalid env URL
    }
  }

  if (process.env.VERCEL_URL) {
    allowedHosts.add(process.env.VERCEL_URL.toLowerCase());
  }

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!allowedHosts.has(originHost)) {
        return { ok: false, reason: `Origin host '${originHost}' is not trusted.` };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Malformed Origin header.' };
    }
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (!allowedHosts.has(refererHost)) {
        return { ok: false, reason: `Referer host '${refererHost}' is not trusted.` };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Malformed Referer header.' };
    }
  }

  const requestedWith = request.headers.get('x-requested-with');
  if (requestedWith === 'PulseReel') {
    return { ok: true };
  }

  return {
    ok: false,
    reason: 'Missing trusted Origin, Referer, or X-Requested-With anti-CSRF header.',
  };
}
