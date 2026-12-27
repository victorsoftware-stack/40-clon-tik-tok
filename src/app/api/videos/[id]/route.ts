import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { hashtags, sounds, users, videoHashtags, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { getCurrentUser } from '@/lib/auth/session';
import { sanitizeText } from '@/lib/security/sanitize';
import { canViewerAccessVideo, isFollowingUser } from '@/lib/services/access';
import { updateVideoSchema } from '@/lib/validation/schemas';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const rows = await db
      .select({
        video: videos,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
        sound: {
          id: sounds.id,
          title: sounds.title,
          artistName: sounds.artistName,
          isOriginal: sounds.isOriginal,
        },
      })
      .from(videos)
      .innerJoin(users, eq(videos.authorId, users.id))
      .leftJoin(sounds, eq(videos.soundId, sounds.id))
      .where(eq(videos.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    const viewer = await getCurrentUser(request);
    const allowed = await canViewerAccessVideo(row.video, viewer);
    if (!allowed) {
      return jsonError(
        'You do not have permission to access this video.',
        'FORBIDDEN_VIDEO_ACCESS',
        403,
      );
    }

    const following = viewer ? await isFollowingUser(viewer.id, row.author.id) : false;

    return jsonOk({
      video: {
        ...row.video,
        createdAt: row.video.createdAt.toISOString(),
        updatedAt: row.video.updatedAt.toISOString(),
        author: {
          ...row.author,
          isFollowing: following,
        },
        sound: row.sound?.id ? row.sound : null,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'videos:update', limit: 30, windowSeconds: 300 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const [existing] = await db.select().from(videos).where(eq(videos.id, id)).limit(1);
    if (!existing) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    // Strict Anti-IDOR ownership check: only the author can edit video settings
    if (existing.authorId !== guard.user!.id) {
      return jsonError(
        'Only the video owner may modify video settings.',
        'FORBIDDEN_NOT_OWNER',
        403,
      );
    }

    const body = await request.json();
    const parsed = updateVideoSchema.parse(body);

    const updates: Partial<typeof videos.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (typeof parsed.caption === 'string') {
      updates.caption = sanitizeText(parsed.caption, 500);
    }
    if (parsed.privacy) {
      updates.privacy = parsed.privacy;
    }
    if (typeof parsed.allowComments === 'boolean') {
      updates.allowComments = parsed.allowComments;
    }

    const [updated] = await db
      .update(videos)
      .set(updates)
      .where(eq(videos.id, id))
      .returning();

    return jsonOk({ video: updated }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'videos:delete', limit: 20, windowSeconds: 300 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const [existing] = await db.select().from(videos).where(eq(videos.id, id)).limit(1);
    if (!existing) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    const user = guard.user!;
    const isStaff = user.role === 'ADMIN' || user.role === 'MODERATOR';
    if (existing.authorId !== user.id && !isStaff) {
      return jsonError(
        'You are not authorized to delete this video.',
        'FORBIDDEN_NOT_OWNER',
        403,
      );
    }

    await db.transaction(async (tx) => {
      const linkedTags = await tx
        .select({ hashtagId: videoHashtags.hashtagId })
        .from(videoHashtags)
        .where(eq(videoHashtags.videoId, id));

      for (const link of linkedTags) {
        await tx
          .update(hashtags)
          .set({ videosCount: sql`GREATEST(0, ${hashtags.videosCount} - 1)` })
          .where(eq(hashtags.id, link.hashtagId));
      }

      if (existing.soundId) {
        await tx
          .update(sounds)
          .set({ usageCount: sql`GREATEST(0, ${sounds.usageCount} - 1)` })
          .where(eq(sounds.id, existing.soundId));
      }

      await tx.delete(videos).where(eq(videos.id, id));
    });

    return jsonOk({ deleted: true, id }, 200, guard.rlHeaders);
  } catch (err) {
    return handleRouteError(err);
  }
}
