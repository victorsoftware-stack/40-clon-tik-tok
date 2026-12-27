import { and, count, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { blocks, follows, uploadTickets, users, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { getCurrentUser, toSafeUser } from '@/lib/auth/session';
import { normalizeUsername, sanitizeText } from '@/lib/security/sanitize';
import {
  type StorageProviderName,
  verifyStoredObjectMetadata,
} from '@/lib/storage/adapter';
import { verifyTrustedMediaUrl } from '@/lib/storage/policy';
import { updateProfileSchema } from '@/lib/validation/schemas';

export async function GET(
  request: Request,
  context: { params: Promise<{ username: string }> },
) {
  try {
    const { username: rawUsername } = await context.params;
    const username = normalizeUsername(decodeURIComponent(rawUsername));
    if (!username) {
      return jsonError('Invalid username.', 'INVALID_USERNAME', 400);
    }

    const db = getDb();
    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.username, username))
      .limit(1);

    if (!target || target.isSuspended) {
      return jsonError('Creator not found.', 'NOT_FOUND', 404);
    }

    const viewer = await getCurrentUser(request);

    let blockedByViewer = false;
    let hasBlockedViewer = false;
    let isFollowing = false;

    if (viewer && viewer.id !== target.id) {
      const [b1, b2, f1] = await Promise.all([
        db
          .select({ blockerId: blocks.blockerId })
          .from(blocks)
          .where(and(eq(blocks.blockerId, viewer.id), eq(blocks.blockedId, target.id)))
          .limit(1),
        db
          .select({ blockerId: blocks.blockerId })
          .from(blocks)
          .where(and(eq(blocks.blockerId, target.id), eq(blocks.blockedId, viewer.id)))
          .limit(1),
        db
          .select({ followerId: follows.followerId })
          .from(follows)
          .where(and(eq(follows.followerId, viewer.id), eq(follows.followingId, target.id)))
          .limit(1),
      ]);
      blockedByViewer = b1.length > 0;
      hasBlockedViewer = b2.length > 0;
      isFollowing = f1.length > 0;
    }

    if (blockedByViewer || hasBlockedViewer) {
      return jsonOk({
        blocked: true,
        blockedByViewer,
        hasBlockedViewer,
        profile: {
          id: target.id,
          username: target.username,
          displayName: target.displayName,
          avatarUrl: null,
          bio: '',
          showLikedVideos: false,
          followersCount: 0,
          followingCount: 0,
          likesReceivedCount: 0,
          videosCount: 0,
        },
        relationship: {
          isSelf: false,
          isFollowing: false,
          blockedByViewer,
          hasBlockedViewer,
        },
      });
    }

    const [vidCount] = await db
      .select({ value: count() })
      .from(videos)
      .where(
        viewer?.id === target.id
          ? and(eq(videos.authorId, target.id), eq(videos.isHidden, false))
          : and(
              eq(videos.authorId, target.id),
              eq(videos.isHidden, false),
              eq(videos.privacy, 'public'),
            ),
      );

    return jsonOk({
      blocked: false,
      profile: {
        id: target.id,
        username: target.username,
        displayName: target.displayName,
        bio: target.bio,
        avatarUrl: target.avatarUrl,
        role: target.role,
        showLikedVideos: target.showLikedVideos,
        followersCount: target.followersCount,
        followingCount: target.followingCount,
        likesReceivedCount: target.likesReceivedCount,
        videosCount: vidCount?.value ?? 0,
        createdAt: target.createdAt.toISOString(),
      },
      relationship: {
        isSelf: viewer?.id === target.id,
        isFollowing,
        blockedByViewer: false,
        hasBlockedViewer: false,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ username: string }> },
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'users:update', limit: 20, windowSeconds: 300 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { username: rawUsername } = await context.params;
    const username = normalizeUsername(decodeURIComponent(rawUsername));
    const user = guard.user!;

    if (user.username !== username) {
      return jsonError(
        'You can only edit your own creator profile.',
        'FORBIDDEN_NOT_OWNER',
        403,
      );
    }

    const body = await request.json();
    const parsed = updateProfileSchema.parse(body);
    const db = getDb();
    const appOrigin = new URL(request.url).origin;

    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (typeof parsed.displayName === 'string') {
      const cleanName = sanitizeText(parsed.displayName, 80);
      if (cleanName.length < 2) {
        return jsonError('Display name is too short.', 'INVALID_DISPLAY_NAME', 400);
      }
      updates.displayName = cleanName;
    }

    if (typeof parsed.bio === 'string') {
      updates.bio = sanitizeText(parsed.bio, 300);
    }

    if (typeof parsed.showLikedVideos === 'boolean') {
      updates.showLikedVideos = parsed.showLikedVideos;
    }

    if (parsed.avatarUrl) {
      if (!parsed.avatarTicketId) {
        return jsonError('Avatar update requires avatarTicketId.', 'MISSING_AVATAR_TICKET', 400);
      }
      const [ticket] = await db
        .select()
        .from(uploadTickets)
        .where(
          and(
            eq(uploadTickets.id, parsed.avatarTicketId),
            eq(uploadTickets.userId, user.id),
            eq(uploadTickets.kind, 'avatar'),
            eq(uploadTickets.status, 'pending'),
          ),
        )
        .limit(1);

      if (!ticket || ticket.expiresAt.getTime() < Date.now()) {
        return jsonError('Invalid or expired avatar upload ticket.', 'INVALID_TICKET', 403);
      }

      const provider = ticket.provider as StorageProviderName;
      const trusted = verifyTrustedMediaUrl({
        url: parsed.avatarUrl,
        expectedStorageKey: ticket.storageKey,
        provider,
        appOrigin,
      });
      if (!trusted.ok) {
        return jsonError(trusted.error, 'UNTRUSTED_AVATAR_URL', 400);
      }

      const stored = await verifyStoredObjectMetadata({
        provider,
        url: trusted.normalizedUrl,
        storageKey: ticket.storageKey,
        expectedMimeType: ticket.mimeType,
        maxBytes: ticket.maxBytes,
      });
      if (!stored.ok) {
        return jsonError(stored.error, 'AVATAR_VERIFICATION_FAILED', 400);
      }

      await db
        .update(uploadTickets)
        .set({ status: 'consumed', consumedAt: new Date() })
        .where(eq(uploadTickets.id, ticket.id));

      updates.avatarUrl = trusted.normalizedUrl;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, user.id))
      .returning();

    return jsonOk({ user: toSafeUser(updated!) }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
