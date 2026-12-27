import { metric } from '@vercel/functions';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import {
  hashtags,
  notifications,
  sounds,
  uploadTickets,
  users,
  videoHashtags,
  videos,
} from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { extractHashtags, extractMentions, sanitizeText } from '@/lib/security/sanitize';
import { getBlockedUserIds } from '@/lib/services/access';
import {
  type StorageProviderName,
  verifyStoredObjectMetadata,
} from '@/lib/storage/adapter';
import { verifyTrustedMediaUrl } from '@/lib/storage/policy';
import { publishVideoSchema } from '@/lib/validation/schemas';

export async function POST(request: Request) {
  const startedAt = performance.now();
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'videos:publish', limit: 15, windowSeconds: 900 },
  });
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const parsed = publishVideoSchema.parse(body);
    const user = guard.user!;
    const db = getDb();
    const appOrigin = new URL(request.url).origin;

    // 1. Validate video upload ticket ownership, status, and expiration
    const [videoTicket] = await db
      .select()
      .from(uploadTickets)
      .where(
        and(
          eq(uploadTickets.id, parsed.videoTicketId),
          eq(uploadTickets.userId, user.id),
          eq(uploadTickets.kind, 'video'),
          eq(uploadTickets.status, 'pending'),
        ),
      )
      .limit(1);

    if (!videoTicket || videoTicket.expiresAt.getTime() < Date.now()) {
      metric('videos.published', 1, { outcome: 'invalid_ticket' });
      return jsonError(
        'Video upload ticket is invalid, expired, or belongs to another user.',
        'INVALID_UPLOAD_TICKET',
        403,
        guard.rlHeaders,
      );
    }

    const provider = videoTicket.provider as StorageProviderName;
    const trustedVideoUrl = verifyTrustedMediaUrl({
      url: parsed.videoUrl,
      expectedStorageKey: videoTicket.storageKey,
      provider,
      appOrigin,
    });

    if (!trustedVideoUrl.ok) {
      metric('videos.published', 1, { outcome: 'untrusted_url' });
      return jsonError(
        trustedVideoUrl.error,
        'UNTRUSTED_MEDIA_URL',
        400,
        guard.rlHeaders,
      );
    }

    const storedMeta = await verifyStoredObjectMetadata({
      provider,
      url: trustedVideoUrl.normalizedUrl,
      storageKey: videoTicket.storageKey,
      expectedMimeType: videoTicket.mimeType,
      maxBytes: videoTicket.maxBytes,
    });

    if (!storedMeta.ok) {
      return jsonError(
        storedMeta.error,
        'STORED_OBJECT_VERIFICATION_FAILED',
        400,
        guard.rlHeaders,
      );
    }

    // 2. Optional thumbnail verification
    let verifiedThumbnailUrl: string | null = null;
    if (parsed.thumbnailUrl) {
      if (!parsed.thumbnailTicketId) {
        return jsonError(
          'Thumbnail URL requires a valid signed thumbnailTicketId.',
          'MISSING_THUMBNAIL_TICKET',
          400,
          guard.rlHeaders,
        );
      }

      const [thumbTicket] = await db
        .select()
        .from(uploadTickets)
        .where(
          and(
            eq(uploadTickets.id, parsed.thumbnailTicketId),
            eq(uploadTickets.userId, user.id),
            eq(uploadTickets.kind, 'thumbnail'),
            eq(uploadTickets.status, 'pending'),
          ),
        )
        .limit(1);

      if (!thumbTicket || thumbTicket.expiresAt.getTime() < Date.now()) {
        return jsonError(
          'Thumbnail upload ticket is invalid or expired.',
          'INVALID_THUMBNAIL_TICKET',
          403,
          guard.rlHeaders,
        );
      }

      const thumbProvider = thumbTicket.provider as StorageProviderName;
      const trustedThumb = verifyTrustedMediaUrl({
        url: parsed.thumbnailUrl,
        expectedStorageKey: thumbTicket.storageKey,
        provider: thumbProvider,
        appOrigin,
      });

      if (!trustedThumb.ok) {
        return jsonError(
          trustedThumb.error,
          'UNTRUSTED_THUMBNAIL_URL',
          400,
          guard.rlHeaders,
        );
      }

      const thumbStored = await verifyStoredObjectMetadata({
        provider: thumbProvider,
        url: trustedThumb.normalizedUrl,
        storageKey: thumbTicket.storageKey,
        expectedMimeType: thumbTicket.mimeType,
        maxBytes: thumbTicket.maxBytes,
      });

      if (!thumbStored.ok) {
        return jsonError(
          thumbStored.error,
          'THUMBNAIL_VERIFICATION_FAILED',
          400,
          guard.rlHeaders,
        );
      }

      verifiedThumbnailUrl = trustedThumb.normalizedUrl;
    }

    const cleanCaption = sanitizeText(parsed.caption, 500);
    const extractedTags = extractHashtags(cleanCaption);
    const extractedMentions = extractMentions(cleanCaption);
    const blockedIds = await getBlockedUserIds(user.id);

    const createdVideo = await db.transaction(async (tx) => {
      // Mark ticket(s) consumed atomically
      await tx
        .update(uploadTickets)
        .set({ status: 'consumed', consumedAt: new Date() })
        .where(eq(uploadTickets.id, videoTicket.id));

      if (parsed.thumbnailTicketId) {
        await tx
          .update(uploadTickets)
          .set({ status: 'consumed', consumedAt: new Date() })
          .where(eq(uploadTickets.id, parsed.thumbnailTicketId));
      }

      // Resolve or create sound
      let resolvedSoundId: string | null = null;
      if (parsed.soundMode === 'existing' && parsed.soundId) {
        const [existingSound] = await tx
          .select({ id: sounds.id })
          .from(sounds)
          .where(eq(sounds.id, parsed.soundId))
          .limit(1);

        if (existingSound) {
          resolvedSoundId = existingSound.id;
          await tx
            .update(sounds)
            .set({ usageCount: sql`${sounds.usageCount} + 1` })
            .where(eq(sounds.id, existingSound.id));
        }
      }

      if (!resolvedSoundId) {
        const customTitle = sanitizeText(parsed.customSoundTitle || '', 120);
        const soundTitle = customTitle || `Original sound - @${user.username}`;
        const [newSound] = await tx
          .insert(sounds)
          .values({
            title: soundTitle,
            artistName: user.displayName,
            creatorId: user.id,
            isOriginal: true,
            durationSeconds: parsed.durationSeconds,
            usageCount: 1,
          })
          .returning({ id: sounds.id });
        resolvedSoundId = newSound!.id;
      }

      const [inserted] = await tx
        .insert(videos)
        .values({
          authorId: user.id,
          soundId: resolvedSoundId,
          caption: cleanCaption,
          videoUrl: trustedVideoUrl.normalizedUrl,
          thumbnailUrl: verifiedThumbnailUrl,
          storageKey: videoTicket.storageKey,
          mimeType: videoTicket.mimeType,
          sizeBytes: storedMeta.sizeBytes,
          durationSeconds: parsed.durationSeconds,
          width: parsed.width,
          height: parsed.height,
          privacy: parsed.privacy,
          allowComments: parsed.allowComments,
        })
        .returning();

      // Upsert hashtags & link
      for (const tag of extractedTags) {
        const [h] = await tx
          .insert(hashtags)
          .values({ tag, videosCount: 1 })
          .onConflictDoUpdate({
            target: hashtags.tag,
            set: { videosCount: sql`${hashtags.videosCount} + 1` },
          })
          .returning({ id: hashtags.id });

        if (h) {
          await tx
            .insert(videoHashtags)
            .values({ videoId: inserted!.id, hashtagId: h.id })
            .onConflictDoNothing();
        }
      }

      // Create mention notifications for public/followers videos
      if (extractedMentions.length > 0 && parsed.privacy !== 'private') {
        const mentionedUsers = await tx
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.username, extractedMentions));

        const recipients = mentionedUsers
          .map((u) => u.id)
          .filter((id) => id !== user.id && !blockedIds.includes(id));

        if (recipients.length > 0) {
          await tx.insert(notifications).values(
            recipients.map((recipientId) => ({
              recipientId,
              actorId: user.id,
              type: 'mention' as const,
              videoId: inserted!.id,
              previewText: cleanCaption.slice(0, 140),
            })),
          );
        }
      }

      return inserted!;
    });

    metric('videos.published', 1, { outcome: 'success' });
    return jsonOk({ video: createdVideo }, 201, guard.rlHeaders);
  } catch (err) {
    metric('videos.published', 1, { outcome: 'error' });
    return handleRouteError(err);
  } finally {
    metric('videos.publish.duration_ms', performance.now() - startedAt);
  }
}
