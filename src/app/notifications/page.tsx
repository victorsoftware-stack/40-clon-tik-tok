'use client';

import { Bell, CheckCheck } from 'lucide-react';
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';

interface NotificationItem {
  id: string;
  type: 'follow' | 'like_video' | 'comment' | 'reply' | 'mention';
  previewText: string | null;
  isRead: boolean;
  createdAt: string;
  actor: {
    id: string;
    username: string;
    displayName: string;
  };
  video: {
    id: string;
    caption: string;
  } | null;
}

export default function NotificationsPage() {
  const { t, user, openAuthModal, refreshAuth } = useApp();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(res.notifications);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadNotifications();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadNotifications]);

  const handleMarkAllRead = async () => {
    await apiFetch('/api/notifications', { method: 'PATCH' });
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    await refreshAuth();
  };

  const renderLabel = (type: NotificationItem['type']) => {
    switch (type) {
      case 'follow':
        return t.notifications.followedYou;
      case 'like_video':
        return t.notifications.likedVideo;
      case 'comment':
        return t.notifications.commentedVideo;
      case 'reply':
        return t.notifications.repliedComment;
      case 'mention':
        return t.notifications.mentionedYou;
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Bell className="h-6 w-6 text-cyan-500" />
            <h1 className="text-2xl font-black">{t.notifications.title}</h1>
          </div>

          {user && items.some((i) => !i.isRead) && (
            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold hover:border-cyan-500 dark:border-slate-800 dark:bg-slate-900"
            >
              <CheckCheck className="h-4 w-4 text-cyan-500" />
              <span>{t.notifications.markAllRead}</span>
            </button>
          )}
        </div>

        {!user ? (
          <div className="rounded-3xl border border-slate-200 bg-white/90 p-8 text-center dark:border-slate-800 dark:bg-slate-900/90">
            <p className="mb-4 text-sm">{t.comments.loginPrompt}</p>
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 px-5 py-2 text-xs font-bold text-white"
            >
              {t.nav.login}
            </button>
          </div>
        ) : loading ? (
          <div className="py-16 text-center text-sm text-slate-400">...</div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white/80 p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80">
            {t.notifications.empty}
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((n) => (
              <div
                key={n.id}
                className={`flex items-start justify-between gap-3 rounded-2xl border p-4 transition ${
                  n.isRead
                    ? 'border-slate-200 bg-white/80 dark:border-slate-800 dark:bg-slate-900/75'
                    : 'border-cyan-500/40 bg-cyan-500/10'
                }`}
              >
                <div className="space-y-1 text-xs">
                  <p>
                    <Link
                      href={`/profile/${n.actor.username}`}
                      className="font-black text-cyan-600 hover:underline dark:text-cyan-400"
                    >
                      @{n.actor.username}
                    </Link>{' '}
                    <span>{renderLabel(n.type)}</span>
                  </p>
                  {n.previewText && (
                    <p className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-600 dark:bg-slate-800/80 dark:text-slate-300">
                      &ldquo;{n.previewText}&rdquo;
                    </p>
                  )}
                </div>
                <span className="shrink-0 text-[10px] text-slate-400">
                  {new Date(n.createdAt).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
