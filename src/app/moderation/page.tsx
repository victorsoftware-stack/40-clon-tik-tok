'use client';

import { Ban, CheckCircle, ShieldAlert, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';

interface ModerationReportItem {
  id: string;
  targetType: 'video' | 'comment' | 'user';
  reason: string;
  details: string;
  status: 'pending' | 'resolved' | 'dismissed';
  createdAt: string;
  reporter: {
    id: string;
    username: string;
    displayName: string;
  };
  video: {
    id: string;
    caption: string;
    isHidden: boolean;
  } | null;
  comment: {
    id: string;
    content: string;
    isHidden: boolean;
  } | null;
}

export default function ModerationPage() {
  const { t, user } = useApp();
  const [statusFilter, setStatusFilter] = useState<'pending' | 'resolved' | 'dismissed'>('pending');
  const [reports, setReports] = useState<ModerationReportItem[]>([]);
  const [loading, setLoading] = useState(true);

  const isStaff = user?.role === 'MODERATOR' || user?.role === 'ADMIN';

  const loadReports = useCallback(async () => {
    if (!isStaff) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ reports: ModerationReportItem[] }>(
        `/api/moderation/reports?status=${statusFilter}`,
      );
      setReports(res.reports);
    } finally {
      setLoading(false);
    }
  }, [isStaff, statusFilter]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadReports();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadReports]);

  const executeAction = async (
    reportId: string,
    action: 'dismiss' | 'remove_target' | 'suspend_user',
  ) => {
    await apiFetch(`/api/moderation/reports/${reportId}`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    });
    await loadReports();
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        <div>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-6 w-6 text-rose-500" />
            <h1 className="text-2xl font-black">{t.moderation.title}</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t.moderation.subtitle}
          </p>
        </div>

        {!isStaff ? (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-8 text-center text-sm font-semibold text-rose-500">
            403 · RBAC Forbidden (MODERATOR / ADMIN role required)
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              {(
                [
                  { id: 'pending', label: t.moderation.statusPending },
                  { id: 'resolved', label: t.moderation.statusResolved },
                  { id: 'dismissed', label: t.moderation.statusDismissed },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-xl px-4 py-2 text-xs font-bold ${
                    statusFilter === tab.id
                      ? 'bg-gradient-to-r from-cyan-500 to-rose-500 text-white'
                      : 'border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="py-12 text-center text-sm text-slate-400">...</div>
            ) : reports.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white/80 p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80">
                {t.moderation.emptyReports}
              </div>
            ) : (
              <div className="space-y-3">
                {reports.map((r) => (
                  <div
                    key={r.id}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-white/90 p-5 dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="rounded-full bg-rose-500/15 px-3 py-0.5 font-bold uppercase text-rose-500">
                        {r.targetType} · {r.reason}
                      </span>
                      <span className="text-slate-400">
                        {t.moderation.reporterLabel}: @{r.reporter.username}
                      </span>
                    </div>

                    {r.details && <p className="text-xs text-slate-600 dark:text-slate-300">{r.details}</p>}

                    {r.video && (
                      <div className="rounded-xl bg-slate-100 p-3 text-xs dark:bg-slate-800/80">
                        <strong>Video:</strong> {r.video.caption}
                      </div>
                    )}
                    {r.comment && (
                      <div className="rounded-xl bg-slate-100 p-3 text-xs dark:bg-slate-800/80">
                        <strong>Comment:</strong> {r.comment.content}
                      </div>
                    )}

                    {r.status === 'pending' && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void executeAction(r.id, 'dismiss')}
                          className="flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold hover:border-cyan-500 dark:border-slate-700"
                        >
                          <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
                          <span>{t.moderation.dismissBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void executeAction(r.id, 'remove_target')}
                          className="flex items-center gap-1 rounded-xl bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-600 hover:bg-amber-500/25 dark:text-amber-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t.moderation.removeTargetBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void executeAction(r.id, 'suspend_user')}
                          className="flex items-center gap-1 rounded-xl bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-500/25 dark:text-rose-300"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>{t.moderation.suspendUserBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
