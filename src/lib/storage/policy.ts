import crypto from 'node:crypto';

export type UploadKind = 'video' | 'thumbnail' | 'avatar';

export const MAX_VIDEO_BYTES = 40 * 1024 * 1024; // 40 MB Free-Tier friendly limit
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB for thumbnails & avatars
export const MIN_VIDEO_DURATION_SECONDS = 0.5;
export const MAX_VIDEO_DURATION_SECONDS = 60;

const ALLOWED_VIDEO_MIMES: Record<string, readonly string[]> = {
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
};

const ALLOWED_IMAGE_MIMES: Record<string, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

const FORBIDDEN_EXTENSIONS = new Set([
  '.svg',
  '.svgz',
  '.html',
  '.htm',
  '.xhtml',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.php',
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.dll',
  '.xml',
]);

export interface UploadValidationInput {
  kind: UploadKind;
  mimeType: string;
  extension: string;
  fileSize: number;
  durationSeconds?: number;
}

export interface ValidatedUploadSpec {
  kind: UploadKind;
  mimeType: string;
  extension: string;
  maxBytes: number;
  durationSeconds?: number;
  storageKey: string;
}

export function validateUploadPolicy(
  userId: string,
  input: UploadValidationInput,
): { ok: true; spec: ValidatedUploadSpec } | { ok: false; error: string } {
  const mimeType = input.mimeType.trim().toLowerCase();
  const rawExt = input.extension.trim().toLowerCase();
  const extension = rawExt.startsWith('.') ? rawExt : `.${rawExt}`;

  if (!/^\.[a-z0-9]{2,5}$/.test(extension) || FORBIDDEN_EXTENSIONS.has(extension)) {
    return {
      ok: false,
      error: `Extension '${extension}' is forbidden by security policy.`,
    };
  }

  if (!Number.isFinite(input.fileSize) || input.fileSize <= 0) {
    return { ok: false, error: 'File size must be a positive integer.' };
  }

  if (input.kind === 'video') {
    const allowedExts = ALLOWED_VIDEO_MIMES[mimeType];
    if (!allowedExts || !allowedExts.includes(extension)) {
      return {
        ok: false,
        error: 'Only video/mp4 (.mp4) and video/webm (.webm) formats are allowed.',
      };
    }
    if (input.fileSize > MAX_VIDEO_BYTES) {
      return {
        ok: false,
        error: `Video exceeds maximum allowed size of ${MAX_VIDEO_BYTES} bytes (40 MB).`,
      };
    }
    if (
      typeof input.durationSeconds !== 'number' ||
      !Number.isFinite(input.durationSeconds) ||
      input.durationSeconds < MIN_VIDEO_DURATION_SECONDS ||
      input.durationSeconds > MAX_VIDEO_DURATION_SECONDS
    ) {
      return {
        ok: false,
        error: `Video duration must be between ${MIN_VIDEO_DURATION_SECONDS} and ${MAX_VIDEO_DURATION_SECONDS} seconds.`,
      };
    }

    const storageKey = `videos/${userId}/${crypto.randomUUID()}${extension}`;
    return {
      ok: true,
      spec: {
        kind: 'video',
        mimeType,
        extension,
        maxBytes: MAX_VIDEO_BYTES,
        durationSeconds: Number(input.durationSeconds.toFixed(2)),
        storageKey,
      },
    };
  }

  // Thumbnail or Avatar
  const allowedExts = ALLOWED_IMAGE_MIMES[mimeType];
  if (!allowedExts || !allowedExts.includes(extension)) {
    return {
      ok: false,
      error: 'Only JPEG, PNG, and WebP images are allowed (SVG/HTML prohibited).',
    };
  }
  if (input.fileSize > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      error: `Image exceeds maximum allowed size of ${MAX_IMAGE_BYTES} bytes (5 MB).`,
    };
  }

  const folder = input.kind === 'thumbnail' ? 'thumbnails' : 'avatars';
  const storageKey = `${folder}/${userId}/${crypto.randomUUID()}${extension}`;
  return {
    ok: true,
    spec: {
      kind: input.kind,
      mimeType,
      extension,
      maxBytes: MAX_IMAGE_BYTES,
      storageKey,
    },
  };
}

const PRIVATE_IP_HOST_REGEX =
  /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1\]|localhost)/i;

/**
 * Verifies that a confirmed media URL strictly belongs to an authorized storage domain
 * and matches the server-assigned UUID storage key (preventing URL injection & SSRF).
 */
export function verifyTrustedMediaUrl(params: {
  url: string;
  expectedStorageKey: string;
  provider: 'vercel-blob' | 'cloudinary' | 'local';
  appOrigin?: string;
}): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const { url, expectedStorageKey, provider, appOrigin } = params;

  if (!url || url.length > 2048) {
    return { ok: false, error: 'Invalid media URL length.' };
  }

  // Local provider relative path: /api/media/<expectedStorageKey>
  if (provider === 'local') {
    const expectedPath = `/api/media/${expectedStorageKey}`;
    if (url === expectedPath) {
      return { ok: true, normalizedUrl: expectedPath };
    }
    try {
      const parsed = new URL(url);
      if (appOrigin) {
        const expectedOrigin = new URL(appOrigin).origin;
        if (parsed.origin === expectedOrigin && parsed.pathname === expectedPath) {
          return { ok: true, normalizedUrl: expectedPath };
        }
      }
    } catch {
      // Fall through to failure
    }
    return {
      ok: false,
      error: 'Local media URL does not match authorized /api/media storage key.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: 'Malformed media URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'External media URL must use HTTPS.' };
  }

  if (PRIVATE_IP_HOST_REGEX.test(parsed.hostname)) {
    return { ok: false, error: 'Private or loopback media hosts are forbidden (SSRF defense).' };
  }

  if (provider === 'vercel-blob') {
    const isVercelBlobHost = parsed.hostname.endsWith('.public.blob.vercel-storage.com');
    if (!isVercelBlobHost) {
      return { ok: false, error: 'URL hostname is not an authorized Vercel Blob store.' };
    }
    const cleanPathname = parsed.pathname.replace(/^\/+/, '');
    if (cleanPathname !== expectedStorageKey) {
      return { ok: false, error: 'Blob pathname does not match ticket storage key.' };
    }
    return { ok: true, normalizedUrl: `${parsed.origin}/${cleanPathname}` };
  }

  if (provider === 'cloudinary') {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    if (parsed.hostname !== 'res.cloudinary.com' || !cloudName) {
      return { ok: false, error: 'URL hostname is not an authorized Cloudinary store.' };
    }
    if (!parsed.pathname.startsWith(`/${cloudName}/`) || !parsed.pathname.includes(expectedStorageKey.replace(/\.[a-z0-9]+$/i, ''))) {
      return { ok: false, error: 'Cloudinary pathname does not match ticket storage key.' };
    }
    return { ok: true, normalizedUrl: parsed.toString() };
  }

  return { ok: false, error: 'Unsupported storage provider.' };
}
