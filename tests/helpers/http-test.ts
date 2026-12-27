import { SESSION_COOKIE_NAME } from '@/lib/auth/session';

export const TEST_ORIGIN = 'http://localhost:3000';

export function buildApiRequest(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    rawBody?: Buffer | Uint8Array;
    contentType?: string;
    sessionToken?: string;
    origin?: string | null;
    extraHeaders?: Record<string, string>;
  } = {},
): Request {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.extraHeaders || {});

  if (options.origin !== null) {
    headers.set('Origin', options.origin ?? TEST_ORIGIN);
    headers.set('X-Requested-With', 'PulseReel');
  }

  if (options.sessionToken) {
    headers.set('Cookie', `${SESSION_COOKIE_NAME}=${encodeURIComponent(options.sessionToken)}`);
  }

  let bodyInit: BodyInit | undefined;
  if (options.rawBody) {
    bodyInit = Buffer.from(options.rawBody);
    if (options.contentType) {
      headers.set('Content-Type', options.contentType);
    }
  } else if (options.body !== undefined) {
    bodyInit = JSON.stringify(options.body);
    headers.set('Content-Type', options.contentType ?? 'application/json');
  }

  const url = path.startsWith('http') ? path : `${TEST_ORIGIN}${path}`;
  return new Request(url, {
    method,
    headers,
    body: bodyInit,
  });
}

export function extractCookieFromResponse(res: Response): string | null {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return null;
  const match = new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`).exec(setCookie);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/**
 * Valid minimal WebM EBML header binary payload (passes content-sniffing firewall).
 */
export function createSampleWebmBuffer(sizeBytes = 2048): Buffer {
  const buf = Buffer.alloc(sizeBytes, 0x11);
  // Standard EBML / WebM magic bytes: 0x1A 0x45 0xDF 0xA3
  buf[0] = 0x1a;
  buf[1] = 0x45;
  buf[2] = 0xdf;
  buf[3] = 0xa3;
  return buf;
}
