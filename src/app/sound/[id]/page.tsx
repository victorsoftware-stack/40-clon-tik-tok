'use client';

import { Disc3, Eye, PlusSquare } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';
import type { FeedVideoItem } from '@/lib/services/feed';

interface SoundDetailResponse {
  sound: {
    id: string;
    title: string;
    artistName: string;
    isOriginal: boolean;
    usageCount: number;
    creator: {
      id: string;
      username: string;
      displayName: string;
    } | null;
  };
  videos: FeedVideoItem[];
}

export default function SoundDetailPage() {
  const params = useParams<{ id: string }>();
  const { t } = useApp();
  const [data, setData] = useState<SoundDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!params.id) return;
    let active = true;
    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setLoading(true);
        return apiFetch<SoundDetailResponse>(`/api/sounds/${params.id}`);
      })
      .then((res) => {
        if (active && res) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params.id]);

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">...</div>
        ) : !data ? (
          <div className="rounded-2xl border border-slate-200 bg-white/80 p-8 text-center text-sm dark:border-slate-800 dark:bg-slate-900/80">
            404 · Sound not found
          </div>
        ) : (
          <>
            <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-slate-200 bg-white/90 p-6 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/90">
              <div className="flex items-center gap-4">
                <div className="flex h-18 w-18 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-500 to-rose-500 text-white shadow-lg">
                  <Disc3 className="animate-spin-slow h-9 w-9" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-500">
                    {t.sound.title}
                  </span>
                  <h1 className="text-xl font-black">{data.sound.title}</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {data.sound.artistName} · {data.sound.usageCount} {t.sound.videosCount}
                  </p>
                  {data.sound.creator && (
                    <Link
                      href={`/profile/${data.sound.creator.username}`}
                      className="mt-1 inline-block text-xs font-bold text-cyan-600 hover:underline dark:text-cyan-400"
                    >
                      {t.sound.byCreator} @{data.sound.creator.username}
                    </Link>
                  )}
                </div>
              </div>

              <Link
                href={`/upload?soundId=${data.sound.id}`}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 px-5 py-2.5 text-xs font-bold text-white shadow"
              >
                <PlusSquare className="h-4 w-4" />
                <span>{t.sound.useThisSound}</span>
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {data.videos.map((v) => (
                <Link
                  key={v.id}
                  href={`/profile/${v.author.username}`}
                  className="group relative aspect-[9/16] overflow-hidden rounded-2xl bg-slate-950 shadow"
                >
                  {v.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={v.thumbnailUrl}
                      alt={v.caption}
                      className="h-full w-full object-cover transition group-hover:scale-105"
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
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 text-white">
                    <p className="text-xs font-bold">@{v.author.username}</p>
                    <p className="line-clamp-1 text-[11px] text-white/80">{v.caption}</p>
                    <span className="mt-1 flex items-center gap-1 text-[11px]">
                      <Eye className="h-3 w-3" /> {v.viewsCount}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
