'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch, type ProfileDetail } from '@/lib/api';
import { useApp } from '@/lib/context';
import { ProfileForm } from '@/components/ProfileForm';
import { BottomNav, ThemeToggleButton } from '@/components/Shell';

export default function EditProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, authLoading, showToast } = useApp();
  const [profile, setProfile] = useState<ProfileDetail | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch<{ profile: ProfileDetail }>(
          `/api/profiles/${encodeURIComponent(params.id)}`
        );
        if (cancelled) return;
        if (!data.profile.canEdit) {
          setErrorMsg('Only the profile owner or a community admin can edit this profile.');
          return;
        }
        if (data.profile.status === 'SUSPENDED' && user.role !== 'ADMIN') {
          setErrorMsg('Suspended profiles can only be modified by an administrator.');
          return;
        }
        setProfile(data.profile);
      } catch (e) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : 'Unable to load profile.';
          showToast(msg);
          setErrorMsg(msg);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, user, params.id, router, showToast]);

  if (errorMsg) {
    return (
      <div className="app-shell with-nav">
        <header className="top-header">
          <div className="header-left">
            <Link href="/browse" className="btn-icon" aria-label="Back to profiles">
              <span className="material-symbols-outlined" style={{ fontSize: 22 }} aria-hidden="true">
                arrow_back
              </span>
            </Link>
            <h1 className="t-title-lg">Cannot Edit Profile</h1>
          </div>
          <ThemeToggleButton />
        </header>
        <main className="main-content">
          <div className="alert-banner alert-error">
            <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
              error
            </span>
            <p className="t-body-md">{errorMsg}</p>
          </div>
          <Link href={`/profile/${encodeURIComponent(params.id)}`} className="btn btn-subtle">
            Back to Profile
          </Link>
        </main>
        <BottomNav />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="app-shell with-nav">
        <main className="main-content" style={{ justifyContent: 'center', alignItems: 'center' }}>
          <p className="t-body-md muted">Loading profile for editing…</p>
        </main>
        <BottomNav />
      </div>
    );
  }

  return <ProfileForm mode="edit" initialProfile={profile} />;
}
