'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { buildWhatsAppUrl } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type MyContactRequest, type ProfileDetail } from '@/lib/api';
import { useApp } from '@/lib/context';
import { BottomNav, SignOutButton, ThemeToggleButton } from '@/components/Shell';

export default function RequestsPage() {
  const router = useRouter();
  const { user, authLoading, setAdminCounts, showToast } = useApp();

  const [requests, setRequests] = useState<MyContactRequest[]>([]);
  const [submitted, setSubmitted] = useState<ProfileDetail[]>([]);

  const loadData = useCallback(async () => {
    try {
      const data = await apiFetch<{
        contactRequests: MyContactRequest[];
        submittedProfiles: ProfileDetail[];
        adminCounts: AdminCounts;
      }>('/api/my-requests');
      setRequests(data.contactRequests);
      setSubmitted(data.submittedProfiles);
      setAdminCounts(data.adminCounts);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to load requests.');
    }
  }, [setAdminCounts, showToast]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    loadData();
  }, [authLoading, user, router, loadData]);

  return (
    <div className="app-shell with-nav">
      <header className="top-header">
        <div className="header-left">
          <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
            contact_phone
          </span>
          <h1 className="header-brand-title">Requests &amp; My Profiles</h1>
        </div>
        <div className="header-actions">
          <ThemeToggleButton />
          <Link href="/add" className="chip chip-tint" style={{ minHeight: 38, padding: '4px 10px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: 17 }} aria-hidden="true">
              person_add
            </span>
            <span>Add</span>
          </Link>
          <SignOutButton />
        </div>
      </header>

      <main className="main-content">
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="t-title-lg">My Contact Requests</h2>
          {requests.length === 0 ? (
            <div className="card">
              <p className="t-body-md muted">
                You haven&apos;t requested any contact details yet. Browse verified profiles to request a family introduction.
              </p>
              <Link href="/browse" className="btn btn-secondary">
                Browse Verified Profiles
              </Link>
            </div>
          ) : (
            requests.map((r) => (
              <article key={r.id} className="card card-compact">
                <div className="profile-row" style={{ alignItems: 'center' }}>
                  {r.targetPhoto ? (
                    <img
                      src={r.targetPhoto}
                      alt={r.targetProfileName}
                      className="admin-thumb"
                      style={{ width: 60, height: 68 }}
                    />
                  ) : null}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: 1 }}>
                    <span
                      className={`badge ${
                        r.status === 'APPROVED'
                          ? 'badge-success'
                          : r.status === 'HELD'
                            ? 'badge-error'
                            : 'badge-warning'
                      }`}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                        {r.status === 'APPROVED'
                          ? 'check_circle'
                          : r.status === 'HELD'
                            ? 'pause_circle'
                            : 'hourglass_top'}
                      </span>
                      <span>
                        {r.status === 'APPROVED'
                          ? 'Contact Approved'
                          : r.status === 'HELD'
                            ? 'Held by Admin'
                            : 'Pending Admin Approval'}
                      </span>
                    </span>
                    <h3 className="t-title-md">{r.targetProfileName}</h3>
                    <span className="t-body-md muted">{r.targetGotraMatha}</span>
                  </div>
                </div>
                {r.status === 'APPROVED' && r.contactPhone ? (
                  <div className="sub-box">
                    <span className="t-label-sm muted">Verified Parent Phone</span>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <a
                        href={`tel:${r.contactPhone}`}
                        className="t-mono primary-text tabular-nums"
                        style={{ textDecoration: 'none' }}
                      >
                        {r.contactPhone}
                      </a>
                      {buildWhatsAppUrl(
                        r.contactPhone,
                        `Namaskara, we received your verified contact details on Madhwa Vivaha for ${r.targetProfileName} (${r.targetProfileId}) and would like to connect.`
                      ) ? (
                        <a
                          href={
                            buildWhatsAppUrl(
                              r.contactPhone,
                              `Namaskara, we received your verified contact details on Madhwa Vivaha for ${r.targetProfileName} (${r.targetProfileId}) and would like to connect.`
                            )!
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-primary btn-sm"
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                            chat
                          </span>
                          <span>WhatsApp</span>
                        </a>
                      ) : null}
                    </div>
                    <span className="t-label-sm muted" style={{ marginTop: 4 }}>
                      Verified Address
                    </span>
                    <span className="t-body-md">{r.residentialAddress}</span>
                  </div>
                ) : null}
                <Link href={`/profile/${encodeURIComponent(r.targetProfileId)}`} className="btn btn-subtle">
                  Open Profile
                </Link>
              </article>
            ))
          )}
        </section>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="t-title-lg">Profiles Submitted by Me</h2>
          {submitted.length === 0 ? (
            <div className="card">
              <p className="t-body-md muted">
                Looking for an alliance for your son or daughter? Add a profile with 2–4 photos for admin verification.
              </p>
              <Link href="/add" className="btn btn-primary">
                + Add New Profile
              </Link>
            </div>
          ) : (
            submitted.map((mp) => (
              <article key={mp.id} className="card card-compact">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <h3 className="t-title-md tabular-nums">
                      {mp.fullName}, {mp.age}
                    </h3>
                    <span className="t-body-md muted">
                      {mp.gotra} Gotra • {mp.matha}
                    </span>
                  </div>
                  <span
                    className={`badge ${
                      mp.status === 'APPROVED'
                        ? 'badge-success'
                        : mp.status === 'DECLINED' || mp.status === 'SUSPENDED'
                          ? 'badge-error'
                          : 'badge-warning'
                    }`}
                  >
                    <span>
                      {mp.status === 'APPROVED'
                        ? 'Verified'
                        : mp.status === 'SUSPENDED'
                          ? 'Suspended'
                          : mp.status === 'DECLINED'
                            ? 'Declined'
                            : 'Pending Approval'}
                    </span>
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Link href={`/profile/${encodeURIComponent(mp.id)}`} className="btn btn-subtle" style={{ flex: 1 }}>
                    View Submission
                  </Link>
                  {mp.status !== 'SUSPENDED' || user?.role === 'ADMIN' ? (
                    <Link
                      href={`/profile/${encodeURIComponent(mp.id)}/edit`}
                      className="btn btn-secondary"
                      style={{ flex: 1 }}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                        edit
                      </span>
                      <span>Edit &amp; Photos</span>
                    </Link>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </section>

        <section className="tint-box" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="t-label-md">Need Help or Want to Report Abuse?</span>
            <span className="t-body-md">Reach Ashwini (Community Admin)</span>
          </div>
          <Link href="/about" className="btn btn-primary btn-sm">
            Helpdesk
          </Link>
        </section>
      </main>

      <BottomNav />
    </div>
  );
}
