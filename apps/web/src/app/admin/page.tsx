'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { buildWhatsAppUrl } from '@madhwa/shared';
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

interface AdminInviteItem {
  id: string;
  token: string;
  inviteeName: string;
  inviteePhone: string | null;
  note: string;
  maxUses: number;
  usedCount: number;
  status: 'ACTIVE' | 'USED' | 'EXPIRED' | 'REVOKED';
  expiresAt: string;
  createdAt: string;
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

  const [tab, setTab] = useState<'registrations' | 'profiles' | 'contacts' | 'reports' | 'invites' | 'audit'>('registrations');
  const [pendingRegistrations, setPendingRegistrations] = useState<AdminRegistrationItem[]>([]);
  const [pendingProfiles, setPendingProfiles] = useState<ProfileDetail[]>([]);
  const [pendingContacts, setPendingContacts] = useState<AdminContactItem[]>([]);
  const [openReports, setOpenReports] = useState<AdminReportItem[]>([]);
  const [invites, setInvites] = useState<AdminInviteItem[]>([]);
  const [inviteeName, setInviteeName] = useState('');
  const [inviteePhone, setInviteePhone] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [inviteMaxUses, setInviteMaxUses] = useState('1');
  const [inviteDays, setInviteDays] = useState('7');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [latestCreatedInvite, setLatestCreatedInvite] = useState<AdminInviteItem | null>(null);
  const [analytics, setAnalytics] = useState<AdminAuditAnalytics | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [auditCategory, setAuditCategory] = useState('ALL');
  const [auditSearch, setAuditSearch] = useState('');
  const [notifyPrompt, setNotifyPrompt] = useState<{
    tab: 'registrations' | 'profiles' | 'contacts';
    title: string;
    whatsappUrl: string;
  } | null>(null);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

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

