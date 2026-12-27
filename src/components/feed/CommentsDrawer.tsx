'use client';

import { CornerDownRight, Flag, Heart, Send, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { ReportModal } from '@/components/modals/ReportModal';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';

interface CommentReplyItem {
  id: string;
  videoId: string;
  parentId: string | null;
  content: string;
  likesCount: number;
  createdAt: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  viewerLiked: boolean;
  canDelete: boolean;
}

interface RootCommentItem extends CommentReplyItem {
  repliesCount: number;
  replies: CommentReplyItem[];
}

interface CommentsDrawerProps {
  videoId: string | null;
  onClose: () => void;
  onCommentsCountDelta: (videoId: string, delta: number) => void;
}

export function CommentsDrawer({
  videoId,
  onClose,
  onCommentsCountDelta,
}: CommentsDrawerProps) {
  if (!videoId) return null;
  return (
    <CommentsDrawerPanel
      key={videoId}
      videoId={videoId}
      onClose={onClose}
      onCommentsCountDelta={onCommentsCountDelta}
    />
  );
}

function CommentsDrawerPanel({
  videoId,
  onClose,
  onCommentsCountDelta,
}: {
  videoId: string;
  onClose: () => void;
  onCommentsCountDelta: (videoId: string, delta: number) => void;
}) {
  const { t, user, openAuthModal } = useApp();
  const [comments, setComments] = useState<RootCommentItem[]>([]);
  const [allowComments, setAllowComments] = useState(true);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: string; username: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reportCommentId, setReportCommentId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void apiFetch<{
      allowComments: boolean;
      comments: RootCommentItem[];
    }>(`/api/videos/${videoId}/comments`)
      .then((data) => {
        if (!active) return;
        setAllowComments(data.allowComments);
        setComments(data.comments);
      })
      .catch(() => {
        if (!active) return;
        setComments([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [videoId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!content.trim() || submitting) return;

    setSubmitting(true);
    try {
      const res = await apiFetch<{ comment: RootCommentItem }>(
        `/api/videos/${videoId}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: content.trim(),
            parentId: replyTo?.id ?? null,
          }),
        },
      );

      if (replyTo) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === replyTo.id
              ? {
                  ...c,
                  repliesCount: c.repliesCount + 1,
                  replies: [...c.replies, res.comment],
                }
              : c,
          ),
        );
      } else {
        setComments((prev) => [res.comment, ...prev]);
      }

      onCommentsCountDelta(videoId, 1);
      setContent('');
      setReplyTo(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLike = async (commentId: string) => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    const res = await apiFetch<{ liked: boolean; likesCount: number }>(
      `/api/comments/${commentId}/like`,
      { method: 'POST' },
    );
    setComments((prev) =>
      prev.map((root) => {
        if (root.id === commentId) {
          return { ...root, viewerLiked: res.liked, likesCount: res.likesCount };
        }
        return {
          ...root,
          replies: root.replies.map((rep) =>
            rep.id === commentId
              ? { ...rep, viewerLiked: res.liked, likesCount: res.likesCount }
              : rep,
          ),
        };
      }),
    );
  };

  const handleDelete = async (commentId: string, parentId: string | null) => {
    await apiFetch(`/api/comments/${commentId}`, { method: 'DELETE' });
    if (parentId) {
      setComments((prev) =>
        prev.map((root) =>
          root.id === parentId
            ? {
                ...root,
                repliesCount: Math.max(0, root.repliesCount - 1),
                replies: root.replies.filter((r) => r.id !== commentId),
              }
            : root,
        ),
      );
      onCommentsCountDelta(videoId, -1);
    } else {
      const removedRoot = comments.find((c) => c.id === commentId);
      const removedCount = 1 + (removedRoot?.replies.length ?? 0);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      onCommentsCountDelta(videoId, -removedCount);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] md:bg-transparent md:backdrop-blur-none"
        onClick={onClose}
      />
      <aside
        data-testid="comments-drawer"
        aria-label={t.comments.title}
        className="fixed right-0 bottom-0 left-0 z-50 flex h-[72dvh] flex-col rounded-t-3xl border-t border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-950 dark:text-slate-50 md:top-0 md:left-auto md:h-dvh md:w-96 md:rounded-none md:border-t-0 md:border-l"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h3 className="text-sm font-bold">{t.comments.title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comments"
            data-testid="close-comments-btn"
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!allowComments ? (
            <p className="rounded-xl bg-slate-100 p-4 text-center text-xs text-slate-500 dark:bg-slate-900 dark:text-slate-400">
              {t.comments.disabled}
            </p>
          ) : loading ? (
            <p className="text-center text-xs text-slate-400">...</p>
          ) : comments.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {t.comments.empty}
            </p>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="space-y-2.5" data-testid="comment-item">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/profile/${c.author.username}`}
                      onClick={onClose}
                      className="text-xs font-bold text-cyan-600 hover:underline dark:text-cyan-400"
                    >
                      @{c.author.username}
                    </Link>
                    <p className="mt-0.5 break-words text-xs leading-relaxed">{c.content}</p>
                    <div className="mt-1.5 flex items-center gap-3 text-[11px] text-slate-500">
                      <button
                        type="button"
                        data-testid="reply-comment-btn"
                        onClick={() => setReplyTo({ id: c.id, username: c.author.username })}
                        className="font-semibold hover:text-cyan-500"
                      >
                        {t.comments.reply}
                      </button>
                      {c.canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(c.id, null)}
                          className="flex items-center gap-0.5 text-rose-500 hover:underline"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{t.comments.delete}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setReportCommentId(c.id)}
                        className="flex items-center gap-0.5 hover:text-amber-500"
                      >
                        <Flag className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleLike(c.id)}
                    className={`flex flex-col items-center text-[11px] ${
                      c.viewerLiked ? 'text-rose-500' : 'text-slate-400 hover:text-rose-500'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${c.viewerLiked ? 'fill-current' : ''}`} />
                    <span>{c.likesCount}</span>
                  </button>
                </div>

                {/* 1-Level Nested Replies */}
                {c.replies.length > 0 && (
                  <div className="ml-4 space-y-2 border-l-2 border-slate-200 pl-3 dark:border-slate-800">
                    {c.replies.map((rep) => (
                      <div
                        key={rep.id}
                        data-testid="comment-reply-item"
                        className="flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <CornerDownRight className="h-3 w-3 text-slate-400" />
                            <Link
                              href={`/profile/${rep.author.username}`}
                              onClick={onClose}
                              className="text-[11px] font-bold text-cyan-600 hover:underline dark:text-cyan-400"
                            >
                              @{rep.author.username}
                            </Link>
                          </div>
                          <p className="mt-0.5 break-words text-xs">{rep.content}</p>
                          {rep.canDelete && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(rep.id, c.id)}
                              className="mt-1 text-[10px] text-rose-500 hover:underline"
                            >
                              {t.comments.delete}
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleToggleLike(rep.id)}
                          className={`flex flex-col items-center text-[10px] ${
                            rep.viewerLiked ? 'text-rose-500' : 'text-slate-400'
                          }`}
                        >
                          <Heart
                            className={`h-3.5 w-3.5 ${rep.viewerLiked ? 'fill-current' : ''}`}
                          />
                          <span>{rep.likesCount}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer Input */}
        {allowComments && (
          <div className="border-t border-slate-200 p-4 dark:border-slate-800">
            {replyTo && (
              <div className="mb-2 flex items-center justify-between rounded-lg bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-700 dark:text-cyan-300">
                <span>
                  {t.comments.replyPlaceholder} <strong>@{replyTo.username}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="font-bold hover:underline"
                >
                  {t.comments.cancelReply}
                </button>
              </div>
            )}

            {user ? (
              <form onSubmit={handleSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={500}
                  data-testid="comment-input"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={t.comments.placeholder}
                  className="flex-1 rounded-full border border-slate-300 bg-slate-50 px-4 py-2 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={!content.trim() || submitting}
                  data-testid="comment-submit-btn"
                  aria-label={t.comments.send}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-r from-cyan-500 to-rose-500 text-white disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="w-full rounded-full border border-cyan-500/40 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-600 dark:text-cyan-300"
              >
                {t.comments.loginPrompt}
              </button>
            )}
          </div>
        )}
      </aside>

      <ReportModal
        open={Boolean(reportCommentId)}
        onClose={() => setReportCommentId(null)}
        targetType="comment"
        targetCommentId={reportCommentId ?? undefined}
      />
    </>
  );
}
