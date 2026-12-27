'use client';

import {
  Bookmark,
  Check,
  Disc3,
  Eye,
  Flag,
  Heart,
  Lock,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Share2,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';
import { CaptionText } from '@/components/feed/CaptionText';
import { ReportModal } from '@/components/modals/ReportModal';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';
import type { FeedVideoItem } from '@/lib/services/feed';

const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;

interface VerticalVideoCardProps {
  item: FeedVideoItem;
  isActive: boolean;
  onUpdateItem: (id: string, updater: (prev: FeedVideoItem) => FeedVideoItem) => void;
  onRemoveItem: (id: string) => void;
  onOpenComments: (videoId: string) => void;
  onFollowChanged: (authorId: string, following: boolean) => void;
}

export function VerticalVideoCard({
  item,
  isActive,
  onUpdateItem,
  onRemoveItem,
  onOpenComments,
  onFollowChanged,
}: VerticalVideoCardProps) {
  const { t, user, openAuthModal, isMuted, setIsMuted } = useApp();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const viewRecordedRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [speedIndex, setSpeedIndex] = useState<number>(1); // 1x default
  const [showHeartBurst, setShowHeartBurst] = useState<boolean>(false);
  const [copiedShare, setCopiedShare] = useState<boolean>(false);
  const [reportOpen, setReportOpen] = useState<boolean>(false);

  const currentSpeed = PLAYBACK_SPEEDS[speedIndex] ?? 1;

  // Sync active playback
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    if (isActive) {
      el.muted = isMuted;
      el.playbackRate = currentSpeed;
      const playPromise = el.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => null);
      }
    } else {
      el.pause();
      el.currentTime = 0;
    }
  }, [isActive, isMuted, currentSpeed]);

  // Controlled view tracking after 1.1s of active playback
  useEffect(() => {
    if (!isActive || viewRecordedRef.current) return;
    const timer = window.setTimeout(async () => {
      viewRecordedRef.current = true;
      try {
        const res = await apiFetch<{ counted: boolean; viewsCount: number }>(
          `/api/videos/${item.id}/view`,
          {
            method: 'POST',
            body: JSON.stringify({ watchSeconds: 1.5 }),
          },
        );
        if (res.counted) {
          onUpdateItem(item.id, (prev) => ({ ...prev, viewsCount: res.viewsCount }));
        }
      } catch {
        // Non-blocking metric
      }
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [isActive, item.id, onUpdateItem]);

  const togglePlayPause = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(() => setIsPlaying(true)).catch(() => null);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const triggerLike = async (mode: 'toggle' | 'like' = 'toggle') => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    const res = await apiFetch<{ liked: boolean; likesCount: number }>(
      `/api/videos/${item.id}/like`,
      {
        method: 'POST',
        body: JSON.stringify({ action: mode }),
      },
    );
    onUpdateItem(item.id, (prev) => ({
      ...prev,
      likesCount: res.likesCount,
      viewerState: { ...prev.viewerState, liked: res.liked },
    }));
  };

  const handleVideoSurfaceClick = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      // Double tap -> Like with heart burst
      setShowHeartBurst(true);
      window.setTimeout(() => setShowHeartBurst(false), 720);
      void triggerLike('like');
    } else {
      togglePlayPause();
    }
    lastTapRef.current = now;
  };

  const handleBookmark = async () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    const res = await apiFetch<{ bookmarked: boolean; bookmarksCount: number }>(
      `/api/videos/${item.id}/bookmark`,
      { method: 'POST' },
    );
    onUpdateItem(item.id, (prev) => ({
      ...prev,
      bookmarksCount: res.bookmarksCount,
      viewerState: { ...prev.viewerState, bookmarked: res.bookmarked },
    }));
  };

  const handleFollow = async () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    const res = await apiFetch<{ following: boolean; followersCount: number }>(
      `/api/users/${encodeURIComponent(item.author.username)}/follow`,
      { method: 'POST' },
    );
    onFollowChanged(item.author.id, res.following);
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?video=${item.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted headless environments
    }

    try {
      const res = await apiFetch<{ sharesCount: number }>(`/api/videos/${item.id}/share`, {
        method: 'POST',
      });
      onUpdateItem(item.id, (prev) => ({ ...prev, sharesCount: res.sharesCount }));
    } catch {
      // Non-critical
    }
  };

  const handleDelete = async () => {
    await apiFetch(`/api/videos/${item.id}`, { method: 'DELETE' });
    onRemoveItem(item.id);
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value);
    setProgress(pct);
    const el = videoRef.current;
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      el.currentTime = (pct / 100) * el.duration;
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIndex + 1) % PLAYBACK_SPEEDS.length;
    setSpeedIndex(nextIdx);
    if (videoRef.current) {
      videoRef.current.playbackRate = PLAYBACK_SPEEDS[nextIdx]!;
    }
  };

  return (
    <article
      data-testid="video-feed-card"
      data-video-id={item.id}
      className="relative flex h-[calc(100dvh-3.75rem)] w-full snap-start snap-always items-center justify-center md:h-dvh md:py-4"
    >
      {/* 9:16 Vertical Stage Frame */}
      <div className="relative h-full w-full overflow-hidden bg-slate-950 shadow-2xl md:aspect-[9/16] md:h-[min(92dvh,860px)] md:w-auto md:rounded-3xl md:border md:border-white/12">
        <video
          ref={videoRef}
          src={item.videoUrl}
          poster={item.thumbnailUrl ?? undefined}
          loop
          playsInline
          muted={isMuted}
          preload={isActive ? 'auto' : 'metadata'}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onClick={handleVideoSurfaceClick}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (el.duration > 0) {
              setProgress((el.currentTime / el.duration) * 100);
            }
          }}
          className="h-full w-full cursor-pointer object-cover"
        />

        {/* Subtle gradient vignette for readable white controls & captions */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/65 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

        {/* Double-tap heart burst */}
        {showHeartBurst && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Heart className="animate-heart-pop h-24 w-24 fill-rose-500 text-rose-500 drop-shadow-lg" />
          </div>
        )}

        {/* Top Right Player Controls: Speed + Mute + Play indicator */}
        <div className="absolute top-14 right-3 z-20 flex items-center gap-2 md:top-4">
          {item.privacy !== 'public' && (
            <span className="flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-amber-300 backdrop-blur-md">
              {item.privacy === 'private' ? (
                <>
                  <Lock className="h-3 w-3" />
                  <span>{t.player.privacyPrivate}</span>
                </>
              ) : (
                <>
                  <Users className="h-3 w-3" />
                  <span>{t.player.privacyFollowers}</span>
                </>
              )}
            </span>
          )}

          <button
            type="button"
            onClick={cycleSpeed}
            data-testid="speed-toggle-btn"
            title={t.player.speed}
            className="rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-md hover:bg-black/75"
          >
            {currentSpeed}x
          </button>

          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? t.player.pause : t.player.play}
            className="rounded-full bg-black/55 p-2 text-white backdrop-blur-md hover:bg-black/75"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setIsMuted(!isMuted)}
            data-testid="mute-toggle-btn"
            aria-label={isMuted ? t.player.unmute : t.player.mute}
            className="rounded-full bg-black/55 p-2 text-white backdrop-blur-md hover:bg-black/75"
          >
            {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>

        {/* Right Floating Action Column (TikTok signature) */}
        <div className="absolute right-3 bottom-16 z-20 flex flex-col items-center gap-4">
          {/* Creator Avatar + Quick Follow */}
          <div className="relative mb-1">
            <Link
              href={`/profile/${item.author.username}`}
              className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-gradient-to-tr from-cyan-500 to-rose-500 text-sm font-black text-white shadow-md"
            >
              {item.author.displayName.slice(0, 1).toUpperCase()}
            </Link>
            {(!user || user.id !== item.author.id) && (
              <button
                type="button"
                onClick={() => void handleFollow()}
                data-testid="quick-follow-btn"
                aria-label={item.author.isFollowing ? t.player.followingBtn : t.player.follow}
                className={`absolute -bottom-2 left-1/2 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full text-white shadow ${
                  item.author.isFollowing ? 'bg-cyan-500' : 'bg-rose-500'
                }`}
              >
                {item.author.isFollowing ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>

          {/* Like */}
          <button
            type="button"
            onClick={() => void triggerLike('toggle')}
            data-testid="like-video-btn"
            aria-label={t.player.like}
            className="flex flex-col items-center gap-0.5 text-white"
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md transition ${
                item.viewerState.liked ? 'text-rose-500' : 'text-white hover:text-rose-400'
              }`}
            >
              <Heart className={`h-6 w-6 ${item.viewerState.liked ? 'fill-current' : ''}`} />
            </span>
            <span className="text-xs font-bold drop-shadow" data-testid="like-count">
              {item.likesCount}
            </span>
          </button>

          {/* Comments */}
          <button
            type="button"
            onClick={() => onOpenComments(item.id)}
            data-testid="open-comments-btn"
            aria-label={t.player.comments}
            className="flex flex-col items-center gap-0.5 text-white"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md hover:text-cyan-300">
              <MessageCircle className="h-6 w-6" />
            </span>
            <span className="text-xs font-bold drop-shadow" data-testid="comment-count">
              {item.commentsCount}
            </span>
          </button>

          {/* Bookmark */}
          <button
            type="button"
            onClick={() => void handleBookmark()}
            data-testid="bookmark-video-btn"
            aria-label={t.player.bookmark}
            className="flex flex-col items-center gap-0.5 text-white"
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md ${
                item.viewerState.bookmarked
                  ? 'text-amber-400'
                  : 'text-white hover:text-amber-300'
              }`}
            >
              <Bookmark
                className={`h-6 w-6 ${item.viewerState.bookmarked ? 'fill-current' : ''}`}
              />
            </span>
            <span className="text-xs font-bold drop-shadow" data-testid="bookmark-count">
              {item.bookmarksCount}
            </span>
          </button>

          {/* Share */}
          <button
            type="button"
            onClick={() => void handleShare()}
            data-testid="share-video-btn"
            aria-label={t.player.share}
            className="flex flex-col items-center gap-0.5 text-white"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md hover:text-emerald-300">
              <Share2 className="h-5 w-5" />
            </span>
            <span className="text-[11px] font-bold drop-shadow">
              {copiedShare ? t.player.copied : item.sharesCount}
            </span>
          </button>

          {/* Report or Delete */}
          {item.viewerState.canEdit ? (
            <button
              type="button"
              onClick={() => void handleDelete()}
              title={t.player.deleteVideo}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-rose-300 backdrop-blur-md hover:bg-rose-500 hover:text-white"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              title={t.player.report}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white/80 backdrop-blur-md hover:text-amber-300"
            >
              <Flag className="h-4 w-4" />
            </button>
          )}

          {/* Spinning Sound Disc */}
          {item.sound && (
            <Link
              href={`/sound/${item.sound.id}`}
              title={item.sound.title}
              className="mt-1 flex h-10 w-10 items-center justify-center rounded-full border-2 border-slate-700 bg-slate-900 text-cyan-300 shadow-inner"
            >
              <Disc3 className={`h-6 w-6 ${isPlaying ? 'animate-spin-slow' : ''}`} />
            </Link>
          )}
        </div>

        {/* Bottom Metadata Overlay (Creator, Caption, Sound, Views) */}
        <div className="absolute right-18 bottom-7 left-4 z-20 space-y-2 text-white">
          <div className="flex items-center gap-2">
            <Link
              href={`/profile/${item.author.username}`}
              className="text-sm font-black tracking-tight hover:underline sm:text-base"
            >
              @{item.author.username}
            </Link>
            <span className="flex items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-[11px] text-white/80">
              <Eye className="h-3 w-3" />
              <span>
                {item.viewsCount} {t.player.views}
              </span>
            </span>
          </div>

          <CaptionText text={item.caption} />

          {item.sound && (
            <Link
              href={`/sound/${item.sound.id}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-xs font-medium text-cyan-200 backdrop-blur-sm hover:bg-black/65"
            >
              <Disc3 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {item.sound.title} · {item.sound.artistName}
              </span>
            </Link>
          )}
        </div>

        {/* Draggable Scrubbing Progress Bar */}
        <div className="absolute inset-x-0 bottom-1.5 z-20 px-3">
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            aria-label="Video progress"
            value={Number.isFinite(progress) ? progress : 0}
            onChange={handleScrub}
            className="h-1 w-full cursor-pointer accent-cyan-400"
          />
        </div>
      </div>

      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        targetType="video"
        targetVideoId={item.id}
        targetUserId={item.author.id}
      />
    </article>
  );
}
