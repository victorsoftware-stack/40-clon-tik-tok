'use client';

import { ChevronDown, ChevronUp, Globe, Hash, Moon, Sun, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CommentsDrawer } from '@/components/feed/CommentsDrawer';
import { VerticalVideoCard } from '@/components/feed/VerticalVideoCard';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';
import type { FeedPageResult, FeedVideoItem } from '@/lib/services/feed';

export function FeedClient() {
  const { t, locale, setLocale, resolvedDark, setTheme, isMuted, setIsMuted, user } = useApp();
  const searchParams = useSearchParams();
  const router = useRouter();

  const tabParam = searchParams.get('tab') === 'following' ? 'following' : 'foryou';
  const hashtagParam = searchParams.get('hashtag');

  const [items, setItems] = useState<FeedVideoItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [commentsVideoId, setCommentsVideoId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);

  const fetchFeed = useCallback(
    async (cursor?: string | null) => {
      const qs = new URLSearchParams({
        tab: tabParam,
        limit: '6',
      });
      if (hashtagParam) qs.set('hashtag', hashtagParam);
      if (cursor) qs.set('cursor', cursor);

      return apiFetch<FeedPageResult>(`/api/videos/feed?${qs.toString()}`);
    },
    [tabParam, hashtagParam],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setLoading(true);
        setActiveIndex(0);
        return fetchFeed(null);
      })
      .then((res) => {
        if (!active || !res) return;
        setItems(res.items);
        setNextCursor(res.nextCursor);
      })
      .catch(() => {
        if (!active) return;
        setItems([]);
        setNextCursor(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchFeed, user?.id]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetchFeed(nextCursor);
      setItems((prev) => {
        const existingIds = new Set(prev.map((i) => i.id));
        const uniqueNew = res.items.filter((i) => !existingIds.has(i.id));
        return [...prev, ...uniqueNew];
      });
      setNextCursor(res.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, fetchFeed]);

  // Trigger cursor pagination when reaching the penultimate item
  useEffect(() => {
    if (nextCursor && activeIndex >= Math.max(0, items.length - 2)) {
      const id = window.setTimeout(() => {
        void loadMore();
      }, 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [activeIndex, items.length, nextCursor, loadMore]);

  const scrollToIndex = useCallback(
    (idx: number) => {
      const container = containerRef.current;
      if (!container || idx < 0 || idx >= items.length) return;
      const cards = container.querySelectorAll<HTMLElement>('[data-testid="video-feed-card"]');
      cards[idx]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveIndex(idx);
    },
    [items.length],
  );

  // Desktop keyboard shortcuts (↑/↓ navigate, M mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(Math.min(items.length - 1, activeIndex + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(Math.max(0, activeIndex - 1));
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setIsMuted(!isMuted);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, items.length, scrollToIndex, isMuted, setIsMuted]);

  const handleScroll = () => {
    const container = containerRef.current;
    if (!container || container.clientHeight === 0) return;
    const idx = Math.round(container.scrollTop / container.clientHeight);
    if (idx !== activeIndex && idx >= 0 && idx < items.length) {
      setActiveIndex(idx);
    }
  };

  const handleUpdateItem = useCallback(
    (id: string, updater: (prev: FeedVideoItem) => FeedVideoItem) => {
      setItems((prev) => prev.map((it) => (it.id === id ? updater(it) : it)));
    },
    [],
  );

  const handleRemoveItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  }, []);

  const handleFollowChanged = useCallback((authorId: string, following: boolean) => {
    setItems((prev) =>
      prev.map((it) =>
        it.author.id === authorId
          ? { ...it, author: { ...it.author, isFollowing: following } }
          : it,
      ),
    );
  }, []);

  const handleCommentsDelta = useCallback((videoId: string, delta: number) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === videoId
          ? { ...it, commentsCount: Math.max(0, it.commentsCount + delta) }
          : it,
      ),
    );
  }, []);

  return (
    <div className="relative flex h-[calc(100dvh-3.75rem)] w-full flex-col items-center md:h-dvh">
      {/* Floating Feed Tabs ("Para ti" | "Siguiendo") + Mobile Theme/Locale */}
      <div className="pointer-events-none absolute top-3 right-0 left-0 z-30 flex items-center justify-between px-3 md:justify-center">
        <div className="w-16 md:hidden" />

        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/15 bg-black/55 p-1 backdrop-blur-md">
          <button
            type="button"
            data-testid="feed-tab-foryou"
            onClick={() => router.push('/?tab=foryou')}
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
              tabParam === 'foryou' && !hashtagParam
                ? 'bg-gradient-to-r from-cyan-500 to-rose-500 text-white shadow'
                : 'text-white/80 hover:text-white'
            }`}
          >
            {t.nav.forYou}
          </button>
          <button
            type="button"
            data-testid="feed-tab-following"
            onClick={() => router.push('/?tab=following')}
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
              tabParam === 'following'
                ? 'bg-gradient-to-r from-cyan-500 to-rose-500 text-white shadow'
                : 'text-white/80 hover:text-white'
            }`}
          >
            {t.nav.following}
          </button>
        </div>

        {/* Mobile Floating Theme & Language Switches */}
        <div className="pointer-events-auto flex items-center gap-1 md:hidden">
          <button
            type="button"
            onClick={() => setTheme(resolvedDark ? 'light' : 'dark')}
            aria-label="Toggle theme"
            className="rounded-full bg-black/55 p-1.5 text-white backdrop-blur-md"
          >
            <Sun className="hidden h-3.5 w-3.5 dark:block" />
            <Moon className="block h-3.5 w-3.5 dark:hidden" />
          </button>
          <button
            type="button"
            onClick={() => setLocale(locale === 'es' ? 'en' : 'es')}
            aria-label="Switch language"
            className="flex items-center gap-0.5 rounded-full bg-black/55 px-2 py-1 text-[11px] font-bold uppercase text-white backdrop-blur-md"
          >
            <Globe className="h-3 w-3" />
            <span>{locale}</span>
          </button>
        </div>
      </div>

      {/* Active #Hashtag Filter Pill */}
      {hashtagParam && (
        <div className="absolute top-14 z-30 flex items-center gap-2 rounded-full border border-cyan-400/40 bg-black/70 px-3.5 py-1 text-xs font-bold text-cyan-300 backdrop-blur-md">
          <Hash className="h-3.5 w-3.5" />
          <span>{hashtagParam}</span>
          <Link href="/" aria-label={t.explore.clearFilter} className="hover:text-white">
            <X className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Vertical Scroll-Snap Feed Container */}
      {loading ? (
        <div className="flex h-full items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-3 border-cyan-500 border-t-transparent" />
        </div>
      ) : items.length === 0 ? (
        <div className="flex h-full max-w-sm flex-col items-center justify-center px-6 text-center">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {tabParam === 'following' ? t.player.emptyFollowing : t.player.emptyFeed}
          </p>
          {tabParam === 'following' && (
            <button
              type="button"
              onClick={() => router.push('/?tab=foryou')}
              className="mt-4 rounded-full bg-gradient-to-r from-cyan-500 to-rose-500 px-5 py-2 text-xs font-bold text-white shadow"
            >
              {t.nav.forYou}
            </button>
          )}
        </div>
      ) : (
        <div
          ref={containerRef}
          onScroll={handleScroll}
          data-testid="vertical-feed-scroller"
          className="no-scrollbar h-full w-full snap-y snap-mandatory overflow-y-scroll scroll-smooth"
        >
          {items.map((item, idx) => (
            <VerticalVideoCard
              key={item.id}
              item={item}
              isActive={idx === activeIndex}
              onUpdateItem={handleUpdateItem}
              onRemoveItem={handleRemoveItem}
              onOpenComments={(vid) => setCommentsVideoId(vid)}
              onFollowChanged={handleFollowChanged}
            />
          ))}
        </div>
      )}

      {/* Desktop Right-side ↑/↓ Video Navigation Controls */}
      {items.length > 1 && (
        <div className="fixed top-1/2 right-6 z-20 hidden -translate-y-1/2 flex-col items-center gap-2 lg:flex">
          <button
            type="button"
            disabled={activeIndex === 0}
            onClick={() => scrollToIndex(activeIndex - 1)}
            data-testid="feed-prev-btn"
            aria-label="Previous video"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300/60 bg-white/80 text-slate-800 shadow backdrop-blur hover:border-cyan-500 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
          >
            <ChevronUp className="h-5 w-5" />
          </button>
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {activeIndex + 1}/{items.length}
          </span>
          <button
            type="button"
            disabled={activeIndex >= items.length - 1 && !nextCursor}
            onClick={() => scrollToIndex(activeIndex + 1)}
            data-testid="feed-next-btn"
            aria-label="Next video"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-300/60 bg-white/80 text-slate-800 shadow backdrop-blur hover:border-cyan-500 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-900/80 dark:text-white"
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Non-disruptive Comments Drawer */}
      <CommentsDrawer
        videoId={commentsVideoId}
        onClose={() => setCommentsVideoId(null)}
        onCommentsCountDelta={handleCommentsDelta}
      />
    </div>
  );
}
