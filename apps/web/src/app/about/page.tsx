'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { buildWhatsAppUrl } from '@madhwa/shared';
import { useApp } from '@/lib/context';
import { SignOutButton, ThemeToggleButton } from '@/components/Shell';

export default function AboutPage() {
  const router = useRouter();
  const { user, logout, showToast } = useApp();
  const [copied, setCopied] = useState(false);

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="header-left">
          <Link href="/browse" className="btn-icon" aria-label="Back to profiles">
            <span className="material-symbols-outlined" style={{ fontSize: 22 }} aria-hidden="true">
              arrow_back
            </span>
          </Link>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <h1 className="t-title-lg">About Us</h1>
            <span className="t-label-md muted">Community trust &amp; admin helpdesk</span>
          </div>
        </div>
        <div className="header-actions">
          <ThemeToggleButton />
          <SignOutButton />
        </div>
      </header>

      <main className="main-content">
        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 9999,
                background: 'var(--primary-tint)',
                color: 'var(--on-primary-tint)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 22 }} aria-hidden="true">
                temple_hindu
              </span>
            </div>
            <div>
              <h2 className="t-headline-md">Madhwa Vivaha</h2>
              <span className="t-label-md primary-text">Community Matrimony Initiative</span>
            </div>
          </div>
          <p className="t-body-lg">
            A simple, senior-citizen-friendly platform built for Madhwa families to connect with dignity and trust. Every profile, address, and contact request is personally verified by our volunteer community admins.
          </p>
        </section>

        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 className="t-headline-md">Admin Contact Details</h2>
            <span className="badge badge-success">
              <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                verified_user
              </span>
              <span>Official</span>
            </span>
          </div>
          <div className="sub-box" style={{ gap: 12 }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <span className="material-symbols-outlined primary-text" style={{ fontSize: 20, marginTop: 2 }} aria-hidden="true">
                person
              </span>
              <div>
                <div className="t-label-sm muted">Lead Community Admin</div>
                <div className="t-body-lg">Ashwini</div>
              </div>
            </div>
            <div className="divider-top" style={{ display: 'flex', gap: 10 }}>
              <span className="material-symbols-outlined primary-text" style={{ fontSize: 20, marginTop: 2 }} aria-hidden="true">
                mail
              </span>
              <div>
                <div className="t-label-sm muted">Admin Email ID</div>
                <div className="t-mono primary-text" style={{ wordBreak: 'break-all' }}>
                  admin@madhwavivaha.org
                </div>
              </div>
            </div>
            <div className="divider-top" style={{ display: 'flex', gap: 10 }}>
              <span className="material-symbols-outlined primary-text" style={{ fontSize: 20, marginTop: 2 }} aria-hidden="true">
                call
              </span>
              <div>
                <div className="t-label-sm muted">Admin Helpline (Mon–Sat, 10 AM – 6 PM)</div>
                <a
                  href="tel:+918897613936"
                  className="t-mono primary-text tabular-nums"
                  style={{ textDecoration: 'none' }}
                >
                  +91 88976 13936
                </a>
              </div>
            </div>
            <div className="divider-top" style={{ display: 'flex', gap: 10 }}>
              <span className="material-symbols-outlined primary-text" style={{ fontSize: 20, marginTop: 2 }} aria-hidden="true">
                location_on
              </span>
              <div>
                <div className="t-label-sm muted">Office Address</div>
                <div className="t-body-md">
                  S317, Nandi Meraki, Tejaswini Nagar, Off Bannerghatta road, Dodda Kammanahalli 560076
                </div>
              </div>
            </div>
          </div>
          <a
            href={
              buildWhatsAppUrl(
                '+91 88976 13936',
                'Namaskara Ashwini, I need help regarding Madhwa Vivaha.'
              ) || 'https://wa.me/918897613936'
            }
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-lg"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
              chat
            </span>
            <span>Message Admin on WhatsApp</span>
          </a>
          <a href="mailto:admin@madhwavivaha.org" className="btn btn-secondary btn-lg">
            <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
              mail
            </span>
            <span>Email Community Admin</span>
          </a>
          <button
            type="button"
            className="btn btn-subtle btn-lg"
            onClick={() => {
              if (navigator.clipboard?.writeText) {
                navigator.clipboard.writeText('admin@madhwavivaha.org').catch(() => {});
              }
              setCopied(true);
              showToast('Copied admin@madhwavivaha.org');
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
              content_copy
            </span>
            <span>{copied ? 'Email Copied' : 'Copy Email Address'}</span>
          </button>
        </section>

        {user ? (
          <section className="card">
            <h2 className="t-title-md">Signed-In Account</h2>
            <p className="t-body-md muted tabular-nums">
              {user.name} ({user.phone}) • Role: {user.role}
            </p>
            <button
              type="button"
              className="btn btn-danger btn-lg"
              onClick={async () => {
                await logout();
                router.push('/login');
              }}
            >
              Sign Out
            </button>
          </section>
        ) : null}
      </main>
    </div>
  );
}
