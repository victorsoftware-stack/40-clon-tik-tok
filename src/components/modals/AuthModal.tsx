'use client';

import { Sparkles, X } from 'lucide-react';
import React, { useState } from 'react';
import { useApp } from '@/components/providers/AppProvider';
import { apiFetch } from '@/lib/client/api';

const DEMO_ACCOUNTS = [
  { label: '@valeria.beats (Creator)', identifier: 'valeria@pulsereel.demo' },
  { label: '@mateo.visuals (Creator)', identifier: 'mateo@pulsereel.demo' },
  { label: '@mod_sofia (Moderator)', identifier: 'sofia@pulsereel.demo' },
  { label: '@admin_pulse (Admin)', identifier: 'admin@pulsereel.demo' },
];

export function AuthModal() {
  const { authModalOpen, authModalMode } = useApp();
  if (!authModalOpen) return null;
  return <AuthModalDialog key={authModalMode} initialMode={authModalMode} />;
}

function AuthModalDialog({ initialMode }: { initialMode: 'login' | 'register' }) {
  const { closeAuthModal, refreshAuth, t } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
      } else {
        await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            email,
            username: username.replace(/^@+/, ''),
            displayName,
            password,
          }),
        });
      }
      await refreshAuth();
      closeAuthModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (demoEmail: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: demoEmail, password: 'PulseDemo2026!' }),
      });
      await refreshAuth();
      closeAuthModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      data-testid="auth-modal"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-slate-300/20 bg-white p-6 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-50">
        <button
          type="button"
          onClick={closeAuthModal}
          aria-label="Close"
          className="absolute top-4 right-4 rounded-full p-1.5 text-slate-400 hover:bg-slate-200/50 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-cyan-400 to-rose-500 text-white shadow-md">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold">
              {mode === 'login' ? t.auth.loginTitle : t.auth.registerTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.brand.tagline}</p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-600 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'login' ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.auth.emailLabel} / @handle
              </label>
              <input
                type="text"
                required
                data-testid="auth-identifier-input"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="valeria@pulsereel.demo"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800/90"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t.auth.emailLabel}
                </label>
                <input
                  type="email"
                  required
                  data-testid="auth-email-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="creador@ejemplo.com"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800/90"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {t.auth.usernameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="auth-username-input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="mi_handle"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800/90"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {t.auth.displayNameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="auth-displayname-input"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Mi Nombre"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800/90"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t.auth.passwordLabel}
            </label>
            <input
              type="password"
              required
              minLength={8}
              data-testid="auth-password-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800/90"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            data-testid="auth-submit-btn"
            className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 py-2.5 text-sm font-bold text-white shadow-lg transition hover:opacity-95 disabled:opacity-50"
          >
            {submitting
              ? '...'
              : mode === 'login'
                ? t.auth.submitLogin
                : t.auth.submitRegister}
          </button>
        </form>

        <div className="mt-4 text-center">
          <button
            type="button"
            data-testid="auth-switch-mode-btn"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
            className="text-xs font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
          >
            {mode === 'login' ? t.auth.switchToRegister : t.auth.switchToLogin}
          </button>
        </div>

        {mode === 'login' && (
          <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.auth.demoAccountsTitle}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.identifier}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleQuickDemo(acc.identifier)}
                  className="truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:border-cyan-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
