'use client';

import { put as vercelBlobClientPut } from '@vercel/blob/client';
import type { PresignedUploadDescriptor } from '@/lib/storage/adapter';

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'PulseReel');
  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'same-origin',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data as T;
}

/**
 * Performs a 2-step direct presigned upload from browser -> storage provider
 * (Vercel Blob Free Tier, Cloudinary Free Tier, or Local signed adapter),
 * bypassing Vercel Function payload limits.
 */
export async function uploadFileDirectPresigned(params: {
  kind: 'video' | 'thumbnail' | 'avatar';
  file: File | Blob;
  filename: string;
  durationSeconds?: number;
  onProgress?: (percent: number) => void;
}): Promise<{ ticketId: string; url: string; storageKey: string }> {
  const extMatch = params.filename.toLowerCase().match(/\.[a-z0-9]{2,5}$/);
  const extension = extMatch ? extMatch[0] : params.kind === 'video' ? '.webm' : '.png';
  const mimeType =
    params.file.type?.split(';')[0]?.trim().toLowerCase() ||
    (extension === '.mp4'
      ? 'video/mp4'
      : extension === '.webm'
        ? 'video/webm'
        : 'image/png');

  const presignRes = await apiFetch<{ upload: PresignedUploadDescriptor }>(
    '/api/upload/presign',
    {
      method: 'POST',
      body: JSON.stringify({
        kind: params.kind,
        mimeType,
        extension,
        fileSize: params.file.size,
        ...(typeof params.durationSeconds === 'number'
          ? { durationSeconds: params.durationSeconds }
          : {}),
      }),
    },
  );

  const descriptor = presignRes.upload;
  params.onProgress?.(15);

  if (descriptor.provider === 'vercel-blob' && descriptor.clientToken) {
    const blobResult = await vercelBlobClientPut(descriptor.storageKey, params.file, {
      access: 'public',
      token: descriptor.clientToken,
      contentType: mimeType,
      onUploadProgress: (evt) => {
        params.onProgress?.(Math.round(15 + evt.percentage * 0.8));
      },
    });
    params.onProgress?.(100);
    return {
      ticketId: descriptor.ticketId,
      url: blobResult.url,
      storageKey: descriptor.storageKey,
    };
  }

  if (
    descriptor.provider === 'cloudinary' &&
    descriptor.uploadUrl &&
    descriptor.cloudinaryParams
  ) {
    const form = new FormData();
    form.append('file', params.file);
    for (const [k, v] of Object.entries(descriptor.cloudinaryParams)) {
      form.append(k, v);
    }
    const cloudRes = await fetch(descriptor.uploadUrl, {
      method: 'POST',
      body: form,
    });
    const cloudData = await cloudRes.json();
    if (!cloudRes.ok || !cloudData.secure_url) {
      throw new Error(cloudData?.error?.message || 'Cloudinary direct upload failed');
    }
    params.onProgress?.(100);
    return {
      ticketId: descriptor.ticketId,
      url: cloudData.secure_url as string,
      storageKey: descriptor.storageKey,
    };
  }

  if (descriptor.provider === 'local' && descriptor.uploadUrl) {
    const putRes = await fetch(descriptor.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
        'X-Requested-With': 'PulseReel',
      },
      body: params.file,
      credentials: 'same-origin',
    });
    const putData = await putRes.json().catch(() => ({}));
    if (!putRes.ok || !putData.url) {
      throw new Error(putData?.error || 'Local signed upload failed');
    }
    params.onProgress?.(100);
    return {
      ticketId: descriptor.ticketId,
      url: putData.url as string,
      storageKey: descriptor.storageKey,
    };
  }

  throw new Error('Invalid presigned upload configuration returned by server');
}
