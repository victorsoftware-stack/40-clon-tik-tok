import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { uploadTickets } from '@/db/schema';
import { jsonError, jsonOk } from '@/lib/api/http';
import { verifyCsrfRequest } from '@/lib/security/csrf';
import { resolveSafeLocalFilePath, verifyLocalUploadSignature } from '@/lib/storage/adapter';

/**
 * Inspects leading bytes to block disguised HTML, SVG, XML/script, or Windows/ELF executable payloads.
 */
function hasMaliciousMagicBytes(buf: Buffer): boolean {
  if (buf.length < 4) return true;
  // Windows PE executable "MZ" or ELF binary "\x7FELF"
  if ((buf[0] === 0x4d && buf[1] === 0x5a) || (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46)) {
    return true;
  }
  const headText = buf.subarray(0, Math.min(256, buf.length)).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<script') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<?php')
  ) {
    return true;
  }
  return false;
}

export async function PUT(request: Request) {
  const csrf = verifyCsrfRequest(request);
  if (!csrf.ok) {
    return jsonError(csrf.reason || 'CSRF forbidden', 'CSRF_FORBIDDEN', 403);
  }

  const url = new URL(request.url);
  const ticketId = url.searchParams.get('ticketId') ?? '';
  const storageKey = url.searchParams.get('key') ?? '';
  const mimeType = url.searchParams.get('mime') ?? '';
  const maxBytes = Number(url.searchParams.get('max') ?? '0');
  const expiresAtMs = Number(url.searchParams.get('exp') ?? '0');
  const signature = url.searchParams.get('sig') ?? '';

  if (
    !ticketId ||
    !storageKey ||
    !mimeType ||
    !Number.isFinite(maxBytes) ||
    maxBytes <= 0 ||
    !signature
  ) {
    return jsonError('Invalid signed upload parameters.', 'INVALID_SIGNED_URL', 400);
  }

  const validSig = verifyLocalUploadSignature({
    ticketId,
    storageKey,
    mimeType,
    maxBytes,
    expiresAtMs,
    signature,
  });

  if (!validSig) {
    return jsonError('Expired or invalid upload signature.', 'INVALID_SIGNATURE', 403);
  }

  const contentTypeHeader = (request.headers.get('content-type') || '')
    .split(';')[0]
    ?.trim()
    .toLowerCase();
  if (contentTypeHeader && contentTypeHeader !== mimeType) {
    return jsonError('Content-Type does not match signed upload policy.', 'MIME_MISMATCH', 400);
  }

  const safePath = resolveSafeLocalFilePath(storageKey);
  if (!safePath) {
    return jsonError('Invalid storage destination key.', 'UNSAFE_STORAGE_KEY', 400);
  }

  const db = getDb();
  const [ticket] = await db
    .select()
    .from(uploadTickets)
    .where(and(eq(uploadTickets.id, ticketId), eq(uploadTickets.status, 'pending')))
    .limit(1);

  if (!ticket || ticket.storageKey !== storageKey || ticket.expiresAt.getTime() < Date.now()) {
    return jsonError('Upload ticket is invalid or already consumed.', 'INVALID_TICKET', 403);
  }

  const arrayBuffer = await request.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.byteLength <= 0 || buffer.byteLength > maxBytes) {
    return jsonError('Uploaded payload violates size bounds.', 'PAYLOAD_SIZE_VIOLATION', 413);
  }

  if (hasMaliciousMagicBytes(buffer)) {
    return jsonError(
      'File binary signature rejected by content-sniffing firewall.',
      'MALICIOUS_PAYLOAD_DETECTED',
      400,
    );
  }

  await fs.mkdir(path.dirname(safePath), { recursive: true });
  await fs.writeFile(safePath, buffer);

  return jsonOk({
    url: `/api/media/${storageKey}`,
    pathname: storageKey,
    sizeBytes: buffer.byteLength,
  });
}
