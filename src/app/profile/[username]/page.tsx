'use client';

import {
  Ban,
  Bookmark,
  Edit3,
  Eye,
  Film,
  Heart,
  Lock,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { CommentsDrawer } from '@/components/feed/CommentsDrawer';
import { VerticalVideoCard } from '@/components/feed/VerticalVideoCard';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';
import type { FeedPageResult, FeedVideoItem } from '@/lib/services/feed';

interface ProfileResponse {
  blocked: boolean;
  blockedByViewer?: boolean;
  hasBlockedViewer?: boolean;
  profile: {
    id: string;
    username: string;
    displayName: string;
    bio: string;
    avatarUrl: string | null;
    role?: 'USER' | 'MODERATOR' | 'ADMIN';
    showLikedVideos: boolean;
    followersCount: number;
    followingCount: number;
    likesReceivedCount: number;
    videosCount: number;
  };
  relationship: {
    isSelf: boolean;
    isFollowing: boolean;
    blockedByViewer: boolean;
    hasBlockedViewer: boolean;
  };
}

export default function CreatorProfilePage() {
  const params = useParams<{ username: string }>();
  const rawUsername = decodeURIComponent(params.username || '');
  const { t, user, openAuthModal, refreshAuth } = useApp();

  const [profileData, setProfileData] = useState<ProfileResponse | null>(null);
  const [collection, setCollection] = useState<'videos' | 'bookmarks' | 'liked'>('videos');
  const [gridItems, setGridItems] = useState<FeedVideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedVideo, setSelectedVideo] = useState<FeedVideoItem | null>(null);
  const [commentsVideoId, setCommentsVideoId] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editShowLiked, setEditShowLiked] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<ProfileResponse>(
        `/api/users/${encodeURIComponent(rawUsername)}`,
      );
      setProfileData(data);
      setEditDisplayName(data.profile.displayName);
      setEditBio(data.profile.bio);
      setEditShowLiked(data.profile.showLikedVideos);

      if (!data.blocked) {
        const feed = await apiFetch<FeedPageResult>(
          `/api/videos/feed?username=${encodeURIComponent(data.profile.username)}&collection=${collection}&limit=24`,
        );
        setGridItems(feed.items);
      } else {
        setGridItems([]);
      }
    } catch {
      setProfileData(null);
    } finally {
      setLoading(false);
    }
  }, [rawUsername, collection]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadProfile();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadProfile, user?.id]);

  const handleFollowToggle = async () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!profileData) return;
    const res = await apiFetch<{ following: boolean; followersCount: number }>(
      `/api/users/${encodeURIComponent(profileData.profile.username)}/follow`,
      { method: 'POST' },
    );
    setProfileData((prev) =>
      prev
        ? {
            ...prev,
            profile: { ...prev.profile, followersCount: res.followersCount },
            relationship: { ...prev.relationship, isFollowing: res.following },
          }
        : prev,
    );
  };

  const handleBlockToggle = async () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!profileData) return;
    const isBlocked = profileData.relationship.blockedByViewer;
    await apiFetch(
      `/api/users/${encodeURIComponent(profileData.profile.username)}/block`,
      { method: isBlocked ? 'DELETE' : 'POST' },
    );
    await loadProfile();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileData) return;
    await apiFetch(`/api/users/${encodeURIComponent(profileData.profile.username)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        displayName: editDisplayName,
        bio: editBio,
        showLikedVideos: editShowLiked,
      }),
    });
    setEditOpen(false);
    await refreshAuth();
    await loadProfile();
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl px-4 py-8">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">...</div>
        ) : !profileData ? (
          <div className="rounded-2xl border border-slate-200 bg-white/80 p-8 text-center text-sm dark:border-slate-800 dark:bg-slate-900/80">
            404 · Creator not found
          </div>
        ) : (
          <div className="space-y-8">
            {/* Creator Header */}
            <div className="flex flex-col items-start justify-between gap-5 rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/90">
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-cyan-500 to-rose-500 text-2xl font-black text-white shadow-lg">
                  {profileData.profile.displayName.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl font-black">{profileData.profile.displayName}</h1>
                    {(profileData.profile.role === 'ADMIN' ||
                      profileData.profile.role === 'MODERATOR') && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold text-cyan-600 dark:text-cyan-300">
                        <ShieldCheck className="h-3 w-3" />
                        <span>{profileData.profile.role}</span>
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                    @{profileData.profile.username}
                  </p>
                  {!profileData.blocked && profileData.profile.bio && (
                    <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {profileData.profile.bio}
                    </p>
                  )}

                  {!profileData.blocked && (
                    <div className="mt-3 flex items-center gap-5 text-xs">
                      <span>
                        <strong className="font-black">
                          {profileData.profile.followingCount}
                        </strong>{' '}
                        <span className="text-slate-500">{t.profile.following}</span>
                      </span>
                      <span>
                        <strong
                          className="font-black"
                          data-testid="profile-followers-count"
                        >
                          {profileData.profile.followersCount}
                        </strong>{' '}
                        <span className="text-slate-500">{t.profile.followers}</span>
                      </span>
                      <span>
                        <strong className="font-black">
                          {profileData.profile.likesReceivedCount}
                        </strong>{' '}
                        <span className="text-slate-500">{t.profile.likes}</span>
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                {profileData.relationship.isSelf ? (
                  <button
                    type="button"
                    onClick={() => setEditOpen(true)}
                    data-testid="edit-profile-btn"
                    className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{t.profile.editProfile}</span>
                  </button>
                ) : (
                  <>
                    {!profileData.blocked && (
                      <button
                        type="button"
                        onClick={() => void handleFollowToggle()}
                        data-testid="profile-follow-btn"
                        className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow transition ${
                          profileData.relationship.isFollowing
                            ? 'border border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                            : 'bg-gradient-to-r from-cyan-500 to-rose-500 text-white'
                        }`}
                      >
                        {profileData.relationship.isFollowing ? (
                          <>
                            <UserCheck className="h-4 w-4" />
                            <span>{t.player.followingBtn}</span>
                          </>
                        ) : (
                          <>
                            <UserPlus className="h-4 w-4" />
                            <span>{t.player.follow}</span>
                          </>
                        )}
                      </button>
                    )}

                    {(!profileData.blocked || profileData.relationship.blockedByViewer) && (
                      <button
                        type="button"
                        onClick={() => void handleBlockToggle()}
                        data-testid="profile-block-btn"
                        className="flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>
                          {profileData.relationship.blockedByViewer
                            ? t.profile.unblockUser
                            : t.profile.blockUser}
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {profileData.blocked ? (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-8 text-center text-sm font-medium text-amber-700 dark:text-amber-300">
                {t.profile.blockedNotice}
              </div>
            ) : (
              <>
                {/* Collection Tabs */}
                <div className="flex border-b border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setCollection('videos')}
                    className={`flex items-center gap-1.5 border-b-2 px-5 py-3 text-xs font-bold transition ${
                      collection === 'videos'
                        ? 'border-cyan-500 text-cyan-600 dark:text-cyan-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Film className="h-4 w-4" />
                    <span>{t.profile.videosTab}</span>
                  </button>

                  {profileData.relationship.isSelf && (
                    <button
                      type="button"
                      onClick={() => setCollection('bookmarks')}
                      data-testid="profile-tab-bookmarks"
                      className={`flex items-center gap-1.5 border-b-2 px-5 py-3 text-xs font-bold transition ${
                        collection === 'bookmarks'
                          ? 'border-cyan-500 text-cyan-600 dark:text-cyan-400'
                          : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <Bookmark className="h-4 w-4" />
                      <span>{t.profile.bookmarksTab}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setCollection('liked')}
                    data-testid="profile-tab-liked"
                    className={`flex items-center gap-1.5 border-b-2 px-5 py-3 text-xs font-bold transition ${
                      collection === 'liked'
                        ? 'border-cyan-500 text-cyan-600 dark:text-cyan-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Heart className="h-4 w-4" />
                    <span>{t.profile.likedTab}</span>
                    {!profileData.profile.showLikedVideos && (
                      <Lock className="h-3 w-3 text-slate-400" />
                    )}
                  </button>
                </div>

                {/* Video Grid */}
                {collection === 'liked' &&
                !profileData.relationship.isSelf &&
                !profileData.profile.showLikedVideos ? (
                  <div className="rounded-2xl border border-slate-200 bg-white/80 p-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/80">
                    <Lock className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                    <p>{t.profile.likedPrivateMsg}</p>
                  </div>
                ) : gridItems.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white/80 p-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/80">
                    {t.profile.noVideosYet}
                  </div>
                ) : (
                  <div
                    data-testid="profile-video-grid"
                    className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4"
                  >
                    {gridItems.map((vid) => (
                      <button
                        key={vid.id}
                        type="button"
                        onClick={() => setSelectedVideo(vid)}
                        className="group relative aspect-[9/16] overflow-hidden rounded-2xl bg-slate-950 text-left shadow"
                      >
                        {vid.thumbnailUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={vid.thumbnailUrl}
                            alt={vid.caption}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <video
                            src={vid.videoUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        )}
                        {vid.privacy !== 'public' && (
                          <span className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                            {vid.privacy}
                          </span>
                        )}
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 text-white">
                          <p className="line-clamp-1 text-[11px] font-medium">{vid.caption}</p>
                          <div className="mt-1 flex items-center gap-1 text-[11px] font-bold">
                            <Eye className="h-3 w-3" />
                            <span>{vid.viewsCount}</span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveProfile}
            className="relative w-full max-w-md space-y-4 rounded-2xl bg-white p-6 dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="text-base font-bold">{t.profile.editProfile}</h3>

            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t.profile.displayNameLabel}
              </label>
              <input
                type="text"
                required
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">{t.profile.bioLabel}</label>
              <textarea
                rows={3}
                maxLength={300}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={editShowLiked}
                onChange={(e) => setEditShowLiked(e.target.checked)}
                className="h-4 w-4 accent-cyan-500"
              />
              <span>{t.profile.showLikesPublicLabel}</span>
            </label>

            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 py-2.5 text-sm font-bold text-white"
            >
              {t.profile.saveProfile}
            </button>
          </form>
        </div>
      )}

      {/* Lightbox Full 9:16 Video Player when clicking a grid video */}
      {selectedVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-2 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setSelectedVideo(null)}
            aria-label="Close video"
            className="fixed top-4 right-4 z-50 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <X className="h-6 w-6" />
          </button>
          <div className="w-full max-w-md">
            <VerticalVideoCard
              item={selectedVideo}
              isActive={true}
              onUpdateItem={(id, updater) => {
                setSelectedVideo((prev) => (prev && prev.id === id ? updater(prev) : prev));
                setGridItems((prev) => prev.map((it) => (it.id === id ? updater(it) : it)));
              }}
              onRemoveItem={(id) => {
                setSelectedVideo(null);
                setGridItems((prev) => prev.filter((it) => it.id !== id));
              }}
              onOpenComments={(vid) => setCommentsVideoId(vid)}
              onFollowChanged={() => void loadProfile()}
            />
          </div>
        </div>
      )}

      <CommentsDrawer
        videoId={commentsVideoId}
        onClose={() => setCommentsVideoId(null)}
        onCommentsCountDelta={(vid, delta) => {
          setGridItems((prev) =>
            prev.map((it) =>
              it.id === vid
                ? { ...it, commentsCount: Math.max(0, it.commentsCount + delta) }
                : it,
            ),
          );
          setSelectedVideo((prev) =>
            prev && prev.id === vid
              ? { ...prev, commentsCount: Math.max(0, prev.commentsCount + delta) }
              : prev,
          );
        }}
      />
    </AppShell>
  );
}
