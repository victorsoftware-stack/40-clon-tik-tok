import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { head } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';

export type StorageProviderName = 'vercel-blob' | 'cloudinary' | 'local';

export interface PresignedUploadDescriptor {
  provider: StorageProviderName;
  ticketId: string;
  storageKey: string;
  mimeType: string;
  maxBytes: number;
  expiresAt: string;
  // Provider-specific client upload instructions:
  uploadUrl?: string;
  clientToken?: string;
  cloudinaryParams?: Record<string, string>;
}

export function resolveStorageProvider(): StorageProviderName {
  const configured = process.env.STORAGE_PROVIDER?.trim().toLowerCase();
  if (configured === 'local') return 'local';
  if (configured === 'cloudinary' && process.env.CLOUDINARY_CLOUD_NAME) return 'cloudinary';
  if (configured === 'vercel-blob' && process.env.BLOB_READ_WRITE_TOKEN) return 'vercel-blob';

  if (process.env.BLOB_READ_WRITE_TOKEN && process.env.NODE_ENV !== 'test') {
    return 'vercel-blob';
  }
  return 'local';
}

function getLocalSigningSecret(): string {
  return (
    process.env.AUTH_SECRET || 'dev-fallback-secret-pulsereel-local-minimum-32-chars'
  );
}

export function signLocalUploadParams(params: {
  ticketId: string;
  storageKey: string;
  mimeType: string;
  maxBytes: number;
  expiresAtMs: number;
}): string {
  const payload = `${params.ticketId}|${params.storageKey}|${params.mimeType}|${params.maxBytes}|${params.expiresAtMs}`;
  return crypto.createHmac('sha256', getLocalSigningSecret()).update(payload).digest('hex');
}

export function verifyLocalUploadSignature(params: {
  ticketId: string;
  storageKey: string;
  mimeType: string;
  maxBytes: number;
  expiresAtMs: number;
  signature: string;
}): boolean {
  if (Date.now() > params.expiresAtMs) return false;
  const expected = signLocalUploadParams(params);
  const a = Buffer.from(params.signature, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function getLocalUploadsRoot(): string {
  return path.resolve(process.cwd(), '.local-uploads');
}

export function resolveSafeLocalFilePath(storageKey: string): string | null {
  if (!storageKey || storageKey.includes('..') || storageKey.includes('\\')) {
    return null;
  }
  const normalizedKey = storageKey.replace(/^\/+/, '');
  if (!/^(videos|thumbnails|avatars)\/[a-f0-9-]+\/[a-f0-9-]+\.[a-z0-9]{2,5}$/i.test(normalizedKey)) {
    return null;
  }
  const root = getLocalUploadsRoot();
  const fullPath = path.resolve(root, normalizedKey);
  if (!fullPath.startsWith(root + path.sep)) {
    return null;
  }
  return fullPath;
}

export async function createPresignedUpload(params: {
  ticketId: string;
  storageKey: string;
  mimeType: string;
  maxBytes: number;
  expiresAt: Date;
}): Promise<PresignedUploadDescriptor> {
  const provider = resolveStorageProvider();
  const expiresAtMs = params.expiresAt.getTime();

  if (provider === 'vercel-blob') {
    const clientToken = await generateClientTokenFromReadWriteToken({
      pathname: params.storageKey,
      allowedContentTypes: [params.mimeType],
      maximumSizeInBytes: params.maxBytes,
      validUntil: expiresAtMs,
      addRandomSuffix: false,
      allowOverwrite: false,
    });

    return {
      provider: 'vercel-blob',
      ticketId: params.ticketId,
      storageKey: params.storageKey,
      mimeType: params.mimeType,
      maxBytes: params.maxBytes,
      expiresAt: params.expiresAt.toISOString(),
      clientToken,
    };
  }

  if (provider === 'cloudinary') {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME!;
    const apiKey = process.env.CLOUDINARY_API_KEY!;
    const apiSecret = process.env.CLOUDINARY_API_SECRET!;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const publicId = params.storageKey.replace(/\.[a-z0-9]+$/i, '');
    const toSign = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(toSign).digest('hex');
    const resourceType = params.mimeType.startsWith('video/') ? 'video' : 'image';

    return {
      provider: 'cloudinary',
      ticketId: params.ticketId,
      storageKey: params.storageKey,
      mimeType: params.mimeType,
      maxBytes: params.maxBytes,
      expiresAt: params.expiresAt.toISOString(),
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
      cloudinaryParams: {
        api_key: apiKey,
        timestamp,
        public_id: publicId,
        signature,
      },
    };
  }

  const sig = signLocalUploadParams({
    ticketId: params.ticketId,
    storageKey: params.storageKey,
    mimeType: params.mimeType,
    maxBytes: params.maxBytes,
    expiresAtMs,
  });

  const query = new URLSearchParams({
    ticketId: params.ticketId,
    key: params.storageKey,
    mime: params.mimeType,
    max: String(params.maxBytes),
    exp: String(expiresAtMs),
    sig,
  });

  return {
    provider: 'local',
    ticketId: params.ticketId,
    storageKey: params.storageKey,
    mimeType: params.mimeType,
    maxBytes: params.maxBytes,
    expiresAt: params.expiresAt.toISOString(),
    uploadUrl: `/api/upload/local-put?${query.toString()}`,
  };
}

/**
 * Confirms the uploaded object actually exists on storage and respects size & MIME limits.
 */
export async function verifyStoredObjectMetadata(params: {
  provider: StorageProviderName;
  url: string;
  storageKey: string;
  expectedMimeType: string;
  maxBytes: number;
}): Promise<{ ok: true; sizeBytes: number } | { ok: false; error: string }> {
  if (params.provider === 'vercel-blob') {
    try {
      const meta = await head(params.url);
      if (meta.size <= 0 || meta.size > params.maxBytes) {
        return { ok: false, error: 'Uploaded blob size violates policy limits.' };
      }
      const actualMime = meta.contentType.split(';')[0]?.trim().toLowerCase();
      if (actualMime !== params.expectedMimeType) {
        return { ok: false, error: 'Uploaded blob MIME type does not match signed ticket.' };
      }
      return { ok: true, sizeBytes: meta.size };
    } catch {
      return { ok: false, error: 'Uploaded blob could not be verified in Vercel Blob store.' };
    }
  }

  if (params.provider === 'local') {
    const localPath = resolveSafeLocalFilePath(params.storageKey);
    if (!localPath) {
      return { ok: false, error: 'Unsafe local storage key.' };
    }
    try {
      const stat = await fs.stat(localPath);
      if (!stat.isFile() || stat.size <= 0 || stat.size > params.maxBytes) {
        return { ok: false, error: 'Local uploaded file is missing or exceeds size policy.' };
      }
      return { ok: true, sizeBytes: stat.size };
    } catch {
      return { ok: false, error: 'Local uploaded file was not found.' };
    }
  }

  return { ok: true, sizeBytes: 0 };
}
