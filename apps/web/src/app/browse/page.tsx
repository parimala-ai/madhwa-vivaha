'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GOTRAS, MATHAS, REPORT_REASONS } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type ProfileSummary } from '@/lib/api';
import { useApp } from '@/lib/context';
import { BottomNav, SignOutButton, ThemeToggleButton } from '@/components/Shell';

export default function BrowsePage() {
  const router = useRouter();
  const { user, authLoading, setAdminCounts, showToast } = useApp();

  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [quickFilter, setQuickFilter] = useState<'all' | 'bengaluru' | 'uttaradi' | 'age24_27'>('all');
  const [search, setSearch] = useState('');
  const [gender, setGender] = useState('All');
  const [gotra, setGotra] = useState('Any Gotra');
  const [matha, setMatha] = useState('Any Matha');
  const [ageRange, setAgeRange] = useState('22-32');
  const [education, setEducation] = useState('Any Degree');

  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(null);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportSent, setReportSent] = useState(false);

  const loadProfiles = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (quickFilter === 'bengaluru') p.set('city', 'Bengaluru');
      if (quickFilter === 'uttaradi') p.set('matha', 'Uttaradi Matha');
      if (quickFilter === 'age24_27') {
        p.set('minAge', '24');
        p.set('maxAge', '27');
      }
      if (gotra !== 'Any Gotra') p.set('gotra', gotra);
      if (matha !== 'Any Matha') p.set('matha', matha);
      if (education !== 'Any Degree') p.set('education', education);
      if (gender !== 'All') p.set('gender', gender);
      if (quickFilter !== 'age24_27' && ageRange !== '22-32') {
        const [mn, mx] = ageRange.split('-');
        if (mn) p.set('minAge', mn);
        if (mx) p.set('maxAge', mx);
      }
      if (search.trim()) p.set('search', search.trim());

      const qs = p.toString();
      const data = await apiFetch<{ profiles: ProfileSummary[]; adminCounts: AdminCounts }>(
        `/api/profiles${qs ? `?${qs}` : ''}`
      );
      setProfiles(data.profiles);
      setAdminCounts(data.adminCounts);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to load profiles.');
    } finally {
      setLoading(false);
    }
  }, [quickFilter, gotra, matha, education, gender, ageRange, search, setAdminCounts, showToast]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    loadProfiles();
  }, [authLoading, user, router, loadProfiles]);

  function resetAll() {
    setQuickFilter('all');
    setSearch('');
    setGender('All');
    setGotra('Any Gotra');
    setMatha('Any Matha');
    setAgeRange('22-32');
    setEducation('Any Degree');
  }

  async function submitReport() {
    if (!reportTarget) return;
    try {
      const res = await apiFetch<{ adminCounts: AdminCounts }>('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ profileId: reportTarget.id, reason: reportReason })
      });
      setAdminCounts(res.adminCounts);
      setReportSent(true);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to send report.');
    }
  }

  const countText = `${profiles.length} ${profiles.length === 1 ? 'Verified Profile' : 'Verified Profiles'}`;

  return (
    <div className="app-shell with-nav">
      <header className="top-header">
        <div className="header-left">
          <span className="material-symbols-outlined primary-text" style={{ fontSize: 20 }} aria-hidden="true">
            temple_hindu
          </span>
          <h1 className="header-brand-title">Madhwa Vivaha</h1>
        </div>
        <div className="header-actions">
          <ThemeToggleButton />
          <Link href="/about" className="btn-icon" aria-label="About Us & Admin Contact" title="About Us">
            <span className="material-symbols-outlined" style={{ fontSize: 19 }} aria-hidden="true">
              info
            </span>
          </Link>
          <button
            id="open-filter-btn"
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={`chip ${filtersOpen ? 'active' : 'chip-tint'}`}
            style={{ minHeight: 38, padding: '4px 10px', gap: 4 }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 17 }} aria-hidden="true">
              tune
            </span>
            <span>Filters</span>
          </button>
          <SignOutButton />
        </div>
      </header>

      <main className="main-content">
        <section aria-label="Quick filters" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span id="result-count" className="t-label-md primary-text tabular-nums">
              {countText}
            </span>
            <Link
              href="/add"
              id="open-add-btn"
              className="chip chip-tint"
              style={{ minHeight: 38, padding: '4px 12px', textDecoration: 'none' }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 17 }} aria-hidden="true">
                person_add
              </span>
              <span>Add Profile</span>
            </Link>
          </div>
          <div className="chip-row">
            <button
              type="button"
              onClick={() => setQuickFilter('all')}
              className={`chip ${quickFilter === 'all' ? 'active' : ''}`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter('bengaluru')}
              className={`chip ${quickFilter === 'bengaluru' ? 'active' : ''}`}
            >
              Bengaluru
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter('uttaradi')}
              className={`chip ${quickFilter === 'uttaradi' ? 'active' : ''}`}
            >
              Uttaradi Matha
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter('age24_27')}
              className={`chip ${quickFilter === 'age24_27' ? 'active' : ''}`}
            >
              Age 24–27
            </button>
          </div>
        </section>

        {filtersOpen ? (
          <section className="sub-box" style={{ border: '1px solid var(--outline-variant)', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 className="t-title-md">Refine Search</h2>
              <button type="button" className="btn btn-subtle btn-sm" onClick={resetAll}>
                Reset
              </button>
            </div>
            <label className="field">
              <span className="t-label-sm muted">Search Name, City or Hometown</span>
              <input
                className="input"
                style={{ minHeight: 46 }}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="e.g. Bengaluru, Dharwad, Kulkarni"
              />
            </label>
            <div className="grid-2">
              <label className="field">
                <span className="t-label-sm muted">Looking For</span>
                <select className="select" value={gender} onChange={(e) => setGender(e.target.value)}>
                  <option value="All">All</option>
                  <option value="Bride">Bride</option>
                  <option value="Groom">Groom</option>
                </select>
              </label>
              <label className="field">
                <span className="t-label-sm muted">Gotra</span>
                <select id="filter-gotra" className="select" value={gotra} onChange={(e) => setGotra(e.target.value)}>
                  <option value="Any Gotra">Any Gotra</option>
                  {GOTRAS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="t-label-sm muted">Matha</span>
                <select className="select" value={matha} onChange={(e) => setMatha(e.target.value)}>
                  <option value="Any Matha">Any Matha</option>
                  {MATHAS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="t-label-sm muted">Age Range</span>
                <select className="select" value={ageRange} onChange={(e) => setAgeRange(e.target.value)}>
                  <option value="22-32">22 – 32 yrs</option>
                  <option value="24-27">24 – 27 yrs</option>
                  <option value="28-35">28 – 35 yrs</option>
                </select>
              </label>
              <label className="field kv-full">
                <span className="t-label-sm muted">Education</span>
                <select className="select" value={education} onChange={(e) => setEducation(e.target.value)}>
                  <option value="Any Degree">Any Degree</option>
                  <option value="B.E. / M.Tech">B.E. / M.Tech</option>
                  <option value="CA / MBA">CA / MBA</option>
                  <option value="MBBS / MD">MBBS / MD</option>
                </select>
              </label>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => {
                setFiltersOpen(false);
                loadProfiles();
              }}
            >
              Done
            </button>
          </section>
        ) : null}

        <section aria-label="Verified profiles" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {loading ? (
            <div className="card" style={{ alignItems: 'center', padding: 32 }}>
              <p className="t-body-md muted">Loading verified profiles…</p>
            </div>
          ) : profiles.length === 0 ? (
            <div className="card" style={{ alignItems: 'center', textAlign: 'center', padding: '32px 20px' }}>
              <span className="material-symbols-outlined muted" style={{ fontSize: 36 }} aria-hidden="true">
                search_off
              </span>
              <h2 className="t-title-lg">No matching profiles</h2>
              <p className="t-body-md muted">Try clearing a filter chip or expanding your age range.</p>
              <button type="button" className="btn btn-secondary" onClick={resetAll}>
                Show All Verified Profiles
              </button>
            </div>
          ) : (
            profiles.map((p, idx) => (
              <article key={p.id} className="card card-compact">
                <div className="profile-row">
                  <img
                    src={p.photos[0] || ''}
                    alt={`Portrait of ${p.fullName}`}
                    className="profile-thumb"
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: 1 }}>
                    <span className="badge badge-success">
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                        verified
                      </span>
                      <span className="tabular-nums">Verified • {p.photoCount} Photos</span>
                    </span>
                    <h2 className="t-title-lg tabular-nums">
                      {p.fullName}, {p.age}
                    </h2>
                    <p className="t-body-md muted">
                      {p.gotra} Gotra • {p.matha}
                    </p>
                    <p className="t-body-md">
                      {p.education}, {p.city}
                      {p.familyOrigin ? ` • Family: ${p.familyOrigin}` : ''}
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Link
                    href={`/profile/${encodeURIComponent(p.id)}`}
                    className={`btn ${idx === 0 ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ flex: 1 }}
                  >
                    View Full Profile
                  </Link>
                  <button
                    type="button"
                    className="btn btn-subtle"
                    onClick={() => {
                      setReportTarget({ id: p.id, name: p.fullName });
                      setReportReason(REPORT_REASONS[0]);
                      setReportSent(false);
                    }}
                    aria-label={`Report ${p.fullName}`}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                      flag
                    </span>
                    <span>Report</span>
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      </main>

      {reportTarget ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
          <div className="modal-sheet">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 id="report-modal-title" className="t-headline-md">
                Report to Admin
              </h2>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close"
                onClick={() => setReportTarget(null)}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            <p className="t-body-md muted">Report {reportTarget.name} to community admin:</p>
            {reportSent ? (
              <div className="alert-banner alert-success">
                <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                  check_circle
                </span>
                <span className="t-body-md">Report sent. Community admin will review this profile.</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {REPORT_REASONS.map((reason) => (
                  <label key={reason} className="radio-option">
                    <input
                      type="radio"
                      name="modal-report-reason"
                      value={reason}
                      checked={reportReason === reason}
                      onChange={() => setReportReason(reason)}
                    />
                    <span className="t-body-md">{reason}</span>
                  </label>
                ))}
                <button type="button" className="btn btn-primary btn-lg" onClick={submitReport} style={{ marginTop: 4 }}>
                  Send Report to Admin
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <BottomNav />
    </div>
  );
}
