'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/context';

export default function HomePage() {
  const router = useRouter();
  const { user, authLoading } = useApp();

  useEffect(() => {
    if (authLoading) return;
    router.replace(user ? '/browse' : '/login');
  }, [authLoading, user, router]);

  return (
    <div className="app-shell">
      <main className="main-content" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <p className="t-body-lg muted">Loading Madhwa Vivaha…</p>
      </main>
    </div>
  );
}
