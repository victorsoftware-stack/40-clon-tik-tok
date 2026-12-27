import { metric } from '@vercel/functions';
import { getDb } from '@/db';
import { uploadTickets } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { createPresignedUpload, resolveStorageProvider } from '@/lib/storage/adapter';
import { validateUploadPolicy } from '@/lib/storage/policy';
import { presignUploadSchema } from '@/lib/validation/schemas';

export async function POST(request: Request) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'upload:presign', limit: 20, windowSeconds: 900 },
  });
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const parsed = presignUploadSchema.parse(body);

    const validation = validateUploadPolicy(guard.user!.id, parsed);
    if (!validation.ok) {
      metric('upload.presign', 1, { outcome: 'rejected_policy' });
      return jsonError(validation.error, 'UPLOAD_POLICY_REJECTED', 400, guard.rlHeaders);
    }

    const provider = resolveStorageProvider();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
    const db = getDb();

    const [ticket] = await db
      .insert(uploadTickets)
      .values({
        userId: guard.user!.id,
        kind: validation.spec.kind,
        storageKey: validation.spec.storageKey,
        provider,
        mimeType: validation.spec.mimeType,
        maxBytes: validation.spec.maxBytes,
        durationSeconds: validation.spec.durationSeconds ?? null,
        status: 'pending',
        expiresAt,
      })
      .returning();

    const presigned = await createPresignedUpload({
      ticketId: ticket!.id,
      storageKey: ticket!.storageKey,
      mimeType: ticket!.mimeType,
      maxBytes: ticket!.maxBytes,
      expiresAt,
    });

    metric('upload.presign', 1, { outcome: 'success', provider });
    return jsonOk({ upload: presigned }, 201, guard.rlHeaders);
  } catch (err) {
    metric('upload.presign', 1, { outcome: 'error' });
    return handleRouteError(err);
  }
}
