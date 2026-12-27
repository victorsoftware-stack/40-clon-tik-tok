'use client';

import { Flag, X } from 'lucide-react';
import React, { useState } from 'react';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';

interface ReportModalProps {
  open: boolean;
  onClose: () => void;
  targetType: 'video' | 'comment' | 'user';
  targetVideoId?: string;
  targetCommentId?: string;
  targetUserId?: string;
}

export function ReportModal({
  open,
  onClose,
  targetType,
  targetVideoId,
  targetCommentId,
  targetUserId,
}: ReportModalProps) {
  const { t, user, openAuthModal } = useApp();
  const [reason, setReason] = useState<'spam' | 'harassment' | 'unsafe' | 'copyright'>('spam');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onClose();
      openAuthModal('login');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType,
          targetVideoId,
          targetCommentId,
          targetUserId,
          reason,
          details,
        }),
      });
      setDone(true);
      setTimeout(() => {
        setDone(false);
        setDetails('');
        onClose();
      }, 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-slate-300/20 bg-white p-6 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-50">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 rounded-full p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 flex items-center gap-2">
          <Flag className="h-5 w-5 text-rose-500" />
          <h3 className="text-base font-bold">{t.moderation.reportModalTitle}</h3>
        </div>

        {done ? (
          <p className="rounded-xl bg-emerald-500/15 p-3 text-sm font-medium text-emerald-600 dark:text-emerald-300">
            {t.moderation.reportSubmitted}
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <p className="rounded-lg bg-rose-500/10 p-2 text-xs text-rose-500">{error}</p>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t.moderation.reasonLabel}
              </label>
              <select
                value={reason}
                onChange={(e) =>
                  setReason(e.target.value as 'spam' | 'harassment' | 'unsafe' | 'copyright')
                }
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="spam">{t.moderation.reportReasonSpam}</option>
                <option value="harassment">{t.moderation.reportReasonHarassment}</option>
                <option value="unsafe">{t.moderation.reportReasonUnsafe}</option>
                <option value="copyright">{t.moderation.reportReasonCopyright}</option>
              </select>
            </div>
            <div>
              <textarea
                rows={3}
                maxLength={500}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={t.moderation.reportDetailsPlaceholder}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-rose-500 py-2.5 text-sm font-bold text-white hover:bg-rose-600 disabled:opacity-50"
            >
              {submitting ? '...' : t.moderation.submitReport}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