  const loadInvites = useCallback(async () => {
    if (!user || user.role !== 'ADMIN') return;
    try {
      const data = await apiFetch<{ invites: AdminInviteItem[] }>('/api/admin/invites');
      setInvites(data.invites);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to load invites.');
    }
  }, [user, showToast]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (user.role === 'ADMIN') {
      loadQueue();
      if (tab === 'audit') loadAudit();
      if (tab === 'invites') loadInvites();
    }
  }, [authLoading, user, router, tab, loadQueue, loadAudit, loadInvites]);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (inviteeName.trim().length < 2 || inviteBusy) return;
    setInviteBusy(true);
    try {
      const res = await apiFetch<{ invite: AdminInviteItem }>('/api/admin/invites', {
        method: 'POST',
        body: JSON.stringify({
          inviteeName: inviteeName.trim(),
          inviteePhone: inviteePhone.trim(),
          note: inviteNote.trim(),
          maxUses: Number(inviteMaxUses),
          expiresInDays: Number(inviteDays)
        })
      });
      setLatestCreatedInvite(res.invite);
      setInviteeName('');
      setInviteePhone('');
      setInviteNote('');
      showToast(`Created invite link for ${res.invite.inviteeName}`);
      await loadInvites();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create invite.');
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleRevokeInvite(id: string) {
    try {
      await apiFetch(`/api/admin/invites/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        body: '{}'
      });
      showToast('Invite link revoked.');
      await loadInvites();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke invite.');
    }
  }

  function inviteShareUrl(token: string) {
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/invite/${token}`;
    }
    return `/invite/${token}`;
  }

  function inviteWhatsAppHref(inv: AdminInviteItem) {
    const link = inviteShareUrl(inv.token);
    const msg = `Namaskara ${inv.inviteeName}, here is your personalized Madhwa Vivaha pilot link to submit a profile (valid up to ${inv.maxUses} ${inv.maxUses === 1 ? 'profile' : 'profiles'}): ${link}`;
    if (inv.inviteePhone) {
      return buildWhatsAppUrl(inv.inviteePhone, msg) || `https://wa.me/?text=${encodeURIComponent(msg)}`;
    }
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }

  async function handleRegistrationDecision(reg: AdminRegistrationItem, decision: 'APPROVE' | 'DECLINE') {
    try {
      const res = await apiFetch<{ counts: AdminCounts }>(
        `/api/admin/registrations/${encodeURIComponent(reg.id)}/decision`,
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
      const waMsg =
        decision === 'APPROVE'
          ? `Namaskara ${reg.name}, your Madhwa Vivaha membership is now approved! You can sign in anytime using your mobile number ${reg.phone}.`
          : `Namaskara ${reg.name}, regarding your Madhwa Vivaha sign-up request, please reach out to Community Admin (Ashwini) for details.`;
      const waUrl = buildWhatsAppUrl(reg.phone, waMsg);
      setNotifyPrompt(
        waUrl
          ? {
              tab: 'registrations',
              title:
                decision === 'APPROVE'
                  ? `Approved ${reg.name} — send WhatsApp welcome?`
                  : `Declined ${reg.name} — message on WhatsApp?`,
              whatsappUrl: waUrl
            }
          : null
      );
      await loadQueue();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Decision failed.');
    }
  }

  async function handleProfileDecision(p: ProfileDetail, decision: 'APPROVE' | 'DECLINE') {
    try {
      const res = await apiFetch<{ counts: AdminCounts }>(`/api/admin/profiles/${encodeURIComponent(p.id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision })
      });
      setAdminCounts(res.counts);
      showToast(decision === 'APPROVE' ? 'Profile verified and published!' : 'Profile declined.');
      if (p.contactPhone) {
        const waMsg =
          decision === 'APPROVE'
            ? `Namaskara, profile ${p.fullName} (${p.id}) has been verified and published on Madhwa Vivaha.`
            : `Namaskara, profile ${p.fullName} (${p.id}) needs updates before publishing on Madhwa Vivaha. Please edit and resubmit.`;
        const waUrl = buildWhatsAppUrl(p.contactPhone, waMsg);
        if (waUrl) {
          setNotifyPrompt({
            tab: 'profiles',
            title:
              decision === 'APPROVE'
                ? `Published ${p.fullName} (${p.id}) — notify family on WhatsApp?`
                : `Declined ${p.fullName} (${p.id}) — message family on WhatsApp?`,
            whatsappUrl: waUrl
          });
        }
      }
      await loadQueue();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Decision failed.');
    }
  }

  async function handleContactDecision(r: AdminContactItem, decision: 'APPROVE' | 'HOLD') {
    try {
      const res = await apiFetch<{ counts: AdminCounts }>(`/api/admin/contact-requests/${encodeURIComponent(r.id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision })
      });
      setAdminCounts(res.counts);
      showToast(decision === 'APPROVE' ? 'Contact details shared with requester!' : 'Request held for review.');
      if (decision === 'APPROVE') {
        const waUrl = buildWhatsAppUrl(
          r.requesterPhone,
          `Namaskara ${r.requesterName}, your contact request for ${r.targetProfileName} (${r.targetProfileId}) on Madhwa Vivaha is approved. Open the app to view the verified phone and address.`
        );
        if (waUrl) {
          setNotifyPrompt({
            tab: 'contacts',
            title: `Approved contact request for ${r.requesterName} — notify on WhatsApp?`,
            whatsappUrl: waUrl
          });
        }
      }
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

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPw.length < 8) {
      showToast('New password must be at least 8 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      showToast('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    try {
      await apiFetch('/api/admin/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw })
      });
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      showToast('Admin password updated successfully.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setPwBusy(false);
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
              To enter Admin view, sign in with your authorized Admin password at Admin Sign In (SMS OTP is disabled for admin accounts).
            </p>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={async () => {
                await logout();
                router.push('/admin/login');
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                admin_panel_settings
              </span>
              <span>Go to Admin Sign In</span>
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
            className={`seg-btn ${tab === 'invites' ? 'active' : ''}`}
            onClick={() => setTab('invites')}
          >
            Pilot Invites
          </button>
          <button
            type="button"
            role="tab"
            className={`seg-btn ${tab === 'audit' ? 'active' : ''}`}
            onClick={() => setTab('audit')}
          >
            Audit &amp; Analytics
          </button>
        </div>

        {notifyPrompt && notifyPrompt.tab === tab ? (
          <div className="alert-banner alert-success" style={{ flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="t-label-lg">{notifyPrompt.title}</span>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setNotifyPrompt(null)}
                aria-label="Dismiss notification prompt"
              >
                Dismiss
              </button>
            </div>
            <a
              href={notifyPrompt.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              onClick={() => setNotifyPrompt(null)}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                chat
              </span>
              <span>Send WhatsApp Notification</span>
            </a>
          </div>
        ) : null}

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
                    <span className="t-label-sm muted">Mobile Number (call or WhatsApp to verify)</span>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <a
                        href={`tel:${reg.phone}`}
                        className="t-mono primary-text tabular-nums"
                        style={{ textDecoration: 'none' }}
                      >
                        {reg.phone}
                      </a>
                      {buildWhatsAppUrl(
                        reg.phone,
                        `Namaskara ${reg.name}, this is Ashwini from Madhwa Vivaha. Thank you for signing up${reg.referredBy ? ` (referred by ${reg.referredBy})` : ''}. Could we have a brief call to verify your community details?`
                      ) ? (
                        <a
                          href={
                            buildWhatsAppUrl(
                              reg.phone,
                              `Namaskara ${reg.name}, this is Ashwini from Madhwa Vivaha. Thank you for signing up${reg.referredBy ? ` (referred by ${reg.referredBy})` : ''}. Could we have a brief call to verify your community details?`
                            )!
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-subtle btn-sm"
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                            chat
                          </span>
                          <span>WhatsApp</span>
                        </a>
                      ) : null}
                    </div>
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
                      onClick={() => handleRegistrationDecision(reg, 'APPROVE')}
                    >
                      Approve Member
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleRegistrationDecision(reg, 'DECLINE')}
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
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span className="t-body-md tabular-nums">Phone: {p.contactPhone}</span>
                      {p.contactPhone &&
                      buildWhatsAppUrl(
                        p.contactPhone,
                        `Namaskara, this is Ashwini from Madhwa Vivaha verifying profile ${p.fullName} (${p.id}).`
                      ) ? (
                        <a
                          href={
                            buildWhatsAppUrl(
                              p.contactPhone,
                              `Namaskara, this is Ashwini from Madhwa Vivaha verifying profile ${p.fullName} (${p.id}).`
                            )!
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-subtle btn-sm"
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                            chat
                          </span>
                          <span>WhatsApp</span>
                        </a>
                      ) : null}
                    </div>
                    <span className="t-body-md muted">Address: {p.residentialAddress}</span>
                  </div>
                  <div className="grid-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleProfileDecision(p, 'APPROVE')}
                    >
                      Approve &amp; Verify
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleProfileDecision(p, 'DECLINE')}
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
                  {buildWhatsAppUrl(
                    r.requesterPhone,
                    `Namaskara ${r.requesterName}, regarding your Madhwa Vivaha contact request for ${r.targetProfileName} (${r.targetProfileId})...`
                  ) ? (
                    <div>
                      <a
                        href={
                          buildWhatsAppUrl(
                            r.requesterPhone,
                            `Namaskara ${r.requesterName}, regarding your Madhwa Vivaha contact request for ${r.targetProfileName} (${r.targetProfileId})...`
                          )!
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-subtle btn-sm"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                          chat
                        </span>
                        <span>Message Requester on WhatsApp</span>
                      </a>
                    </div>
                  ) : null}
                  <div className="grid-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleContactDecision(r, 'APPROVE')}
                    >
                      Share Contact
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleContactDecision(r, 'HOLD')}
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

        {tab === 'invites' ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
                  add_link
                </span>
                <h2 className="t-title-lg">Create Personalized Pilot Invite</h2>
              </div>
              <p className="t-body-md muted">
                Generate a private submission link for a family to add their profile without OTP or browse access.
              </p>
              <form onSubmit={handleCreateInvite} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="field">
                  <span className="t-label-md">Invitee Name *</span>
                  <input
                    className="input"
                    type="text"
                    required
                    value={inviteeName}
                    onChange={(e) => setInviteeName(e.target.value)}
                    placeholder="e.g. Sri Venkatesh Kulkarni"
                  />
                </label>
                <label className="field">
                  <span className="t-label-md">Invitee Indian Mobile (Optional, for WhatsApp)</span>
                  <input
                    className="input input-mono tabular-nums"
                    type="tel"
                    inputMode="numeric"
                    value={inviteePhone}
                    onChange={(e) => setInviteePhone(e.target.value)}
                    placeholder="+91 98450 12345"
                  />
                </label>
                <label className="field">
                  <span className="t-label-md">Personal Note Shown on Form (Optional)</span>
                  <input
                    className="input"
                    type="text"
                    value={inviteNote}
                    onChange={(e) => setInviteNote(e.target.value)}
                    placeholder="e.g. For your daughter's profile"
                  />
                </label>
                <div className="grid-2">
                  <label className="field">
                    <span className="t-label-md">Max Profiles</span>
                    <select
                      className="select"
                      value={inviteMaxUses}
                      onChange={(e) => setInviteMaxUses(e.target.value)}
                    >
                      <option value="1">1 Profile (Single Use)</option>
                      <option value="2">2 Profiles</option>
                      <option value="3">3 Profiles</option>
                      <option value="5">5 Profiles</option>
                    </select>
                  </label>
                  <label className="field">
                    <span className="t-label-md">Expires In</span>
                    <select
                      className="select"
                      value={inviteDays}
                      onChange={(e) => setInviteDays(e.target.value)}
                    >
                      <option value="3">3 Days</option>
                      <option value="7">7 Days</option>
                      <option value="14">14 Days</option>
                      <option value="30">30 Days</option>
                    </select>
                  </label>
                </div>
                <button type="submit" className="btn btn-primary btn-lg" disabled={inviteBusy}>
                  {inviteBusy ? 'Creating…' : 'Generate Personalized Link'}
                </button>
              </form>
            </div>

            {latestCreatedInvite ? (
              <div className="alert-banner alert-success" style={{ flexDirection: 'column', gap: 10 }}>
                <span className="t-label-lg">
                  Link ready for {latestCreatedInvite.inviteeName}!
                </span>
                <span className="t-mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
                  {inviteShareUrl(latestCreatedInvite.token)}
                </span>
                <div className="grid-2">
                  <button
                    type="button"
                    className="btn btn-subtle"
                    onClick={() => {
                      const url = inviteShareUrl(latestCreatedInvite.token);
                      if (navigator.clipboard?.writeText) {
                        navigator.clipboard.writeText(url).catch(() => {});
                      }
                      showToast('Invite link copied!');
                    }}
                  >
                    Copy Link
                  </button>
                  <a
                    href={inviteWhatsAppHref(latestCreatedInvite)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary"
                  >
                    Send on WhatsApp
                  </a>
                </div>
              </div>
            ) : null}

            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <h2 className="t-title-lg">Issued Invite Links ({invites.length})</h2>
                <button type="button" className="btn btn-subtle btn-sm" onClick={loadInvites}>
                  Refresh
                </button>
              </div>
              {invites.length === 0 ? (
                <p className="t-body-md muted">No pilot invite links created yet.</p>
              ) : (
                invites.map((inv) => {
                  const active = inv.status === 'ACTIVE';
                  return (
                    <div key={inv.id} className="audit-row" style={{ gap: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span className="t-label-lg">{inv.inviteeName}</span>
                        <span
                          className={`badge ${
                            active
                              ? 'badge-success'
                              : inv.status === 'USED'
                                ? 'badge-tint'
                                : 'badge-error'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </div>
                      <div className="t-body-md muted tabular-nums">
                        {inv.inviteePhone ? `${inv.inviteePhone} • ` : ''}
                        Used {inv.usedCount}/{inv.maxUses} • Expires {formatTs(inv.expiresAt)}
                      </div>
                      {inv.note ? <div className="t-body-md">{inv.note}</div> : null}
                      {active ? (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-subtle btn-sm"
                            onClick={() => {
                              const url = inviteShareUrl(inv.token);
                              if (navigator.clipboard?.writeText) {
                                navigator.clipboard.writeText(url).catch(() => {});
                              }
                              showToast('Invite link copied!');
                            }}
                          >
                            Copy Link
                          </button>
                          <a
                            href={inviteWhatsAppHref(inv)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            WhatsApp
                          </a>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleRevokeInvite(inv.id)}
                          >
                            Revoke
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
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

            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
                  shield_lock
                </span>
                <h2 className="t-title-lg">Change Admin Password</h2>
              </div>
              <p className="t-body-md muted">
                Rotate your administrator password here anytime. Changing it revokes any other active admin sessions.
              </p>
              <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="field">
                  <span className="t-label-md">Current Password *</span>
                  <input
                    className="input"
                    type="password"
                    required
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="t-label-md">New Password (min 8 characters) *</span>
                  <input
                    className="input"
                    type="password"
                    required
                    minLength={8}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="t-label-md">Confirm New Password *</span>
                  <input
                    className="input"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                  />
                </label>
                <button type="submit" className="btn btn-primary" disabled={pwBusy}>
                  {pwBusy ? 'Updating…' : 'Update Admin Password'}
                </button>
              </form>
            </div>
          </section>
        ) : null}

      </main>

      <BottomNav />
    </div>
  );
}
