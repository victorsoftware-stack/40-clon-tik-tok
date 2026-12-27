'use client';

import { Disc3, Eye, Hash, Heart, Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';

interface ExplorePayload {
  query: string;
  hashtags: Array<{ id: string; tag: string; videosCount: number }>;
  sounds: Array<{ id: string; title: string; artistName: string; usageCount: number }>;
  users: Array<{
    id: string;
    username: string;
    displayName: string;
    bio: string;
    followersCount: number;
    likesReceivedCount: number;
  }>;
  videos: Array<{
    id: string;
    caption: string;
    videoUrl: string;
    thumbnailUrl: string | null;
    viewsCount: number;
    likesCount: number;
    authorUsername: string;
  }>;
}

function ExploreContent() {
  const { t } = useApp();
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialQuery = searchParams.get('q') ?? '';

  const [queryInput, setQueryInput] = useState(initialQuery);
  const [data, setData] = useState<ExplorePayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadExplore = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<ExplorePayload>(
        `/api/explore${q ? `?q=${encodeURIComponent(q)}` : ''}`,
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() => {
        if (!active) return;
        setQueryInput(initialQuery);
        return loadExplore(initialQuery);
      });
    return () => {
      active = false;
    };
  }, [initialQuery, loadExplore]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryInput.trim();
    router.push(q ? `/explore?q=${encodeURIComponent(q)}` : '/explore');
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight">{t.explore.title}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t.explore.subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="relative max-w-xl">
          <Search className="pointer-events-none absolute top-3.5 left-4 h-4 w-4 text-slate-400" />
          <input
            type="search"
            data-testid="explore-search-input"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder={t.nav.searchPlaceholder}
            className="w-full rounded-2xl border border-slate-300 bg-white py-3 pr-24 pl-11 text-sm shadow-sm outline-none focus:border-cyan-500 dark:border-slate-800 dark:bg-slate-900"
          />
          <button
            type="submit"
            data-testid="explore-search-btn"
            className="absolute top-1.5 right-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 px-4 py-2 text-xs font-bold text-white"
          >
            {t.nav.explore}
          </button>
        </form>
      </div>

      {loading || !data ? (
        <div className="py-16 text-center text-sm text-slate-400">...</div>
      ) : (
        <div className="space-y-8">
          {/* Trending / Matched Hashtags */}
          {data.hashtags.length > 0 && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Hash className="h-4 w-4 text-cyan-500" />
                <span>{t.explore.trendingHashtags}</span>
              </h2>
              <div className="flex flex-wrap gap-2.5">
                {data.hashtags.map((h) => (
                  <Link
                    key={h.id}
                    href={`/?hashtag=${encodeURIComponent(h.tag)}`}
                    data-testid={`hashtag-chip-${h.tag}`}
                    className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/90 px-4 py-2 text-xs font-bold shadow-xs transition hover:border-cyan-500 dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <span className="text-cyan-600 dark:text-cyan-400">#{h.tag}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      {h.videosCount}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Featured / Matched Sounds */}
          {data.sounds.length > 0 && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Disc3 className="h-4 w-4 text-rose-500" />
                <span>{t.explore.featuredSounds}</span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.sounds.map((s) => (
                  <Link
                    key={s.id}
                    href={`/sound/${s.id}`}
                    className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white/90 p-3.5 transition hover:border-rose-500 dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-cyan-500 to-rose-500 text-white">
                      <Disc3 className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold">{s.title}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {s.artistName} · {s.usageCount} clips
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Creators */}
          {data.users.length > 0 && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Users className="h-4 w-4 text-cyan-500" />
                <span>{t.explore.topCreators}</span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.users.map((u) => (
                  <Link
                    key={u.id}
                    href={`/profile/${u.username}`}
                    data-testid={`creator-card-${u.username}`}
                    className="rounded-2xl border border-slate-200 bg-white/90 p-4 transition hover:border-cyan-500 dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-cyan-500 to-rose-500 text-sm font-black text-white">
                        {u.displayName.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{u.displayName}</p>
                        <p className="truncate text-xs text-cyan-600 dark:text-cyan-400">
                          @{u.username}
                        </p>
                      </div>
                    </div>
                    {u.bio && (
                      <p className="mt-2 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                        {u.bio}
                      </p>
                    )}
                    <p className="mt-2.5 text-[11px] font-semibold text-slate-400">
                      {u.followersCount} {t.profile.followers.toLowerCase()}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Matched Videos */}
          {data.videos.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.explore.videosTab}
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {data.videos.map((v) => (
                  <Link
                    key={v.id}
                    href={`/profile/${v.authorUsername}`}
                    className="group relative aspect-[9/16] overflow-hidden rounded-2xl bg-slate-950 shadow"
                  >
                    {v.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={v.thumbnailUrl}
                        alt={v.caption}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <video
                        src={v.videoUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-cover"
                      />
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3 text-white">
                      <p className="line-clamp-2 text-xs font-medium">{v.caption}</p>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-white/80">
                        <span>@{v.authorUsername}</span>
                        <span className="flex items-center gap-2">
                          <span className="flex items-center gap-0.5">
                            <Eye className="h-3 w-3" /> {v.viewsCount}
                          </span>
                          <span className="flex items-center gap-0.5">
                            <Heart className="h-3 w-3" /> {v.likesCount}
                          </span>
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {data.query &&
            data.hashtags.length === 0 &&
            data.sounds.length === 0 &&
            data.users.length === 0 &&
            data.videos.length === 0 && (
              <p className="rounded-2xl border border-slate-200 bg-white/80 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80">
                {t.explore.noResults}
              </p>
            )}
        </div>
      )}
    </div>
  );
}

export default function ExplorePage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-8 text-center text-sm">...</div>}>
        <ExploreContent />
      </Suspense>
    </AppShell>
  );
}
