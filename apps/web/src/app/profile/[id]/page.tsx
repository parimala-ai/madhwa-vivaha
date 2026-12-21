'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { buildWhatsAppUrl, REPORT_REASONS } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type ProfileDetail } from '@/lib/api';
import { useApp } from '@/lib/context';
import { BottomNav, SignOutButton, ThemeToggleButton } from '@/components/Shell';

export default function ProfileDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, authLoading, setAdminCounts, showToast } = useApp();

  const [profile, setProfile] = useState<ProfileDetail | null>(null);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportSent, setReportSent] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const data = await apiFetch<{ profile: ProfileDetail }>(`/api/profiles/${encodeURIComponent(params.id)}`);
      setProfile(data.profile);
      setPhotoIdx(0);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Unable to load profile.');
      router.replace('/browse');
    }
  }, [params.id, router, showToast]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    loadDetail();
  }, [authLoading, user, router, loadDetail]);

  async function requestContact() {
    if (!profile) return;
    try {
      const res = await apiFetch<{ adminCounts: AdminCounts }>('/api/contact-requests', {
        method: 'POST',
        body: JSON.stringify({ targetProfileId: profile.id })
      });
      setAdminCounts(res.adminCounts);
      showToast('Contact request sent for Admin Approval');
      await loadDetail();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Request failed.');
    }
  }

  async function submitDetailReport() {
    if (!profile) return;
    try {
      const res = await apiFetch<{ adminCounts: AdminCounts }>('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ profileId: profile.id, reason: reportReason })
      });
      setAdminCounts(res.adminCounts);
      setReportOpen(false);
      setReportSent(true);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Report failed.');
    }
  }

  if (!profile) {
    return (
      <div className="app-shell with-nav">
        <main className="main-content" style={{ justifyContent: 'center', alignItems: 'center' }}>
          <p className="t-body-md muted">Loading profile…</p>
        </main>
        <BottomNav />
      </div>
    );
  }

  const photos = profile.photos.length ? profile.photos : [];
  const currentPhoto = photos[photoIdx % Math.max(photos.length, 1)] || '';

  return (
    <div className="app-shell with-nav">
      <header className="top-header">
        <div className="header-left">
          <Link href="/browse" className="btn-icon" aria-label="Back to profiles">
            <span className="material-symbols-outlined" style={{ fontSize: 22 }} aria-hidden="true">
              arrow_back
            </span>
          </Link>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <h1 className="t-title-lg tabular-nums">
              {profile.fullName}, {profile.age}
            </h1>
            <span className="t-label-md muted">Profile ID: {profile.id}</span>
          </div>
        </div>
        <div className="header-actions">
          {profile.canEdit && (profile.status !== 'SUSPENDED' || user?.role === 'ADMIN') ? (
            <Link
              href={`/profile/${encodeURIComponent(profile.id)}/edit`}
              className="chip chip-tint"
              style={{ minHeight: 38, padding: '4px 10px' }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 17 }} aria-hidden="true">
                edit
              </span>
              <span>Edit</span>
            </Link>
          ) : null}
          <ThemeToggleButton />
          <SignOutButton />
        </div>
      </header>

      <main className="main-content">
        <section aria-label="Profile photos" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="gallery-box">
            {currentPhoto ? (
              <img src={currentPhoto} alt={`Photo of ${profile.fullName}`} className="gallery-img" />
            ) : null}
            <div className="gallery-bar">
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setPhotoIdx((i) => (i - 1 + photos.length) % photos.length)}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                  chevron_left
                </span>
                <span>Prev</span>
              </button>
              <span className="t-label-md muted tabular-nums">
                Photo {photoIdx + 1} of {photos.length}
              </span>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setPhotoIdx((i) => (i + 1) % photos.length)}
              >
                <span>Next</span>
                <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                  chevron_right
                </span>
              </button>
            </div>
          </div>

          <div className="thumb-strip">
            {photos.map((src, i) => (
              <img
                key={src}
                src={src}
                alt={`Thumbnail ${i + 1}`}
                className={`thumb-dot ${i === photoIdx ? 'active' : ''}`}
                onClick={() => setPhotoIdx(i)}
              />
            ))}
          </div>

          <div className="chip-row" style={{ gap: 6 }}>
            <span
              className={`badge ${
                profile.status === 'APPROVED'
                  ? 'badge-success'
                  : profile.status === 'DECLINED' || profile.status === 'SUSPENDED'
                    ? 'badge-error'
                    : 'badge-warning'
              }`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                {profile.status === 'APPROVED'
                  ? 'verified'
                  : profile.status === 'DECLINED' || profile.status === 'SUSPENDED'
                    ? 'block'
                    : 'hourglass_top'}
              </span>
              <span>
                {profile.status === 'APPROVED'
                  ? 'Admin Verified Profile'
                  : profile.status === 'DECLINED'
                    ? 'Declined by Admin'
                    : profile.status === 'SUSPENDED'
                      ? 'Suspended Profile'
                      : 'Pending Admin Approval'}
              </span>
            </span>
            {profile.addressVerified && profile.phoneVerified ? (
              <span className="badge badge-success">
                <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                  home_pin
                </span>
                <span>Address &amp; Phone Verified</span>
              </span>
            ) : null}
          </div>
          {profile.canEdit && (profile.status !== 'SUSPENDED' || user?.role === 'ADMIN') ? (
            <Link href={`/profile/${encodeURIComponent(profile.id)}/edit`} className="btn btn-secondary">
              <span className="material-symbols-outlined" style={{ fontSize: 19 }} aria-hidden="true">
                edit
              </span>
              <span>Edit Profile &amp; Manage Photos</span>
            </Link>
          ) : null}
        </section>

        <section className="card">
          <h2 className="t-headline-md">About &amp; Family</h2>
          <p className="t-body-lg">{profile.bio}</p>
          <dl className="kv-grid">
            <div className="kv-item">
              <dt>Gotra &amp; Matha</dt>
              <dd>
                {profile.gotra} • {profile.matha}
              </dd>
            </div>
            <div className="kv-item">
              <dt>Age &amp; Height</dt>
              <dd className="tabular-nums">
                {profile.age} yrs • {profile.height}
              </dd>
            </div>
            <div className="kv-item">
              <dt>Nakshatra &amp; Rashi</dt>
              <dd>{profile.nakshatraRashi}</dd>
            </div>
            <div className="kv-item">
              <dt>Education &amp; Role</dt>
              <dd>
                {profile.education}
                {profile.profession ? ` • ${profile.profession}` : ''}
              </dd>
            </div>
            <div className="kv-item">
              <dt>Current City</dt>
              <dd>
                {profile.city}
                {profile.familyOrigin ? ` (Origin: ${profile.familyOrigin})` : ''}
              </dd>
            </div>
            <div className="kv-item">
              <dt>Languages</dt>
              <dd>{profile.languagesSpoken || profile.motherTongue}</dd>
            </div>
            <div className="kv-item kv-full">
              <dt>Parents</dt>
              <dd>
                {profile.fatherName}
                {profile.fatherOccupation ? ` (${profile.fatherOccupation})` : ''}
                {profile.motherName
                  ? ` & ${profile.motherName}${profile.motherOccupation ? ` (${profile.motherOccupation})` : ''}`
                  : ''}
              </dd>
            </div>
          </dl>
        </section>

        <section className="card">
          <h2 className="t-headline-md">Contact Details</h2>
          {profile.canSeeContact ? (
            <>
              <div className="alert-banner alert-success">
                <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                  check_circle
                </span>
                <span className="t-label-md">Admin Approved Contact Sharing</span>
              </div>
              <div className="sub-box">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span className="t-label-sm muted">Verified Parent / Guardian Phone</span>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <a
                      href={`tel:${profile.contactPhone || ''}`}
                      className="t-mono primary-text tabular-nums"
                      style={{ textDecoration: 'none' }}
                    >
                      {profile.contactPhone}
                    </a>
                    {profile.contactPhone &&
                    buildWhatsAppUrl(
                      profile.contactPhone,
                      `Namaskara, we received your verified contact details on Madhwa Vivaha for ${profile.fullName} (${profile.id}) and would like to connect.`
                    ) ? (
                      <a
                        href={
                          buildWhatsAppUrl(
                            profile.contactPhone,
                            `Namaskara, we received your verified contact details on Madhwa Vivaha for ${profile.fullName} (${profile.id}) and would like to connect.`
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
                </div>
                <div className="divider-top" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="t-label-sm muted">Verified Residential Address</span>
                  <span className="t-body-lg">{profile.residentialAddress}</span>
                </div>
              </div>
            </>
          ) : profile.contactStatus === 'PENDING_ADMIN' ? (
            <div className="alert-banner alert-warning">
              <span className="material-symbols-outlined" style={{ fontSize: 22, marginTop: 2 }} aria-hidden="true">
                hourglass_top
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="t-label-lg">Pending Admin Approval</span>
                <p className="t-body-md">
                  Your request has been sent to the community admin. Once approved, the verified phone number and address will appear here.
                </p>
              </div>
            </div>
          ) : profile.contactStatus === 'HELD' ? (
            <div className="alert-banner alert-error">
              <span className="material-symbols-outlined" style={{ fontSize: 22, marginTop: 2 }} aria-hidden="true">
                pause_circle
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="t-label-lg">Held by Community Admin</span>
                <p className="t-body-md">Please contact the admin helpdesk if you need assistance with this request.</p>
              </div>
            </div>
          ) : (
            <>
              <div className="sub-box">
                <span className="t-label-md">Phone &amp; Address Protected</span>
                <p className="t-body-md muted">
                  To prevent abuse, verified phone numbers and home addresses are shared only after community admin approval.
                </p>
              </div>
              <button type="button" className="btn btn-primary btn-lg" onClick={requestContact}>
                <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                  verified_user
                </span>
                <span>Request Contact Details</span>
              </button>
            </>
          )}
        </section>

        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="material-symbols-outlined" style={{ fontSize: 20, color: 'var(--error)' }} aria-hidden="true">
                flag
              </span>
              <h2 className="t-title-md">Something looks wrong?</h2>
            </div>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                setReportSent(false);
                setReportOpen((v) => !v);
              }}
            >
              Report Profile
            </button>
          </div>

          {reportOpen ? (
            <div className="divider-top" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="t-body-md muted">Select a reason to notify the community admin:</span>
              {REPORT_REASONS.map((reason) => (
                <label key={reason} className="radio-option">
                  <input
                    type="radio"
                    name="detail-report-reason"
                    value={reason}
                    checked={reportReason === reason}
                    onChange={() => setReportReason(reason)}
                  />
                  <span className="t-body-md">{reason}</span>
                </label>
              ))}
              <button type="button" className="btn btn-primary btn-lg" onClick={submitDetailReport}>
                Send Report to Admin
              </button>
            </div>
          ) : null}

          {reportSent ? (
            <div className="alert-banner alert-success">
              <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                check_circle
              </span>
              <span className="t-body-md">Report sent to admin for verification.</span>
            </div>
          ) : null}
        </section>
      </main>

      <BottomNav />
    </div>
  );
}
