'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DICTIONARIES, type Dictionary, type Locale } from '@/i18n/dictionaries';
import type { SafeUser } from '@/lib/auth/session';
import { apiFetch } from '@/lib/client/api';

export type ThemeMode = 'dark' | 'light' | 'system';

interface AppContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Dictionary;
  theme: ThemeMode;
  resolvedDark: boolean;
  setTheme: (theme: ThemeMode) => void;
  user: SafeUser | null;
  authLoading: boolean;
  unreadNotifications: number;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  authModalOpen: boolean;
  openAuthModal: (mode?: 'login' | 'register') => void;
  closeAuthModal: () => void;
  authModalMode: 'login' | 'register';
  isMuted: boolean;
  setIsMuted: (muted: boolean) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const LOCALE_STORAGE_KEY = 'pulsereel_locale';
const THEME_STORAGE_KEY = 'pulsereel_theme';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('es');
  const [theme, setThemeState] = useState<ThemeMode>('system');
  const [resolvedDark, setResolvedDark] = useState<boolean>(true);
  const [user, setUser] = useState<SafeUser | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [isMuted, setIsMuted] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        const savedLocale = localStorage.getItem(LOCALE_STORAGE_KEY);
        if (savedLocale === 'es' || savedLocale === 'en') {
          setLocaleState(savedLocale);
          document.documentElement.lang = savedLocale;
        }
        const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
        if (savedTheme === 'dark' || savedTheme === 'light' || savedTheme === 'system') {
          setThemeState(savedTheme);
        }
      } catch {
        // Ignore storage access errors
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    let active = true;
    const apply = () => {
      const isDark = theme === 'dark' || (theme === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', isDark);
      void Promise.resolve().then(() => {
        if (active) setResolvedDark(isDark);
      });
    };
    apply();
    media.addEventListener('change', apply);
    return () => {
      active = false;
      media.removeEventListener('change', apply);
    };
  }, [theme]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    document.documentElement.lang = next;
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore
    }
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: SafeUser | null; unreadNotifications: number }>(
        '/api/auth/me',
      );
      setUser(data.user);
      setUnreadNotifications(data.unreadNotifications ?? 0);
    } catch {
      setUser(null);
      setUnreadNotifications(0);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const poll = () => {
      void apiFetch<{ user: SafeUser | null; unreadNotifications: number }>('/api/auth/me')
        .then((data) => {
          if (!active) return;
          setUser(data.user);
          setUnreadNotifications(data.unreadNotifications ?? 0);
        })
        .catch(() => {
          if (!active) return;
          setUser(null);
          setUnreadNotifications(0);
        })
        .finally(() => {
          if (active) setAuthLoading(false);
        });
    };
    poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        poll();
      }
    }, 45_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setUnreadNotifications(0);
  }, []);

  const openAuthModal = useCallback((mode: 'login' | 'register' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      locale,
      setLocale,
      t: DICTIONARIES[locale],
      theme,
      resolvedDark,
      setTheme,
      user,
      authLoading,
      unreadNotifications,
      refreshAuth,
      logout,
      authModalOpen,
      openAuthModal,
      closeAuthModal,
      authModalMode,
      isMuted,
      setIsMuted,
    }),
    [
      locale,
      setLocale,
      theme,
      resolvedDark,
      setTheme,
      user,
      authLoading,
      unreadNotifications,
      refreshAuth,
      logout,
      authModalOpen,
      openAuthModal,
      closeAuthModal,
      authModalMode,
      isMuted,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
