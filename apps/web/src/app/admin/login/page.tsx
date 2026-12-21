'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isValidIndianPhone } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type UserProfile } from '@/lib/api';
import { useApp } from '@/lib/context';
import { ThemeToggleButton } from '@/components/Shell';

export default function AdminLoginPage() {
  const router = useRouter();
  const { user, authLoading, setUser, setAdminCounts, showToast } = useApp();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authLoading && user?.role === 'ADMIN') {
      router.replace('/admin');
    }
  }, [authLoading, user, router]);

  const phoneValid = isValidIndianPhone(phone);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!phoneValid || !password || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        user: UserProfile;
        adminCounts: AdminCounts;
      }>('/api/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({
          phone: phone.trim(),
          password
        })
      });
      setUser(res.user);
      setAdminCounts(res.adminCounts);
      showToast(`Signed in as Admin (${res.user.name})`);
      router.push('/admin');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Admin login failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <div
        style={{
          minHeight: '100vh',
          padding: '24px 20px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 24
        }}
      >
        <main style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingTop: 12 }}>
          <header style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <Link href="/login" className="btn-icon" aria-label="Back to member login">
                  <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                    arrow_back
                  </span>
                </Link>
                <span className="badge badge-secondary">
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                    admin_panel_settings
                  </span>
                  <span>Admin Security Gate</span>
                </span>
              </div>
              <ThemeToggleButton />
            </div>
            <h1 className="t-display">Community Admin Sign In</h1>
            <p className="t-body-lg muted">
              Protected password login for verified administrators. SMS OTP is disabled on admin accounts.
            </p>
          </header>

          <section className="card">
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label className="field">
                <span className="t-label-lg">Admin Mobile Number *</span>
                <div className="input-icon-wrap">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    call
                  </span>
                  <input
                    id="admin-phone-input"
                    className="input input-mono tabular-nums"
                    type="tel"
                    inputMode="numeric"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98450 12345"
                  />
                </div>
              </label>

              <label className="field">
                <span className="t-label-lg">Admin Password *</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    id="admin-password-input"
                    className="input"
                    style={{ flex: 1 }}
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter admin password"
                  />
                  <button
                    type="button"
                    className="btn btn-subtle"
                    style={{ minHeight: 52, padding: '0 14px' }}
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </label>

              <button
                id="admin-login-btn"
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={!phoneValid || !password || busy}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                  lock_open
                </span>
                <span>{busy ? 'Verifying…' : 'Sign In as Admin'}</span>
              </button>
            </form>

            <div className="divider-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="t-body-md muted">Looking for member login?</span>
              <Link href="/login" className="btn btn-subtle btn-sm">
                Member Sign In
              </Link>
            </div>
          </section>
        </main>

        <footer className="sub-box" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <span className="material-symbols-outlined primary-text" style={{ fontSize: 22, marginTop: 2 }} aria-hidden="true">
            shield_lock
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="t-label-md">Brute-Force Protection Active</span>
            <p className="t-body-md muted">
              All admin login attempts are audited. Five consecutive failed attempts temporarily lock the account for 15 minutes.
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
