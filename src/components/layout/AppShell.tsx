'use client';

import {
  Bell,
  Compass,
  Flame,
  Globe,
  LogIn,
  LogOut,
  Moon,
  PlusSquare,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
  User as UserIcon,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { AuthModal } from '@/components/modals/AuthModal';
import { useApp } from '@/components/providers/AppProvider';

export function AppShell({
  children,
  immersiveFeed = false,
}: {
  children: React.ReactNode;
  immersiveFeed?: boolean;
}) {
  const {
    t,
    locale,
    setLocale,
    resolvedDark,
    setTheme,
    user,
    unreadNotifications,
    openAuthModal,
    logout,
  } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [searchInput, setSearchInput] = useState('');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    router.push(q ? `/explore?q=${encodeURIComponent(q)}` : '/explore');
  };

  const toggleTheme = () => {
    setTheme(resolvedDark ? 'light' : 'dark');
  };

  const toggleLocale = () => {
    setLocale(locale === 'es' ? 'en' : 'es');
  };

  const isStaff = user?.role === 'MODERATOR' || user?.role === 'ADMIN';

  return (
    <div className="studio-ambient-bg flex min-h-dvh flex-col text-slate-900 dark:text-slate-50 md:flex-row">
      {/* Desktop / Tablet Left Sidebar */}
      <aside className="z-30 hidden w-64 shrink-0 flex-col justify-between border-r border-slate-200/80 bg-white/85 p-4 backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-950/85 md:flex lg:w-72">
        <div className="space-y-5">
          {/* Brand */}
          <Link href="/" className="flex items-center gap-3 px-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-400 via-sky-500 to-rose-500 text-white shadow-lg shadow-cyan-500/20">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <span className="bg-gradient-to-r from-cyan-500 to-rose-500 bg-clip-text text-xl font-black tracking-tight text-transparent">
                {t.brand.name}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.brand.tagline}</p>
            </div>
          </Link>

          {/* Search input */}
          <form onSubmit={handleSearch} className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              data-testid="sidebar-search-input"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t.nav.searchPlaceholder}
              className="w-full rounded-full border border-slate-200 bg-slate-100/90 py-2 pr-3 pl-9 text-xs outline-none transition focus:border-cyan-500 dark:border-slate-800 dark:bg-slate-900"
            />
          </form>

          {/* Main Navigation */}
          <nav className="space-y-1" aria-label="Primary Navigation">
            <Link
              href="/?tab=foryou"
              data-testid="nav-foryou"
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                pathname === '/'
                  ? 'bg-gradient-to-r from-cyan-500/15 to-rose-500/15 text-cyan-600 dark:text-cyan-300'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
              }`}
            >
              <Flame className="h-5 w-5 text-rose-500" />
              <span>{t.nav.forYou}</span>
            </Link>

            <Link
              href="/?tab=following"
              data-testid="nav-following"
              className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              <Users className="h-5 w-5 text-cyan-500" />
              <span>{t.nav.following}</span>
            </Link>

            <Link
              href="/explore"
              data-testid="nav-explore"
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                pathname.startsWith('/explore')
                  ? 'bg-gradient-to-r from-cyan-500/15 to-rose-500/15 text-cyan-600 dark:text-cyan-300'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
              }`}
            >
              <Compass className="h-5 w-5" />
              <span>{t.nav.explore}</span>
            </Link>

            <Link
              href="/upload"
              data-testid="nav-upload"
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                pathname.startsWith('/upload')
                  ? 'bg-gradient-to-r from-cyan-500/15 to-rose-500/15 text-cyan-600 dark:text-cyan-300'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
              }`}
            >
              <PlusSquare className="h-5 w-5 text-rose-500" />
              <span>{t.nav.upload}</span>
            </Link>

            <Link
              href="/notifications"
              data-testid="nav-notifications"
              className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                pathname.startsWith('/notifications')
                  ? 'bg-gradient-to-r from-cyan-500/15 to-rose-500/15 text-cyan-600 dark:text-cyan-300'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
              }`}
            >
              <span className="flex items-center gap-3">
                <Bell className="h-5 w-5" />
                <span>{t.nav.notifications}</span>
              </span>
              {unreadNotifications > 0 && (
                <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">
                  {unreadNotifications}
                </span>
              )}
            </Link>

            {user && (
              <Link
                href={`/profile/${user.username}`}
                data-testid="nav-profile"
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  pathname === `/profile/${user.username}`
                    ? 'bg-gradient-to-r from-cyan-500/15 to-rose-500/15 text-cyan-600 dark:text-cyan-300'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
                }`}
              >
                <UserIcon className="h-5 w-5" />
                <span className="truncate">@{user.username}</span>
              </Link>
            )}

            {isStaff && (
              <Link
                href="/moderation"
                data-testid="nav-moderation"
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  pathname.startsWith('/moderation')
                    ? 'bg-rose-500/15 text-rose-500'
                    : 'text-amber-600 hover:bg-slate-100 dark:text-amber-400 dark:hover:bg-slate-900'
                }`}
              >
                <ShieldAlert className="h-5 w-5" />
                <span>{t.nav.moderation}</span>
              </Link>
            )}
          </nav>
        </div>

        {/* Bottom Controls: Theme, Language & Account */}
        <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              data-testid="theme-toggle-btn"
              aria-label={resolvedDark ? t.nav.themeLight : t.nav.themeDark}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-semibold hover:border-cyan-500 dark:border-slate-800 dark:bg-slate-900"
            >
              {resolvedDark ? (
                <>
                  <Sun className="h-4 w-4 text-amber-400" />
                  <span>{t.nav.themeLight}</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 text-indigo-500" />
                  <span>{t.nav.themeDark}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={toggleLocale}
              data-testid="locale-toggle-btn"
              aria-label={t.nav.language}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold uppercase hover:border-cyan-500 dark:border-slate-800 dark:bg-slate-900"
            >
              <Globe className="h-4 w-4 text-cyan-500" />
              <span>{locale}</span>
            </button>
          </div>

          {user ? (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold">{user.displayName}</p>
                <p className="truncate text-[11px] text-slate-500">@{user.username}</p>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                data-testid="logout-btn"
                title={t.nav.logout}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-500"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              data-testid="open-login-btn"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 py-2.5 text-xs font-bold text-white shadow-md hover:opacity-95"
            >
              <LogIn className="h-4 w-4" />
              <span>{t.nav.login}</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Top Bar (for non-immersive pages; immersive feed renders floating overlay controls) */}
      {!immersiveFeed && (
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 py-2.5 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85 md:hidden">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-tr from-cyan-400 to-rose-500 text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-base font-black">{t.brand.name}</span>
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              data-testid="mobile-theme-toggle"
              aria-label="Toggle theme"
              className="rounded-lg border border-slate-200 p-1.5 dark:border-slate-800"
            >
              {resolvedDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-500" />
              )}
            </button>
            <button
              type="button"
              onClick={toggleLocale}
              data-testid="mobile-locale-toggle"
              className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold uppercase dark:border-slate-800"
            >
              {locale}
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="rounded-lg bg-gradient-to-r from-cyan-500 to-rose-500 px-2.5 py-1 text-xs font-bold text-white"
              >
                {t.nav.login}
              </button>
            )}
          </div>
        </header>
      )}

      {/* Main Content Stage */}
      <main className="relative flex-1 pb-16 md:pb-0">{children}</main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="fixed right-0 bottom-0 left-0 z-40 flex h-15 items-center justify-around border-t border-slate-200/80 bg-white/95 px-2 backdrop-blur-lg dark:border-slate-800/80 dark:bg-slate-950/95 md:hidden"
      >
        <Link
          href="/"
          className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${
            pathname === '/' ? 'text-cyan-500' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Flame className="h-5 w-5" />
          <span>{t.nav.forYou}</span>
        </Link>

        <Link
          href="/explore"
          className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${
            pathname.startsWith('/explore') ? 'text-cyan-500' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Compass className="h-5 w-5" />
          <span>{t.nav.explore}</span>
        </Link>

        <Link
          href="/upload"
          aria-label={t.nav.upload}
          className="flex h-9 w-12 items-center justify-center rounded-xl bg-gradient-to-r from-cyan-400 to-rose-500 text-white shadow-md"
        >
          <PlusSquare className="h-5 w-5" />
        </Link>

        <Link
          href="/notifications"
          className={`relative flex flex-col items-center gap-0.5 text-[10px] font-semibold ${
            pathname.startsWith('/notifications')
              ? 'text-cyan-500'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Bell className="h-5 w-5" />
          <span>{t.nav.notifications}</span>
          {unreadNotifications > 0 && (
            <span className="absolute -top-1 right-1 h-2 w-2 rounded-full bg-rose-500" />
          )}
        </Link>

        {user ? (
          <Link
            href={`/profile/${user.username}`}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${
              pathname.startsWith('/profile')
                ? 'text-cyan-500'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <UserIcon className="h-5 w-5" />
            <span>{t.nav.profile}</span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400"
          >
            <LogIn className="h-5 w-5" />
            <span>{t.nav.login}</span>
          </button>
        )}
      </nav>

      <AuthModal />
    </div>
  );
}
