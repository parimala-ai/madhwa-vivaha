'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, type AdminCounts, type UserProfile } from './api';

interface AppContextValue {
  user: UserProfile | null;
  authLoading: boolean;
  theme: 'dark' | 'light';
  adminCounts: AdminCounts;
  setUser: (u: UserProfile | null) => void;
  setAdminCounts: (c: AdminCounts) => void;
  toggleTheme: () => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
  showToast: (msg: string) => void;
}

const DEFAULT_COUNTS: AdminCounts = {
  pendingRegistrations: 0,
  pendingProfiles: 0,
  pendingContacts: 0,
  openReports: 0,
  totalPending: 0
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [adminCounts, setAdminCounts] = useState<AdminCounts>(DEFAULT_COUNTS);
  const [toast, setToast] = useState<string>('');

  const applyTheme = useCallback((next: 'dark' | 'light') => {
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('mv_theme', next);
    } catch {}
  }, []);

  const toggleTheme = useCallback(() => {
    applyTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, applyTheme]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshMe = useCallback(async () => {
    try {
      const me = await apiFetch<{ user: UserProfile; adminCounts: AdminCounts }>('/api/auth/me');
      setUser(me.user);
      setAdminCounts(me.adminCounts);
    } catch {
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
    } catch {}
    setUser(null);
    setAdminCounts(DEFAULT_COUNTS);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('mv_theme');
      if (saved === 'light' || saved === 'dark') {
        applyTheme(saved);
      }
    } catch {}
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    refreshMe();
  }, [applyTheme, refreshMe]);

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        theme,
        adminCounts,
        setUser,
        setAdminCounts,
        toggleTheme,
        refreshMe,
        logout,
        showToast
      }}
    >
      <div className="app-backdrop">
        {children}
      </div>
      {toast ? (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
