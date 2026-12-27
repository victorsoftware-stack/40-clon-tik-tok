'use client';

import {
  Camera,
  CheckCircle2,
  Disc3,
  Film,
  ImagePlus,
  Lock,
  UploadCloud,
  Users,
  Globe2,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch, uploadFileDirectPresigned } from '@/lib/client/api';
import { extractHashtags } from '@/lib/security/sanitize';
import {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_DURATION_SECONDS,
} from '@/lib/storage/policy';

interface SoundOption {
  id: string;
  title: string;
  artistName: string;
  usageCount: number;
}

function UploadStudioContent() {
  const { t, user, openAuthModal } = useApp();
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedSoundId = searchParams.get('soundId');

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(3);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number }>({
    width: 1080,
    height: 1920,
  });

  const [thumbnailBlob, setThumbnailBlob] = useState<Blob | null>(null);
  const [thumbnailFilename, setThumbnailFilename] = useState<string>('poster.png');
  const [thumbnailPreviewUrl, setThumbnailPreviewUrl] = useState<string | null>(null);

  const [caption, setCaption] = useState<string>('');
  const [privacy, setPrivacy] = useState<'public' | 'followers' | 'private'>('public');
  const [allowComments, setAllowComments] = useState<boolean>(true);
  const [soundMode, setSoundMode] = useState<'original' | 'existing'>(
    preselectedSoundId ? 'existing' : 'original',
  );
  const [selectedSoundId, setSelectedSoundId] = useState<string>(preselectedSoundId ?? '');
  const [customSoundTitle, setCustomSoundTitle] = useState<string>('');
  const [soundsList, setSoundsList] = useState<SoundOption[]>([]);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    void apiFetch<{ sounds: SoundOption[] }>('/api/sounds')
      .then((res) => {
        setSoundsList(res.sounds);
        if (!selectedSoundId && res.sounds[0]) {
          setSelectedSoundId(res.sounds[0].id);
        }
      })
      .catch(() => null);
  }, [selectedSoundId]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      if (thumbnailPreviewUrl) URL.revokeObjectURL(thumbnailPreviewUrl);
    };
  }, [videoPreviewUrl, thumbnailPreviewUrl]);

  const capturePosterFromVideoElement = (el: HTMLVideoElement) => {
    try {
      const w = el.videoWidth || 540;
      const h = el.videoHeight || 960;
      setVideoDims({ width: w, height: h });
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(w, 720);
      canvas.height = Math.round((canvas.width / w) * h);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) {
            setThumbnailBlob(blob);
            setThumbnailFilename('captured-poster.png');
            setThumbnailPreviewUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return URL.createObjectURL(blob);
            });
          }
        },
        'image/png',
        0.9,
      );
    } catch {
      // Ignore canvas taint/headless fallback
    }
  };

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const cleanMime = file.type.split(';')[0]?.trim().toLowerCase();
    const ext = file.name.toLowerCase();
    if (
      cleanMime !== 'video/mp4' &&
      cleanMime !== 'video/webm' &&
      !ext.endsWith('.mp4') &&
      !ext.endsWith('.webm')
    ) {
      setError(t.upload.invalidFormat);
      return;
    }

    if (file.size > MAX_VIDEO_BYTES) {
      setError(t.upload.sizeExceeded);
      return;
    }

    setVideoFile(file);
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    const url = URL.createObjectURL(file);
    setVideoPreviewUrl(url);
  };

  const handleCustomThumbnailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())) {
      setError('Only JPEG, PNG, or WebP thumbnails are permitted.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Thumbnail exceeds 5 MB limit.');
      return;
    }

    setThumbnailBlob(file);
    setThumbnailFilename(file.name);
    if (thumbnailPreviewUrl) URL.revokeObjectURL(thumbnailPreviewUrl);
    setThumbnailPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!videoFile) {
      setError(t.upload.selectVideo);
      return;
    }
    if (videoDuration > MAX_VIDEO_DURATION_SECONDS) {
      setError(t.upload.durationExceeded);
      return;
    }

    setSubmitting(true);
    setProgress(5);
    setStatusMessage(t.upload.uploadingMedia);

    try {
      const safeDuration = Math.min(
        MAX_VIDEO_DURATION_SECONDS,
        Math.max(0.5, Number(videoDuration) || 3),
      );

      // 1. Direct presigned upload of video
      const uploadedVideo = await uploadFileDirectPresigned({
        kind: 'video',
        file: videoFile,
        filename: videoFile.name,
        durationSeconds: safeDuration,
        onProgress: (pct) => setProgress(Math.round(pct * 0.75)),
      });

      // 2. Optional direct presigned upload of thumbnail
      let uploadedThumb: { ticketId: string; url: string } | null = null;
      if (thumbnailBlob && thumbnailBlob.size > 0) {
        uploadedThumb = await uploadFileDirectPresigned({
          kind: 'thumbnail',
          file: thumbnailBlob,
          filename: thumbnailFilename,
          onProgress: (pct) => setProgress(Math.round(75 + pct * 0.15)),
        });
      }

      // 3. Server-side metadata confirmation & video publish
      setStatusMessage(t.upload.confirmingVideo);
      setProgress(95);

      await apiFetch('/api/videos', {
        method: 'POST',
        body: JSON.stringify({
          videoTicketId: uploadedVideo.ticketId,
          videoUrl: uploadedVideo.url,
          thumbnailTicketId: uploadedThumb?.ticketId ?? null,
          thumbnailUrl: uploadedThumb?.url ?? null,
          caption,
          privacy,
          allowComments,
          durationSeconds: safeDuration,
          width: videoDims.width,
          height: videoDims.height,
          soundMode,
          soundId: soundMode === 'existing' ? selectedSoundId || null : null,
          customSoundTitle: soundMode === 'original' ? customSoundTitle : null,
        }),
      });

      setProgress(100);
      setStatusMessage(t.upload.successMsg);
      window.setTimeout(() => {
        router.push(`/profile/${user.username}`);
      }, 700);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
      setStatusMessage(null);
    } finally {
      setSubmitting(false);
    }
  };

  const detectedTags = extractHashtags(caption);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-black tracking-tight">{t.upload.title}</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t.upload.subtitle}</p>
      </div>

      {!user ? (
        <div className="rounded-3xl border border-slate-200 bg-white/90 p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900/90">
          <Film className="mx-auto mb-3 h-10 w-10 text-cyan-500" />
          <p className="mb-4 text-sm font-medium">{t.upload.loginRequired}</p>
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 px-6 py-2.5 text-sm font-bold text-white shadow"
          >
            {t.nav.login}
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="grid gap-6 md:grid-cols-[300px_1fr]"
          data-testid="upload-form"
        >
          {/* Left 9:16 Preview Stage */}
          <div className="space-y-3">
            <div className="relative flex aspect-[9/16] w-full flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed border-slate-300 bg-slate-950 text-white shadow-xl dark:border-slate-700">
              {videoPreviewUrl ? (
                <video
                  ref={videoPreviewRef}
                  src={videoPreviewUrl}
                  controls
                  playsInline
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    if (Number.isFinite(el.duration) && el.duration > 0) {
                      setVideoDuration(Number(el.duration.toFixed(2)));
                      if (el.duration > MAX_VIDEO_DURATION_SECONDS) {
                        setError(t.upload.durationExceeded);
                      }
                    }
                  }}
                  onLoadedData={(e) => capturePosterFromVideoElement(e.currentTarget)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <label className="flex h-full w-full cursor-pointer flex-col items-center justify-center p-6 text-center">
                  <UploadCloud className="mb-3 h-10 w-10 text-cyan-400" />
                  <span className="text-sm font-bold">{t.upload.dropzoneTitle}</span>
                  <span className="mt-1.5 text-xs text-slate-400">{t.upload.dropzoneHint}</span>
                  <span className="mt-4 rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 px-4 py-2 text-xs font-bold text-white">
                    {t.upload.selectVideo}
                  </span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,.mp4,.webm"
                    data-testid="upload-video-input"
                    onChange={handleVideoFileChange}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {videoPreviewUrl && (
              <div className="flex flex-wrap gap-2">
                <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-900">
                  <Film className="h-3.5 w-3.5 text-cyan-500" />
                  <span>{t.upload.selectVideo}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,.mp4,.webm"
                    onChange={handleVideoFileChange}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (videoPreviewRef.current) {
                      capturePosterFromVideoElement(videoPreviewRef.current);
                    }
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-900"
                >
                  <Camera className="h-3.5 w-3.5 text-rose-500" />
                  <span>{t.upload.captureFrame}</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Form Controls */}
          <div className="space-y-5 rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/85">
            {error && (
              <div
                role="alert"
                data-testid="upload-error-alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-600 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            {/* Caption & Hashtags */}
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.upload.captionLabel}
              </label>
              <textarea
                rows={3}
                maxLength={500}
                data-testid="upload-caption-input"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={t.upload.captionPlaceholder}
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800/80"
              />
              {detectedTags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {detectedTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-xs font-bold text-cyan-600 dark:text-cyan-300"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Thumbnail Preview + Custom Upload */}
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.upload.thumbnailLabel}
              </label>
              <div className="flex items-center gap-4">
                {thumbnailPreviewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbnailPreviewUrl}
                    alt="Thumbnail preview"
                    className="h-20 w-12 rounded-xl border border-slate-300 object-cover dark:border-slate-700"
                  />
                ) : (
                  <div className="flex h-20 w-12 items-center justify-center rounded-xl border border-dashed border-slate-300 text-[10px] text-slate-400 dark:border-slate-700">
                    9:16
                  </div>
                )}

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-800">
                  <ImagePlus className="h-4 w-4 text-cyan-500" />
                  <span>{t.upload.customThumbnail}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    data-testid="upload-thumbnail-input"
                    onChange={handleCustomThumbnailChange}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Privacy & Comments */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t.upload.privacyLabel}
                </label>
                <div className="space-y-1.5">
                  {(
                    [
                      { value: 'public', label: t.upload.privacyPublic, icon: Globe2 },
                      { value: 'followers', label: t.upload.privacyFollowers, icon: Users },
                      { value: 'private', label: t.upload.privacyPrivate, icon: Lock },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`privacy-${opt.value}`}
                        onClick={() => setPrivacy(opt.value)}
                        className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                          privacy === opt.value
                            ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t.upload.soundModeLabel}
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSoundMode('original')}
                      className={`flex-1 rounded-xl border px-2.5 py-2 text-xs font-semibold ${
                        soundMode === 'original'
                          ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {t.upload.soundOriginal}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSoundMode('existing')}
                      className={`flex-1 rounded-xl border px-2.5 py-2 text-xs font-semibold ${
                        soundMode === 'existing'
                          ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {t.upload.soundExisting}
                    </button>
                  </div>

                  {soundMode === 'original' ? (
                    <input
                      type="text"
                      maxLength={120}
                      value={customSoundTitle}
                      onChange={(e) => setCustomSoundTitle(e.target.value)}
                      placeholder={t.upload.soundCustomPlaceholder}
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800"
                    />
                  ) : (
                    <div className="mt-2 flex items-center gap-2">
                      <Disc3 className="h-4 w-4 shrink-0 text-cyan-500" />
                      <select
                        value={selectedSoundId}
                        onChange={(e) => setSelectedSoundId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        {soundsList.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title} — {s.artistName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 p-3 text-xs font-semibold dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={allowComments}
                    onChange={(e) => setAllowComments(e.target.checked)}
                    className="h-4 w-4 accent-cyan-500"
                  />
                  <span>{t.upload.allowCommentsLabel}</span>
                </label>
              </div>
            </div>

            {statusMessage && (
              <div className="space-y-1.5 rounded-xl bg-cyan-500/10 p-3 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{statusMessage}</span>
                  </span>
                  <span>{progress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-500 to-rose-500 transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !videoFile}
              data-testid="publish-video-btn"
              className="w-full rounded-2xl bg-gradient-to-r from-cyan-500 to-rose-500 py-3 text-sm font-black text-white shadow-lg transition hover:opacity-95 disabled:opacity-40"
            >
              {submitting ? '...' : t.upload.publishBtn}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function UploadPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-8 text-center text-sm">...</div>}>
        <UploadStudioContent />
      </Suspense>
    </AppShell>
  );
}
