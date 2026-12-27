import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { commentLikes, comments, notifications, users, videos } from '@/db/schema';
import { guardMutation, handleRouteError, jsonError, jsonOk } from '@/lib/api/http';
import { getCurrentUser } from '@/lib/auth/session';
import { extractMentions, sanitizeText } from '@/lib/security/sanitize';
import {
  areUsersBlocked,
  canViewerAccessVideo,
  getBlockedUserIds,
} from '@/lib/services/access';
import { createCommentSchema } from '@/lib/validation/schemas';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: videoId } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(videoId)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    const db = getDb();
    const [video] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!video) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    const viewer = await getCurrentUser(request);
    const canAccess = await canViewerAccessVideo(video, viewer);
    if (!canAccess) {
      return jsonError('Forbidden access to video.', 'FORBIDDEN_VIDEO_ACCESS', 403);
    }

    const blockedIds = await getBlockedUserIds(viewer?.id);
    const baseFilters = [eq(comments.videoId, videoId), eq(comments.isHidden, false)];
    if (blockedIds.length > 0) {
      baseFilters.push(notInArray(comments.authorId, blockedIds));
    }

    const rootRows = await db
      .select({
        comment: comments,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(comments)
      .innerJoin(users, eq(comments.authorId, users.id))
      .where(and(...baseFilters, isNull(comments.parentId)))
      .orderBy(desc(comments.createdAt))
      .limit(60);

    const rootIds = rootRows.map((r) => r.comment.id);
    let replyRows: typeof rootRows = [];
    if (rootIds.length > 0) {
      replyRows = await db
        .select({
          comment: comments,
          author: {
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
          },
        })
        .from(comments)
        .innerJoin(users, eq(comments.authorId, users.id))
        .where(and(...baseFilters, inArray(comments.parentId, rootIds)))
        .orderBy(asc(comments.createdAt));
    }

    const allIds = [...rootIds, ...replyRows.map((r) => r.comment.id)];
    const likedSet = new Set<string>();
    if (viewer && allIds.length > 0) {
      const likes = await db
        .select({ commentId: commentLikes.commentId })
        .from(commentLikes)
        .where(and(eq(commentLikes.userId, viewer.id), inArray(commentLikes.commentId, allIds)));
      for (const l of likes) likedSet.add(l.commentId);
    }

    const repliesByParent = new Map<string, unknown[]>();
    for (const r of replyRows) {
      const pid = r.comment.parentId!;
      const list = repliesByParent.get(pid) ?? [];
      list.push({
        id: r.comment.id,
        videoId: r.comment.videoId,
        parentId: r.comment.parentId,
        content: r.comment.content,
        likesCount: r.comment.likesCount,
        createdAt: r.comment.createdAt.toISOString(),
        author: r.author,
        viewerLiked: likedSet.has(r.comment.id),
        canDelete:
          Boolean(viewer && (viewer.id === r.comment.authorId || viewer.id === video.authorId)) ||
          viewer?.role === 'ADMIN' ||
          viewer?.role === 'MODERATOR',
      });
      repliesByParent.set(pid, list);
    }

    const items = rootRows.map((r) => ({
      id: r.comment.id,
      videoId: r.comment.videoId,
      parentId: null,
      content: r.comment.content,
      likesCount: r.comment.likesCount,
      repliesCount: r.comment.repliesCount,
      createdAt: r.comment.createdAt.toISOString(),
      author: r.author,
      viewerLiked: likedSet.has(r.comment.id),
      canDelete:
        Boolean(viewer && (viewer.id === r.comment.authorId || viewer.id === video.authorId)) ||
        viewer?.role === 'ADMIN' ||
        viewer?.role === 'MODERATOR',
      replies: repliesByParent.get(r.comment.id) ?? [],
    }));

    return jsonOk({
      allowComments: video.allowComments,
      comments: items,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardMutation(request, {
    requireAuth: true,
    rateLimit: { bucket: 'comments:create', limit: 25, windowSeconds: 60 },
  });
  if (!guard.ok) return guard.response;

  try {
    const { id: videoId } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(videoId)) {
      return jsonError('Invalid video ID format.', 'INVALID_ID', 400);
    }

    const body = await request.json();
    const parsed = createCommentSchema.parse(body);
    const cleanContent = sanitizeText(parsed.content, 500);
    if (!cleanContent) {
      return jsonError('Comment content cannot be empty after sanitization.', 'EMPTY_COMMENT', 400);
    }

    const db = getDb();
    const [video] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!video) {
      return jsonError('Video not found.', 'NOT_FOUND', 404);
    }

    const user = guard.user!;
    const canAccess = await canViewerAccessVideo(video, user);
    if (!canAccess) {
      return jsonError('Forbidden access to video.', 'FORBIDDEN_VIDEO_ACCESS', 403);
    }

    if (!video.allowComments) {
      return jsonError(
        'Comments are disabled on this video by its creator.',
        'COMMENTS_DISABLED',
        403,
      );
    }

    let resolvedParentId: string | null = null;
    let parentAuthorId: string | null = null;
    if (parsed.parentId) {
      const [parent] = await db
        .select()
        .from(comments)
        .where(and(eq(comments.id, parsed.parentId), eq(comments.videoId, videoId)))
        .limit(1);

      if (!parent || parent.isHidden) {
        return jsonError('Parent comment not found on this video.', 'PARENT_NOT_FOUND', 404);
      }

      if (await areUsersBlocked(user.id, parent.authorId)) {
        return jsonError(
          'Cannot reply due to an active user block.',
          'BLOCKED_RELATIONSHIP',
          403,
        );
      }

      // Flatten deeper than 1 level so UI stays clean TikTok-style 1-level replies
      resolvedParentId = parent.parentId ?? parent.id;
      parentAuthorId = parent.authorId;
    }

    const blockedIds = await getBlockedUserIds(user.id);
    const mentions = extractMentions(cleanContent);

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(comments)
        .values({
          videoId,
          authorId: user.id,
          parentId: resolvedParentId,
          content: cleanContent,
        })
        .returning();

      await tx
        .update(videos)
        .set({ commentsCount: sql`${videos.commentsCount} + 1` })
        .where(eq(videos.id, videoId));

      if (resolvedParentId) {
        await tx
          .update(comments)
          .set({ repliesCount: sql`${comments.repliesCount} + 1` })
          .where(eq(comments.id, resolvedParentId));
      }

      const notifiedRecipients = new Set<string>();

      if (resolvedParentId && parentAuthorId && parentAuthorId !== user.id) {
        notifiedRecipients.add(parentAuthorId);
        await tx.insert(notifications).values({
          recipientId: parentAuthorId,
          actorId: user.id,
          type: 'reply',
          videoId,
          commentId: inserted!.id,
          previewText: cleanContent.slice(0, 140),
        });
      } else if (video.authorId !== user.id) {
        notifiedRecipients.add(video.authorId);
        await tx.insert(notifications).values({
          recipientId: video.authorId,
          actorId: user.id,
          type: 'comment',
          videoId,
          commentId: inserted!.id,
          previewText: cleanContent.slice(0, 140),
        });
      }

      if (mentions.length > 0) {
        const mentionedUsers = await tx
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.username, mentions));

        const mentionRecipients = mentionedUsers
          .map((u) => u.id)
          .filter(
            (id) => id !== user.id && !notifiedRecipients.has(id) && !blockedIds.includes(id),
          );

        if (mentionRecipients.length > 0) {
          await tx.insert(notifications).values(
            mentionRecipients.map((recipientId) => ({
              recipientId,
              actorId: user.id,
              type: 'mention' as const,
              videoId,
              commentId: inserted!.id,
              previewText: cleanContent.slice(0, 140),
            })),
          );
        }
      }

      return inserted!;
    });

    return jsonOk(
      {
        comment: {
          id: created.id,
          videoId: created.videoId,
          parentId: created.parentId,
          content: created.content,
          likesCount: 0,
          repliesCount: 0,
          createdAt: created.createdAt.toISOString(),
          author: {
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
          },
          viewerLiked: false,
          canDelete: true,
          replies: [],
        },
      },
      201,
      guard.rlHeaders,
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
