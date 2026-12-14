'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApp } from '@/lib/context';

export function ThemeToggleButton() {
  const { theme, toggleTheme } = useApp();
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="btn-icon"
      aria-label={`Switch to ${isDark ? 'Light Ivory' : 'Dark Slate'} theme`}
      title="Toggle Light / Dark theme"
    >
      <span className="material-symbols-outlined" style={{ fontSize: 19 }} aria-hidden="true">
        {isDark ? 'light_mode' : 'dark_mode'}
      </span>
    </button>
  );
}

export function BottomNav() {
  const pathname = usePathname();
  const { adminCounts } = useApp();
  const isBrowse = pathname.startsWith('/browse') || pathname.startsWith('/profile');
  const isRequests = pathname.startsWith('/requests') || pathname.startsWith('/add');
  const isAdmin = pathname.startsWith('/admin');

  return (
    <nav aria-label="Main navigation" className="bottom-nav">
      <Link href="/browse" className={`nav-tab ${isBrowse ? 'active' : ''}`}>
        <span
          className="material-symbols-outlined"
          style={{
            fontSize: 22,
            fontVariationSettings: isBrowse ? "'FILL' 1" : undefined
          }}
          aria-hidden="true"
        >
          group
        </span>
        <span>Browse</span>
      </Link>
      <Link href="/requests" className={`nav-tab ${isRequests ? 'active' : ''}`}>
        <span
          className="material-symbols-outlined"
          style={{
            fontSize: 22,
            fontVariationSettings: isRequests ? "'FILL' 1" : undefined
          }}
          aria-hidden="true"
        >
          contact_phone
        </span>
        <span>Requests</span>
      </Link>
      <Link href="/admin" className={`nav-tab ${isAdmin ? 'active' : ''}`}>
        <span
          className="material-symbols-outlined"
          style={{
            fontSize: 22,
            fontVariationSettings: isAdmin ? "'FILL' 1" : undefined
          }}
          aria-hidden="true"
        >
          admin_panel_settings
        </span>
        <span className="tabular-nums">Admin ({adminCounts.totalPending})</span>
      </Link>
    </nav>
  );
}
