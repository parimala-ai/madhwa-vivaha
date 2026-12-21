'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { buildWhatsAppUrl } from '@madhwa/shared';
import { apiFetch } from '@/lib/api';
import { ProfileForm } from '@/components/ProfileForm';
import { ThemeToggleButton } from '@/components/Shell';

interface InviteMetadata {
  valid: boolean;
  inviteeName: string;
  note: string;
  maxUses: number;
  usedCount: number;
  remainingUses: number;
  expiresAt: string;
}

export default function InviteProfilePage() {
  const params = useParams<{ token: string }>();
  const [invite, setInvite] = useState<InviteMetadata | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch<InviteMetadata>(
          `/api/invites/${encodeURIComponent(params.token)}`
        );
        if (!cancelled) {
          setInvite(data);
        }
      } catch (e) {
        if (!cancelled) {
          setErrorMsg(
            e instanceof Error
              ? e.message
              : 'This invite link is invalid or expired. Please contact Community Admin (Ashwini).'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [params.token]);

  if (errorMsg) {
    const waUrl =
      buildWhatsAppUrl(
        '+91 88976 13936',
        'Namaskara Ashwini, my Madhwa Vivaha invite link is no longer active. Could you please share a fresh link?'
      ) || 'https://wa.me/918897613936';

    return (
      <div className="app-shell">
        <header className="top-header">
          <div className="header-left">
            <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
              temple_hindu
            </span>
            <h1 className="t-title-lg">Madhwa Vivaha Invite</h1>
          </div>
          <ThemeToggleButton />
        </header>
        <main className="main-content">
          <div className="alert-banner alert-warning" style={{ flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="material-symbols-outlined" style={{ fontSize: 22 }} aria-hidden="true">
                link_off
              </span>
              <h2 className="t-title-lg">Invite Link Unavailable</h2>
            </div>
            <p className="t-body-md">{errorMsg}</p>
          </div>
          <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-lg">
            <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
              chat
            </span>
            <span>Message Admin (Ashwini) on WhatsApp</span>
          </a>
        </main>
      </div>
    );
  }

  if (!invite) {
    return (
      <div className="app-shell">
        <main className="main-content" style={{ justifyContent: 'center', alignItems: 'center' }}>
          <p className="t-body-md muted">Verifying your personalized invite…</p>
        </main>
      </div>
    );
  }

  return (
    <ProfileForm
      mode="invite"
      inviteToken={params.token}
      inviteInfo={{
        inviteeName: invite.inviteeName,
        note: invite.note,
        remainingUses: invite.remainingUses
      }}
    />
  );
}
