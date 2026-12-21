'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  apiFetch,
  type AdminAuditAnalytics,
  type AdminCounts,
  type AuditEvent,
  type ProfileDetail
} from '@/lib/api';
import { useApp } from '@/lib/context';
import { BottomNav, SignOutButton, ThemeToggleButton } from '@/components/Shell';

interface AdminRegistrationItem {
  id: string;
  name: string;
  phone: string;
  referredBy: string;
  status: string;
  createdAt: string;
}

interface AdminContactItem {
  id: string;
  requesterName: string;
  requesterPhone: string;
  requesterRelation: string;
  targetProfileId: string;
  targetProfileName: string;
  note: string;
}

interface AdminReportItem {
  id: string;
  profileId: string;
  profileName: string;
  reporterName: string;
  reason: string;
}

function formatTs(iso: string | null) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export default function AdminPage() {
  const router = useRouter();
  const { user, authLoading, adminCounts, setAdminCounts, logout, showToast } = useApp();

  const [tab, setTab] = useState<'registrations' | 'profiles' | 'contacts' | 'reports' | 'audit'>('registrations');
  const [pendingRegistrations, setPendingRegistrations] = useState<AdminRegistrationItem[]>([]);
  const [pendingProfiles, setPendingProfiles] = useState<ProfileDetail[]>([]);
  const [pendingContacts, setPendingContacts] = useState<AdminContactItem[]>([]);
  const [openReports, setOpenReports] = useState<AdminReportItem[]>([]);
  const [analytics, setAnalytics] = useState<AdminAuditAnalytics | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [auditCategory, setAuditCategory] = useState('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  const loadQueue = useCallback(async () => {
    if (!user || user.role !== 'ADMIN') return;
    try {
      const data = await apiFetch<{
        pendingRegistrations: AdminRegistrationItem[];
        pendingProfiles: ProfileDetail[];
        pendingContacts: AdminContactItem[];
        openReports: AdminReportItem[];
        counts: AdminCounts;
      }>('/api/admin/queue');
      setPendingRegistrations(data.pendingRegistrations);
      setPendingProfiles(data.pendingProfiles);
      setPendingContacts(data.pendingContacts);
      setOpenReports(data.openReports);
      setAdminCounts(data.counts);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to load admin queue.');
    }
  }, [user, setAdminCounts, showToast]);

  const loadAudit = useCallback(async () => {
    if (!user || user.role !== 'ADMIN') return;
    try {
      const p = new URLSearchParams();
      if (auditCategory !== 'ALL') p.set('category', auditCategory);
      if (auditSearch.trim()) p.set('search', auditSearch.trim());
      const qs = p.toString();
      const data = await apiFetch<{
        analytics: AdminAuditAnalytics;
        events: AuditEvent[];
        counts: AdminCounts;
      }>(`/api/admin/audit${qs ? `?${qs}` : ''}`);
      setAnalytics(data.analytics);
      setEvents(data.events);
      setAdminCounts(data.counts);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to load audit log.');
    }
  }, [user, auditCategory, auditSearch, setAdminCounts, showToast]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (user.role === 'ADMIN') {
      loadQueue();
      if (tab === 'audit') loadAudit();
    }
  }, [authLoading, user, router, tab, loadQueue, loadAudit]);

  async function handleRegistrationDecision(id: string, decision: 'APPROVE' | 'DECLINE') {
    try {
      const res = await apiFetch<{ counts: AdminCounts }>(
        `/api/admin/registrations/${encodeURIComponent(id)}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({ decision })
        }
      );
      setAdminCounts(res.counts);
      showToast(
        decision === 'APPROVE'
          ? 'Member approved! They can now sign in with OTP.'
          : 'Sign-up request declined.'
      );
      await loadQueue();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Decision failed.');
    }
  }

  async function handleProfileDecision(code: string, decision: 'APPROVE' | 'DECLINE') {
    try {
      const res = await apiFetch<{ counts: AdminCounts }>(`/api/admin/profiles/${encodeURIComponent(code)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision })
      });
      setAdminCounts(res.counts);
      showToast(decision === 'APPROVE' ? 'Profile verified and published!' : 'Profile declined.');
      await loadQueue();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Decision failed.');
    }
  }

  async function handleContactDecision(id: string, decision: 'APPROVE' | 'HOLD') {
    try {
      const res = await apiFetch<{ counts: AdminCounts }>(`/api/admin/contact-requests/${encodeURIComponent(id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision })
      });
      setAdminCounts(res.counts);
      showToast(decision === 'APPROVE' ? 'Contact details shared with requester!' : 'Request held for review.');
      await loadQueue();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Decision failed.');
    }
  }

  async function handleReportResolve(id: string, action: 'DISMISS' | 'SUSPEND_PROFILE') {
    try {
      const res = await apiFetch<{ counts: AdminCounts }>(`/api/admin/reports/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ action })
      });
      setAdminCounts(res.counts);
      showToast(action === 'SUSPEND_PROFILE' ? 'Profile suspended from listing.' : 'Report dismissed.');
      await loadQueue();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to resolve report.');
    }
  }

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="app-shell with-nav">
        <header className="top-header">
          <div className="header-left">
            <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
              admin_panel_settings
            </span>
            <h1 className="header-brand-title">Admin Approval</h1>
          </div>
          <ThemeToggleButton />
        </header>
        <main className="main-content">
          <section className="card">
            <span className="badge badge-warning">
              <span className="material-symbols-outlined" style={{ fontSize: 15 }} aria-hidden="true">
                lock
              </span>
              <span>Admin Authorization Required</span>
            </span>
            <h2 className="t-title-lg">Moderation &amp; Anti-Abuse Gate</h2>
            <p className="t-body-md muted">
              Only verified community admins can approve new profiles, unlock contact sharing, or view login audit &amp; analytics.
              You are currently signed in as <strong>{user?.name || 'Member'}</strong>.
            </p>
            <p className="t-body-md muted">
              To enter Admin view, sign out and log in with an authorized Admin mobile number via SMS OTP.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={async () => {
                await logout();
                router.push('/login');
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                logout
              </span>
              <span>Sign Out to Log In as Admin</span>
            </button>
          </section>
        </main>
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="app-shell with-nav">
      <header className="top-header">
        <div className="header-left">
          <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
            admin_panel_settings
          </span>
          <h1 className="header-brand-title">Admin Console</h1>
        </div>
        <div className="header-actions">
          <ThemeToggleButton />
          <span className="badge badge-secondary tabular-nums">{adminCounts.totalPending} Pending</span>
          <SignOutButton label="Sign Out" />
        </div>
      </header>

      <main className="main-content">
        <div role="tablist" className="segmented-2x2">
          <button
            type="button"
            role="tab"
            className={`seg-btn ${tab === 'registrations' ? 'active' : ''}`}
            onClick={() => setTab('registrations')}
          >
            Sign-Ups ({pendingRegistrations.length})
          </button>
          <button
            type="button"
            role="tab"
            className={`seg-btn ${tab === 'profiles' ? 'active' : ''}`}
            onClick={() => setTab('profiles')}
          >
            Profiles ({pendingProfiles.length})
          </button>
          <button
            type="button"
            role="tab"
            className={`seg-btn ${tab === 'contacts' ? 'active' : ''}`}
            onClick={() => setTab('contacts')}
          >
            Contacts ({pendingContacts.length})
          </button>
          <button
            type="button"
            role="tab"
            className={`seg-btn ${tab === 'reports' ? 'active' : ''}`}
            onClick={() => setTab('reports')}
          >
            Reports ({openReports.length})
          </button>
          <button
            type="button"
            role="tab"
            style={{ gridColumn: '1 / -1' }}
            className={`seg-btn ${tab === 'audit' ? 'active' : ''}`}
            onClick={() => setTab('audit')}
          >
            Audit &amp; Analytics
          </button>
        </div>

        {tab === 'registrations' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {pendingRegistrations.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
                <span className="material-symbols-outlined primary-text" style={{ fontSize: 32, margin: '0 auto' }} aria-hidden="true">
                  how_to_reg
                </span>
                <h2 className="t-title-lg">All sign-up requests reviewed</h2>
                <p className="t-body-md muted">No pending membership requests right now.</p>
              </div>
            ) : (
              pendingRegistrations.map((reg) => (
                <article key={reg.id} className="card">
                  <span className="badge badge-warning">
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                      person_add
                    </span>
                    <span>New Membership Verification</span>
                  </span>
                  <h2 className="t-title-lg">{reg.name}</h2>
                  <div className="sub-box">
                    <span className="t-label-sm muted">Mobile Number (tap to call &amp; verify)</span>
                    <a
                      href={`tel:${reg.phone}`}
                      className="t-mono primary-text tabular-nums"
                      style={{ textDecoration: 'none' }}
                    >
                      {reg.phone}
                    </a>
                    <span className="t-body-md muted">
                      Referred by: <strong>{reg.referredBy || 'Not provided'}</strong>
                    </span>
                    <span className="t-label-sm muted tabular-nums">
                      Requested: {formatTs(reg.createdAt)}
                    </span>
                  </div>
                  <div className="grid-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleRegistrationDecision(reg.id, 'APPROVE')}
                    >
                      Approve Member
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleRegistrationDecision(reg.id, 'DECLINE')}
                    >
                      Decline
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        ) : null}

        {tab === 'profiles' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {pendingProfiles.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
                <span className="material-symbols-outlined primary-text" style={{ fontSize: 32, margin: '0 auto' }} aria-hidden="true">
                  task_alt
                </span>
                <h2 className="t-title-lg">All new profiles reviewed</h2>
                <p className="t-body-md muted">No pending profile submissions in the queue.</p>
              </div>
            ) : (
              pendingProfiles.map((p) => (
                <article key={p.id} className="card">
                  <div className="profile-row">
                    {p.photos[0] ? <img src={p.photos[0]} alt={p.fullName} className="admin-thumb" /> : null}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: 1 }}>
                      <span className="badge badge-warning">
                        <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                          hourglass_top
                        </span>
                        <span>Needs Verification</span>
                      </span>
                      <h2 className="t-title-lg tabular-nums">
                        {p.fullName}, {p.age}
                      </h2>
                      <p className="t-body-md muted">
                        {p.gotra} Gotra • {p.matha} • {p.photoCount} Photos
                      </p>
                    </div>
                  </div>
                  <p className="t-body-md">{p.bio}</p>
                  <div className="sub-box">
                    <span className="t-body-md tabular-nums">Phone: {p.contactPhone}</span>
                    <span className="t-body-md muted">Address: {p.residentialAddress}</span>
                  </div>
                  <div className="grid-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleProfileDecision(p.id, 'APPROVE')}
                    >
                      Approve &amp; Verify
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleProfileDecision(p.id, 'DECLINE')}
                    >
                      Decline
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        ) : null}

        {tab === 'contacts' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {pendingContacts.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
                <span className="material-symbols-outlined primary-text" style={{ fontSize: 32, margin: '0 auto' }} aria-hidden="true">
                  task_alt
                </span>
                <h2 className="t-title-lg">All contact requests reviewed</h2>
                <p className="t-body-md muted">No pending contact-sharing requests right now.</p>
              </div>
            ) : (
              pendingContacts.map((r) => (
                <article key={r.id} className="card">
                  <span className="badge badge-warning">
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                      contact_phone
                    </span>
                    <span>Contact Share Request</span>
                  </span>
                  <h2 className="t-title-lg">
                    {r.requesterName} → {r.targetProfileName}
                  </h2>
                  <p className="t-body-md muted">
                    Requester: {r.requesterRelation} ({r.requesterPhone})
                  </p>
                  {r.note ? <p className="t-body-md">{r.note}</p> : null}
                  <div className="grid-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleContactDecision(r.id, 'APPROVE')}
                    >
                      Share Contact
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleContactDecision(r.id, 'HOLD')}
                    >
                      Hold
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        ) : null}

        {tab === 'reports' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {openReports.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
                <span className="material-symbols-outlined primary-text" style={{ fontSize: 32, margin: '0 auto' }} aria-hidden="true">
                  verified_user
                </span>
                <h2 className="t-title-lg">No open abuse reports</h2>
                <p className="t-body-md muted">Reported profiles appear here for admin investigation.</p>
              </div>
            ) : (
              openReports.map((rep) => (
                <article key={rep.id} className="card">
                  <span className="badge badge-error">
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                      flag
                    </span>
                    <span>Reported Profile</span>
                  </span>
                  <h2 className="t-title-lg">
                    {rep.profileName} ({rep.profileId})
                  </h2>
                  <p className="t-body-md">
                    Reason: <strong>{rep.reason}</strong>
                  </p>
                  <p className="t-body-md muted">Reported by: {rep.reporterName}</p>
                  <div className="grid-2">
                    <button
                      type="button"
                      className="btn btn-subtle"
                      onClick={() => handleReportResolve(rep.id, 'DISMISS')}
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleReportResolve(rep.id, 'SUSPEND_PROFILE')}
                    >
                      Suspend Profile
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        ) : null}

        {tab === 'audit' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {analytics ? (
              <>
                <div className="stat-grid">
                  <div className="stat-card">
                    <span className="t-label-sm muted">Registered Users</span>
                    <span className="stat-value tabular-nums">{analytics.totalUsers}</span>
                    <span className="t-label-sm muted tabular-nums">{analytics.uniqueLoggedInUsers} active logged-in</span>
                  </div>
                  <div className="stat-card">
                    <span className="t-label-sm muted">Total Logins</span>
                    <span className="stat-value tabular-nums">{analytics.totalLogins}</span>
                    <span className="t-label-sm muted tabular-nums">{analytics.totalAuditEvents} audit events</span>
                  </div>
                  <div className="stat-card">
                    <span className="t-label-sm muted">Profile Views</span>
                    <span className="stat-value tabular-nums">{analytics.totalProfileViews}</span>
                    <span className="t-label-sm muted tabular-nums">{analytics.approvedProfilesCount} live profiles</span>
                  </div>
                  <div className="stat-card">
                    <span className="t-label-sm muted">Contacts Shared</span>
                    <span className="stat-value tabular-nums">
                      {analytics.approvedContactsCount} / {analytics.totalContactRequests}
                    </span>
                    <span className="t-label-sm muted tabular-nums">{analytics.pendingContactsCount} awaiting</span>
                  </div>
                </div>

                <div className="card">
                  <h2 className="t-title-lg">Most Viewed Profiles</h2>
                  {analytics.topViewedProfiles.length === 0 ? (
                    <p className="t-body-md muted">No profile views recorded yet.</p>
                  ) : (
                    analytics.topViewedProfiles.map((tv) => (
                      <div
                        key={tv.profileId}
                        className="audit-row"
                        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                      >
                        <div>
                          <div className="t-label-lg">{tv.profileName}</div>
                          <div className="t-label-sm muted">{tv.profileId}</div>
                        </div>
                        <span className="badge badge-tint tabular-nums">
                          {tv.views} {tv.views === 1 ? 'view' : 'views'}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="card">
                  <h2 className="t-title-lg">Member Login Activity</h2>
                  {analytics.userSummaries.map((us) => (
                    <div key={us.id} className="audit-row">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span className="t-label-lg">{us.name}</span>
                        <span className={`badge ${us.role === 'ADMIN' ? 'badge-secondary' : 'badge-tint'}`}>
                          {us.role}
                        </span>
                      </div>
                      <div className="t-body-md muted tabular-nums">{us.phone}</div>
                      <div className="t-label-sm muted tabular-nums">
                        Logins: {us.loginCount} • Actions: {us.actionCount} • Last Login: {formatTs(us.lastLoginAt)}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="card">
                <p className="t-body-md muted">Loading analytics…</p>
              </div>
            )}

            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <h2 className="t-title-lg">Audit Trail</h2>
                <button type="button" className="btn btn-subtle btn-sm" onClick={loadAudit}>
                  Refresh
                </button>
              </div>
              <div className="grid-2">
                <select
                  className="select"
                  value={auditCategory}
                  onChange={(e) => setAuditCategory(e.target.value)}
                >
                  <option value="ALL">All Events</option>
                  <option value="AUTH">Logins &amp; Auth</option>
                  <option value="VIEWS">Views &amp; Filters</option>
                  <option value="CONTACTS">Contact Requests</option>
                  <option value="PROFILES">Profile Submissions</option>
                  <option value="ADMIN">Admin &amp; Reports</option>
                </select>
                <input
                  className="input"
                  style={{ minHeight: 46 }}
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search user/phone"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {events.length === 0 ? (
                  <p className="t-body-md muted">No matching audit events.</p>
                ) : (
                  events.map((ev) => (
                    <div key={ev.id} className="audit-row">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span className="badge badge-tint">{ev.action}</span>
                        <span className="t-label-sm muted tabular-nums">{formatTs(ev.timestamp)}</span>
                      </div>
                      <div className="t-body-md">{ev.details}</div>
                      <div className="t-label-sm muted tabular-nums">
                        {ev.userName} • {ev.userPhone || 'N/A'}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        ) : null}

      </main>

      <BottomNav />
    </div>
  );
}
