(function () {
  'use strict';

  const STORAGE_TOKEN = 'mv_session_token';
  const STORAGE_THEME = 'mv_theme';

  const GOTRAS = [
    'Atri',
    'Bharadwaja',
    'Gautama',
    'Jamadagni',
    'Kashyapa',
    'Vasishta',
    'Vishwamitra'
  ].sort((a, b) => a.localeCompare(b));

  const MOTHER_TONGUES = [
    'Hindi',
    'Kannada',
    'Marathi',
    'Tamil',
    'Telugu',
    'Tulu'
  ].sort((a, b) => a.localeCompare(b));

  const state = {
    token: localStorage.getItem(STORAGE_TOKEN) || '',
    user: null,
    theme: localStorage.getItem(STORAGE_THEME) || 'dark',
    screen: 'login', // login | browse | detail | requests | admin | add | about
    loginStep: 'phone', // phone | otp
    loginPhone: '',
    loginDemoCode: '',
    loginIsNewUser: false,
    loginName: '',
    profiles: [],
    selectedProfile: null,
    photoIndex: 0,
    filtersOpen: false,
    quickFilter: 'all',
    filters: {
      gotra: 'Any Gotra',
      matha: 'Any Matha',
      ageRange: '22-32',
      education: 'Any Degree',
      gender: 'All',
      search: ''
    },
    myRequests: [],
    mySubmittedProfiles: [],
    adminTab: 'profiles', // profiles | contacts | reports | audit
    adminQueue: {
      pendingProfiles: [],
      pendingContacts: [],
      openReports: []
    },
    adminAudit: {
      analytics: null,
      events: [],
      category: 'ALL',
      search: ''
    },
    adminCounts: {
      pendingProfiles: 0,
      pendingContacts: 0,
      openReports: 0,
      totalPending: 0
    },
    reportModal: {
      open: false,
      profileId: '',
      profileName: '',
      sent: false
    },
    detailReportOpen: false,
    detailReportSent: false,
    addForm: {
      photos: [],
      submittedProfile: null,
      uploading: false
    }
  };

  const appEl = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  function isValidIndianPhone(raw) {
    const cleaned = String(raw || '').trim().replace(/[\s\-()]/g, '');
    return /^(?:\+?91|0)?[6-9]\d{9}$/.test(cleaned);
  }

  function formatTimestamp(iso) {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return iso;
    }
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem(STORAGE_THEME, state.theme);
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2800);
  }

  async function api(path, options = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    if (state.token) {
      headers['X-Session-Token'] = state.token;
    }
    const res = await fetch(path, Object.assign({}, options, { headers }));
    let data = {};
    try {
      data = await res.json();
    } catch (_) {
      data = {};
    }
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed');
      err.status = res.status;
      throw err;
    }
    if (data.adminCounts) {
      state.adminCounts = data.adminCounts;
    } else if (data.counts) {
      state.adminCounts = data.counts;
    }
    return data;
  }

  function buildProfileQuery() {
    const p = new URLSearchParams();
    if (state.quickFilter === 'bengaluru') p.set('city', 'Bengaluru');
    if (state.quickFilter === 'uttaradi') p.set('matha', 'Uttaradi Matha');
    if (state.quickFilter === 'age24_27') {
      p.set('minAge', '24');
      p.set('maxAge', '27');
    }
    if (state.filters.gotra !== 'Any Gotra') p.set('gotra', state.filters.gotra);
    if (state.filters.matha !== 'Any Matha') p.set('matha', state.filters.matha);
    if (state.filters.education !== 'Any Degree') p.set('education', state.filters.education);
    if (state.filters.gender !== 'All') p.set('gender', state.filters.gender);
    if (state.quickFilter !== 'age24_27' && state.filters.ageRange !== '22-32') {
      const [mn, mx] = state.filters.ageRange.split('-');
      if (mn) p.set('minAge', mn);
      if (mx) p.set('maxAge', mx);
    }
    if (state.filters.search.trim()) p.set('search', state.filters.search.trim());
    return p.toString();
  }

  async function loadBrowseProfiles() {
    const q = buildProfileQuery();
    const data = await api('/api/profiles' + (q ? '?' + q : ''));
    state.profiles = Array.isArray(data.profiles) ? data.profiles : [];
  }

  async function openProfileDetail(profileId) {
    const data = await api('/api/profiles/' + encodeURIComponent(profileId));
    state.selectedProfile = data.profile;
    state.photoIndex = 0;
    state.detailReportOpen = false;
    state.detailReportSent = false;
    state.screen = 'detail';
    render();
    window.scrollTo(0, 0);
  }

  async function loadMyRequests() {
    const data = await api('/api/my-requests');
    state.myRequests = Array.isArray(data.contactRequests) ? data.contactRequests : [];
    state.mySubmittedProfiles = Array.isArray(data.submittedProfiles) ? data.submittedProfiles : [];
  }

  async function loadAdminQueue() {
    if (!state.user || state.user.role !== 'admin') return;
    const data = await api('/api/admin/queue');
    state.adminQueue = {
      pendingProfiles: Array.isArray(data.pendingProfiles) ? data.pendingProfiles : [],
      pendingContacts: Array.isArray(data.pendingContacts) ? data.pendingContacts : [],
      openReports: Array.isArray(data.openReports) ? data.openReports : []
    };
  }

  async function loadAdminAudit() {
    if (!state.user || state.user.role !== 'admin') return;
    const p = new URLSearchParams();
    if (state.adminAudit.category && state.adminAudit.category !== 'ALL') {
      p.set('category', state.adminAudit.category);
    }
    if (state.adminAudit.search && state.adminAudit.search.trim()) {
      p.set('search', state.adminAudit.search.trim());
    }
    const q = p.toString();
    const data = await api('/api/admin/audit' + (q ? '?' + q : ''));
    state.adminAudit.analytics = data.analytics || null;
    state.adminAudit.events = Array.isArray(data.events) ? data.events : [];
  }

  async function performLogout() {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) {}
    state.token = '';
    state.user = null;
    state.loginStep = 'phone';
    state.loginPhone = '';
    state.loginDemoCode = '';
    state.loginIsNewUser = false;
    state.loginName = '';
    localStorage.removeItem(STORAGE_TOKEN);
    state.screen = 'login';
    render();
  }

  async function navigate(screen) {
    state.screen = screen;
    try {
      if (screen === 'browse') await loadBrowseProfiles();
      if (screen === 'requests') await loadMyRequests();
      if (screen === 'admin') {
        await loadAdminQueue();
        if (state.adminTab === 'audit') await loadAdminAudit();
      }
    } catch (e) {
      showToast(e.message);
    }
    render();
    window.scrollTo(0, 0);
  }

  function renderThemeButton() {
    const isDark = state.theme === 'dark';
    return `
      <button id="theme-toggle-btn" type="button" class="btn-icon" aria-label="Switch to ${isDark ? 'Light Ivory' : 'Dark Slate'} theme" title="Toggle Light / Dark theme">
        <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">${isDark ? 'light_mode' : 'dark_mode'}</span>
      </button>
    `;
  }

  function renderBottomNav() {
    const pendingTotal = state.adminCounts ? state.adminCounts.totalPending : 0;
    const active = state.screen;
    return `
      <nav aria-label="Main navigation" class="bottom-nav">
        <button type="button" data-nav="browse" class="nav-tab ${active === 'browse' || active === 'detail' ? 'active' : ''}">
          <span class="material-symbols-outlined" style="font-size:22px;${active === 'browse' ? "font-variation-settings:'FILL' 1;" : ''}" aria-hidden="true">group</span>
          <span>Browse</span>
        </button>
        <button type="button" data-nav="requests" class="nav-tab ${active === 'requests' || active === 'add' ? 'active' : ''}">
          <span class="material-symbols-outlined" style="font-size:22px;${active === 'requests' ? "font-variation-settings:'FILL' 1;" : ''}" aria-hidden="true">contact_phone</span>
          <span>Requests</span>
        </button>
        <button type="button" data-nav="admin" class="nav-tab ${active === 'admin' ? 'active' : ''}">
          <span class="material-symbols-outlined" style="font-size:22px;${active === 'admin' ? "font-variation-settings:'FILL' 1;" : ''}" aria-hidden="true">admin_panel_settings</span>
          <span class="tabular-nums">Admin (${pendingTotal})</span>
        </button>
      </nav>
    `;
  }

  // --- SCREEN 1: MOBILE OTP LOGIN ---
  function renderLogin() {
    appEl.className = 'app-shell';
    appEl.innerHTML = `
      <div style="min-height:100vh;padding:24px 20px;display:flex;flex-direction:column;justify-content:space-between;gap:24px;">
        <main style="display:flex;flex-direction:column;gap:22px;padding-top:12px;">
          <header style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                <span class="badge badge-tint">
                  <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">temple_hindu</span>
                  <span>Madhwa Vivaha</span>
                </span>
                <span class="badge badge-success">
                  <span class="material-symbols-outlined" style="font-size:15px;" aria-hidden="true">volunteer_activism</span>
                  <span>100% Free • Community Trusted</span>
                </span>
              </div>
              ${renderThemeButton()}
            </div>
            <h1 class="t-display">Simple, trusted community matrimony</h1>
            <p class="t-body-lg muted">
              Sign in with your mobile number. Completely free for all Madhwa families, with no passwords to remember.
            </p>
          </header>

          ${state.loginStep === 'phone' ? `
            <section class="card">
              <label class="field">
                <span class="t-label-lg">Indian Mobile Number *</span>
                <div class="input-icon-wrap">
                  <span class="material-symbols-outlined" aria-hidden="true">call</span>
                  <input id="login-phone-input" class="input input-mono tabular-nums" type="tel" inputmode="numeric" value="${esc(state.loginPhone)}" placeholder="+91 98450 12345">
                </div>
                <span id="phone-validation-hint" class="t-body-md ${state.loginPhone && !isValidIndianPhone(state.loginPhone) ? 'error-text' : 'muted'}">
                  ${state.loginPhone && !isValidIndianPhone(state.loginPhone)
                    ? 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8, or 9).'
                    : 'Demo SMS OTP is enabled only after entering a valid Indian mobile number.'}
                </span>
              </label>

              <button id="send-otp-btn" type="button" class="btn btn-primary btn-lg" ${isValidIndianPhone(state.loginPhone) ? '' : 'disabled'}>Send SMS Code</button>

              <div class="divider-top">
                <span class="t-body-md muted">
                  Demo directory: Member <span class="t-mono tabular-nums">+91 98450 22190</span> • Admin <span class="t-mono tabular-nums">+91 98450 00001</span> (or enter any new Indian number).
                </span>
              </div>
            </section>
          ` : `
            <section class="card">
              <div class="tint-box" style="justify-content:space-between;align-items:center;">
                <div style="display:flex;align-items:flex-start;gap:10px;">
                  <span class="material-symbols-outlined" style="font-size:20px;margin-top:2px;" aria-hidden="true">sms</span>
                  <div style="display:flex;flex-direction:column;gap:2px;">
                    <span class="t-label-md">Demo SMS Received</span>
                    <span class="t-body-md">Your Madhwa Vivaha code is <strong class="t-mono tabular-nums">${esc(state.loginDemoCode)}</strong></span>
                  </div>
                </div>
                <button id="autofill-otp-btn" type="button" class="btn btn-primary btn-sm">Fill</button>
              </div>

              ${state.loginIsNewUser ? `
                <label class="field">
                  <span class="t-label-lg">Your Full Name *</span>
                  <input id="login-name-input" class="input" type="text" value="${esc(state.loginName)}" placeholder="e.g. Ramesh Kulkarni" required>
                  <span class="t-body-md muted">First time using this mobile number — please tell us your name.</span>
                </label>
              ` : ''}

              <label class="field">
                <span class="t-label-lg">Enter 6-Digit SMS Code *</span>
                <input id="login-otp-input" class="input input-mono tabular-nums" type="text" inputmode="numeric" maxlength="6" placeholder="482910" style="letter-spacing:4px;">
                <span class="t-body-md muted">Sent to <span class="tabular-nums">${esc(state.loginPhone)}</span></span>
              </label>

              <div style="display:flex;flex-direction:column;gap:10px;">
                <button id="verify-otp-btn" type="button" class="btn btn-primary btn-lg">Verify &amp; Enter App</button>
                <button id="change-phone-btn" type="button" class="btn btn-subtle btn-lg">Change Mobile Number</button>
              </div>
            </section>
          `}
        </main>

        <footer class="sub-box" style="flex-direction:row;align-items:flex-start;gap:10px;">
          <span class="material-symbols-outlined primary-text" style="font-size:22px;margin-top:2px;" aria-hidden="true">verified_user</span>
          <div style="display:flex;flex-direction:column;gap:2px;">
            <span class="t-label-md">Admin-Moderated Community</span>
            <p class="t-body-md muted">
              Every new profile and contact request is reviewed by a community admin to prevent misuse.
            </p>
          </div>
        </footer>
      </div>
    `;

    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      render();
    });

    if (state.loginStep === 'phone') {
      const phoneEl = document.getElementById('login-phone-input');
      const sendBtn = document.getElementById('send-otp-btn');
      const hintEl = document.getElementById('phone-validation-hint');

      phoneEl.addEventListener('input', () => {
        state.loginPhone = phoneEl.value;
        const ok = isValidIndianPhone(state.loginPhone);
        sendBtn.disabled = !ok;
        if (!state.loginPhone.trim()) {
          hintEl.className = 't-body-md muted';
          hintEl.textContent = 'Demo SMS OTP is enabled only after entering a valid Indian mobile number.';
        } else if (!ok) {
          hintEl.className = 't-body-md error-text';
          hintEl.textContent = 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8, or 9).';
        } else {
          hintEl.className = 't-body-md primary-text';
          hintEl.textContent = 'Valid Indian mobile number. Ready to send SMS code.';
        }
      });

      sendBtn.addEventListener('click', async () => {
        state.loginPhone = phoneEl.value.trim();
        if (!isValidIndianPhone(state.loginPhone)) {
          showToast('Please enter a valid 10-digit Indian mobile number.');
          return;
        }
        try {
          const res = await api('/api/auth/send-otp', {
            method: 'POST',
            body: JSON.stringify({ phone: state.loginPhone })
          });
          state.loginPhone = res.phone;
          state.loginDemoCode = res.demoCode;
          state.loginIsNewUser = !!res.isNewUser;
          state.loginName = '';
          state.loginStep = 'otp';
          render();
        } catch (e) {
          showToast(e.message);
        }
      });
    } else {
      const otpEl = document.getElementById('login-otp-input');
      const nameEl = document.getElementById('login-name-input');
      if (nameEl) {
        nameEl.addEventListener('input', () => {
          state.loginName = nameEl.value;
        });
      }
      document.getElementById('autofill-otp-btn').addEventListener('click', () => {
        otpEl.value = state.loginDemoCode;
      });
      document.getElementById('change-phone-btn').addEventListener('click', () => {
        state.loginStep = 'phone';
        state.loginDemoCode = '';
        state.loginIsNewUser = false;
        render();
      });
      document.getElementById('verify-otp-btn').addEventListener('click', async () => {
        if (state.loginIsNewUser && (!nameEl || nameEl.value.trim().length < 2)) {
          showToast('Please enter your full name for first-time registration.');
          if (nameEl) nameEl.focus();
          return;
        }
        try {
          const res = await api('/api/auth/verify-otp', {
            method: 'POST',
            body: JSON.stringify({
              phone: state.loginPhone,
              code: otpEl.value.trim(),
              name: nameEl ? nameEl.value.trim() : ''
            })
          });
          state.token = res.token;
          state.user = res.user;
          localStorage.setItem(STORAGE_TOKEN, state.token);
          showToast('Welcome, ' + state.user.name);
          await navigate('browse');
        } catch (e) {
          showToast(e.message);
        }
      });
    }
  }

  // --- SCREEN 2: PROFILE BROWSING & FILTERS ---
  function renderBrowse() {
    appEl.className = 'app-shell with-nav';
    const profiles = state.profiles;
    const countText = profiles.length + (profiles.length === 1 ? ' Verified Profile' : ' Verified Profiles');

    appEl.innerHTML = `
      <header class="top-header">
        <div class="header-left">
          <span class="material-symbols-outlined primary-text" style="font-size:20px;" aria-hidden="true">temple_hindu</span>
          <h1 class="header-brand-title">Madhwa Vivaha</h1>
        </div>
        <div class="header-actions">
          ${renderThemeButton()}
          <button id="open-about-btn" type="button" class="btn-icon" aria-label="About Us & Admin Contact" title="About Us">
            <span class="material-symbols-outlined" style="font-size:19px;" aria-hidden="true">info</span>
          </button>
          <button id="open-filter-btn" type="button" class="chip ${state.filtersOpen ? 'active' : 'chip-tint'}" style="min-height:38px;padding:4px 10px;gap:4px;">
            <span class="material-symbols-outlined" style="font-size:17px;" aria-hidden="true">tune</span>
            <span>Filters</span>
          </button>
        </div>
      </header>

      <main class="main-content">
        <section aria-label="Quick filters" style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span class="t-label-md primary-text tabular-nums">${esc(countText)}</span>
            <button id="open-add-btn" type="button" class="chip chip-tint" style="min-height:38px;padding:4px 12px;">
              <span class="material-symbols-outlined" style="font-size:17px;" aria-hidden="true">person_add</span>
              <span>Add Profile</span>
            </button>
          </div>
          <div class="chip-row">
            <button type="button" data-qfilter="all" class="chip qfilter-btn ${state.quickFilter === 'all' ? 'active' : ''}">All</button>
            <button type="button" data-qfilter="bengaluru" class="chip qfilter-btn ${state.quickFilter === 'bengaluru' ? 'active' : ''}">Bengaluru</button>
            <button type="button" data-qfilter="uttaradi" class="chip qfilter-btn ${state.quickFilter === 'uttaradi' ? 'active' : ''}">Uttaradi Matha</button>
            <button type="button" data-qfilter="age24_27" class="chip qfilter-btn ${state.quickFilter === 'age24_27' ? 'active' : ''}">Age 24–27</button>
          </div>
        </section>

        ${state.filtersOpen ? `
          <section class="sub-box" style="border:1px solid var(--outline-variant);gap:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <h2 class="t-title-md">Refine Search</h2>
              <button id="reset-filters-btn" type="button" class="btn btn-subtle btn-sm">Reset</button>
            </div>
            <label class="field">
              <span class="t-label-sm muted">Search Name, City or Hometown</span>
              <input id="filter-search" class="input" style="min-height:46px;" type="text" value="${esc(state.filters.search)}" placeholder="e.g. Bengaluru, Dharwad, Kulkarni">
            </label>
            <div class="grid-2">
              <label class="field">
                <span class="t-label-sm muted">Looking For</span>
                <select id="filter-gender" class="select">
                  <option ${state.filters.gender === 'All' ? 'selected' : ''}>All</option>
                  <option ${state.filters.gender === 'Bride' ? 'selected' : ''}>Bride</option>
                  <option ${state.filters.gender === 'Groom' ? 'selected' : ''}>Groom</option>
                </select>
              </label>
              <label class="field">
                <span class="t-label-sm muted">Gotra</span>
                <select id="filter-gotra" class="select">
                  <option ${state.filters.gotra === 'Any Gotra' ? 'selected' : ''}>Any Gotra</option>
                  ${GOTRAS.map((g) => `<option ${state.filters.gotra === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span class="t-label-sm muted">Matha</span>
                <select id="filter-matha" class="select">
                  <option ${state.filters.matha === 'Any Matha' ? 'selected' : ''}>Any Matha</option>
                  <option ${state.filters.matha === 'Uttaradi Matha' ? 'selected' : ''}>Uttaradi Matha</option>
                  <option ${state.filters.matha === 'Raghavendra Matha' ? 'selected' : ''}>Raghavendra Matha</option>
                  <option ${state.filters.matha === 'Vyasaraja Matha' ? 'selected' : ''}>Vyasaraja Matha</option>
                  <option ${state.filters.matha === 'Puttige / Udupi' ? 'selected' : ''}>Puttige / Udupi</option>
                </select>
              </label>
              <label class="field">
                <span class="t-label-sm muted">Age Range</span>
                <select id="filter-age" class="select">
                  <option value="22-32" ${state.filters.ageRange === '22-32' ? 'selected' : ''}>22 – 32 yrs</option>
                  <option value="24-27" ${state.filters.ageRange === '24-27' ? 'selected' : ''}>24 – 27 yrs</option>
                  <option value="28-35" ${state.filters.ageRange === '28-35' ? 'selected' : ''}>28 – 35 yrs</option>
                </select>
              </label>
              <label class="field kv-full">
                <span class="t-label-sm muted">Education</span>
                <select id="filter-education" class="select">
                  <option ${state.filters.education === 'Any Degree' ? 'selected' : ''}>Any Degree</option>
                  <option ${state.filters.education === 'B.E. / M.Tech' ? 'selected' : ''}>B.E. / M.Tech</option>
                  <option ${state.filters.education === 'CA / MBA' ? 'selected' : ''}>CA / MBA</option>
                  <option ${state.filters.education === 'MBBS / MD' ? 'selected' : ''}>MBBS / MD</option>
                </select>
              </label>
            </div>
            <button id="apply-filters-btn" type="button" class="btn btn-primary btn-lg">Apply Filters</button>
          </section>
        ` : ''}

        <section aria-label="Verified profiles" style="display:flex;flex-direction:column;gap:14px;">
          ${profiles.length === 0 ? `
            <div class="card" style="align-items:center;text-align:center;padding:32px 20px;">
              <span class="material-symbols-outlined muted" style="font-size:36px;" aria-hidden="true">search_off</span>
              <h2 class="t-title-lg">No matching profiles</h2>
              <p class="t-body-md muted">Try clearing a filter chip or expanding your age range.</p>
              <button id="empty-reset-btn" type="button" class="btn btn-secondary">Show All Verified Profiles</button>
            </div>
          ` : profiles.map((p, idx) => `
            <article class="card card-compact">
              <div class="profile-row">
                <img src="${esc(p.photos[0] || '/assets/profiles/ananya_portrait_1.jpg')}" alt="Portrait of ${esc(p.fullName)}" class="profile-thumb">
                <div style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;">
                  <span class="badge badge-success">
                    <span class="material-symbols-outlined" style="font-size:14px;" aria-hidden="true">verified</span>
                    <span class="tabular-nums">Verified • ${p.photoCount} Photos</span>
                  </span>
                  <h2 class="t-title-lg tabular-nums">${esc(p.fullName)}, ${esc(p.age)}</h2>
                  <p class="t-body-md muted">${esc(p.gotra)} Gotra • ${esc(p.matha)}</p>
                  <p class="t-body-md">${esc(p.education)}, ${esc(p.city)}${p.familyOrigin ? ' • Family: ' + esc(p.familyOrigin) : ''}</p>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <button type="button" class="btn ${idx === 0 ? 'btn-primary' : 'btn-secondary'} view-profile-btn" data-id="${esc(p.id)}" style="flex:1;">
                  View Full Profile
                </button>
                <button type="button" class="btn btn-subtle open-report-btn" data-id="${esc(p.id)}" data-name="${esc(p.fullName)}" aria-label="Report ${esc(p.fullName)}">
                  <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">flag</span>
                  <span>Report</span>
                </button>
              </div>
            </article>
          `).join('')}
        </section>
      </main>

      ${renderReportModal()}
      ${renderBottomNav()}
    `;

    bindBottomNav();
    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      render();
    });
    document.getElementById('open-about-btn').addEventListener('click', () => navigate('about'));
    document.getElementById('open-add-btn').addEventListener('click', () => navigate('add'));
    document.getElementById('open-filter-btn').addEventListener('click', () => {
      state.filtersOpen = !state.filtersOpen;
      render();
    });

    document.querySelectorAll('.qfilter-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.quickFilter = btn.getAttribute('data-qfilter');
        await loadBrowseProfiles();
        render();
      });
    });

    if (state.filtersOpen) {
      document.getElementById('apply-filters-btn').addEventListener('click', async () => {
        state.filters.search = document.getElementById('filter-search').value;
        state.filters.gender = document.getElementById('filter-gender').value;
        state.filters.gotra = document.getElementById('filter-gotra').value;
        state.filters.matha = document.getElementById('filter-matha').value;
        state.filters.ageRange = document.getElementById('filter-age').value;
        state.filters.education = document.getElementById('filter-education').value;
        await loadBrowseProfiles();
        state.filtersOpen = false;
        render();
      });
      document.getElementById('reset-filters-btn').addEventListener('click', async () => {
        resetAllFilters();
        await loadBrowseProfiles();
        render();
      });
    }

    const emptyReset = document.getElementById('empty-reset-btn');
    if (emptyReset) {
      emptyReset.addEventListener('click', async () => {
        resetAllFilters();
        await loadBrowseProfiles();
        render();
      });
    }

    document.querySelectorAll('.view-profile-btn').forEach((btn) => {
      btn.addEventListener('click', () => openProfileDetail(btn.getAttribute('data-id')));
    });

    document.querySelectorAll('.open-report-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.reportModal = {
          open: true,
          profileId: btn.getAttribute('data-id'),
          profileName: btn.getAttribute('data-name'),
          sent: false
        };
        render();
      });
    });

    bindReportModal();
  }

  function resetAllFilters() {
    state.quickFilter = 'all';
    state.filters = {
      gotra: 'Any Gotra',
      matha: 'Any Matha',
      ageRange: '22-32',
      education: 'Any Degree',
      gender: 'All',
      search: ''
    };
  }

  function renderReportModal() {
    if (!state.reportModal.open) return '';
    return `
      <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
        <div class="modal-sheet">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <h2 id="report-modal-title" class="t-headline-md">Report to Admin</h2>
            <button id="close-report-modal-btn" type="button" class="btn-icon" aria-label="Close">
              <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">close</span>
            </button>
          </div>
          <p class="t-body-md muted">Report ${esc(state.reportModal.profileName)} to community admin:</p>
          ${state.reportModal.sent ? `
            <div class="alert-banner alert-success">
              <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">check_circle</span>
              <span class="t-body-md">Report sent. Community admin will review this profile.</span>
            </div>
          ` : `
            <div style="display:flex;flex-direction:column;gap:8px;">
              <label class="radio-option">
                <input type="radio" name="modal-report-reason" value="Profile details are wrong" checked>
                <span class="t-body-md">Profile details are wrong</span>
              </label>
              <label class="radio-option">
                <input type="radio" name="modal-report-reason" value="Contact details are wrong">
                <span class="t-body-md">Contact details are wrong</span>
              </label>
              <label class="radio-option">
                <input type="radio" name="modal-report-reason" value="Profile is not open for alliance">
                <span class="t-body-md">Profile is not open for alliance</span>
              </label>
              <button id="submit-modal-report-btn" type="button" class="btn btn-primary btn-lg" style="margin-top:4px;">Send Report to Admin</button>
            </div>
          `}
        </div>
      </div>
    `;
  }

  function bindReportModal() {
    if (!state.reportModal.open) return;
    document.getElementById('close-report-modal-btn').addEventListener('click', () => {
      state.reportModal.open = false;
      render();
    });
    const submitBtn = document.getElementById('submit-modal-report-btn');
    if (submitBtn) {
      submitBtn.addEventListener('click', async () => {
        const chosen = document.querySelector('input[name="modal-report-reason"]:checked');
        const reason = chosen ? chosen.value : 'Profile details are wrong';
        try {
          await api('/api/reports', {
            method: 'POST',
            body: JSON.stringify({ profileId: state.reportModal.profileId, reason })
          });
          state.reportModal.sent = true;
          render();
        } catch (e) {
          showToast(e.message);
        }
      });
    }
  }

  // --- SCREEN 3: PROFILE DETAIL & CONTACT ---
  function renderDetail() {
    const p = state.selectedProfile;
    if (!p) {
      navigate('browse');
      return;
    }
    appEl.className = 'app-shell with-nav';
    const photos = Array.isArray(p.photos) && p.photos.length ? p.photos : ['/assets/profiles/ananya_portrait_1.jpg'];
    const curPhoto = photos[state.photoIndex % photos.length];

    let contactBlock = '';
    if (p.canSeeContact) {
      contactBlock = `
        <div class="alert-banner alert-success">
          <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">check_circle</span>
          <span class="t-label-md">Admin Approved Contact Sharing</span>
        </div>
        <div class="sub-box">
          <div style="display:flex;flex-direction:column;gap:2px;">
            <span class="t-label-sm muted">Verified Parent / Guardian Phone</span>
            <a href="tel:${esc(p.contactPhone)}" class="t-mono primary-text tabular-nums" style="text-decoration:none;">${esc(p.contactPhone)}</a>
          </div>
          <div class="divider-top" style="display:flex;flex-direction:column;gap:2px;">
            <span class="t-label-sm muted">Verified Residential Address</span>
            <span class="t-body-lg">${esc(p.residentialAddress)}</span>
          </div>
        </div>
      `;
    } else if (p.contactStatus === 'PENDING_ADMIN') {
      contactBlock = `
        <div class="alert-banner alert-warning">
          <span class="material-symbols-outlined" style="font-size:22px;margin-top:2px;" aria-hidden="true">hourglass_top</span>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <span class="t-label-lg">Pending Admin Approval</span>
            <p class="t-body-md">
              Your request has been sent to the community admin. Once approved, the verified phone number and address will appear here.
            </p>
          </div>
        </div>
      `;
    } else if (p.contactStatus === 'HELD') {
      contactBlock = `
        <div class="alert-banner alert-error">
          <span class="material-symbols-outlined" style="font-size:22px;margin-top:2px;" aria-hidden="true">pause_circle</span>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <span class="t-label-lg">Held by Community Admin</span>
            <p class="t-body-md">Please contact the admin helpdesk if you need assistance with this request.</p>
          </div>
        </div>
      `;
    } else {
      contactBlock = `
        <div class="sub-box">
          <span class="t-label-md">Phone &amp; Address Protected</span>
          <p class="t-body-md muted">
            To prevent abuse, verified phone numbers and home addresses are shared only after community admin approval.
          </p>
        </div>
        <button id="request-contact-btn" type="button" class="btn btn-primary btn-lg">
          <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">verified_user</span>
          <span>Request Contact Details</span>
        </button>
      `;
    }

    appEl.innerHTML = `
      <header class="top-header">
        <div class="header-left">
          <button id="back-browse-btn" type="button" class="btn-icon" aria-label="Back to profiles">
            <span class="material-symbols-outlined" style="font-size:22px;" aria-hidden="true">arrow_back</span>
          </button>
          <div style="display:flex;flex-direction:column;min-width:0;">
            <h1 class="t-title-lg tabular-nums">${esc(p.fullName)}, ${esc(p.age)}</h1>
            <span class="t-label-md muted">Profile ID: ${esc(p.id)}</span>
          </div>
        </div>
        ${renderThemeButton()}
      </header>

      <main class="main-content">
        <section aria-label="Profile photos" style="display:flex;flex-direction:column;gap:10px;">
          <div class="gallery-box">
            <img src="${esc(curPhoto)}" alt="Photo of ${esc(p.fullName)}" class="gallery-img">
            <div class="gallery-bar">
              <button id="prev-photo-btn" type="button" class="btn btn-subtle btn-sm">
                <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">chevron_left</span>
                <span>Prev</span>
              </button>
              <span class="t-label-md muted tabular-nums">Photo ${state.photoIndex + 1} of ${photos.length}</span>
              <button id="next-photo-btn" type="button" class="btn btn-subtle btn-sm">
                <span>Next</span>
                <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">chevron_right</span>
              </button>
            </div>
          </div>

          <div class="thumb-strip">
            ${photos.map((src, i) => `
              <img src="${esc(src)}" alt="Thumbnail ${i + 1}" class="thumb-dot ${i === state.photoIndex ? 'active' : ''}" data-photo-idx="${i}">
            `).join('')}
          </div>

          <div class="chip-row" style="gap:6px;">
            <span class="badge ${p.status === 'APPROVED' ? 'badge-success' : 'badge-warning'}">
              <span class="material-symbols-outlined" style="font-size:16px;" aria-hidden="true">${p.status === 'APPROVED' ? 'verified' : 'hourglass_top'}</span>
              <span>${p.status === 'APPROVED' ? 'Admin Verified Profile' : 'Pending Admin Approval'}</span>
            </span>
            ${p.addressVerified && p.phoneVerified ? `
              <span class="badge badge-success">
                <span class="material-symbols-outlined" style="font-size:16px;" aria-hidden="true">home_pin</span>
                <span>Address &amp; Phone Verified</span>
              </span>
            ` : ''}
          </div>
        </section>

        <section class="card">
          <h2 class="t-headline-md">About &amp; Family</h2>
          <p class="t-body-lg">${esc(p.bio)}</p>
          <dl class="kv-grid">
            <div class="kv-item">
              <dt>Gotra &amp; Matha</dt>
              <dd>${esc(p.gotra)} • ${esc(p.matha)}</dd>
            </div>
            <div class="kv-item">
              <dt>Age &amp; Height</dt>
              <dd class="tabular-nums">${esc(p.age)} yrs • ${esc(p.height)}</dd>
            </div>
            <div class="kv-item">
              <dt>Nakshatra &amp; Rashi</dt>
              <dd>${esc(p.nakshatraRashi)}</dd>
            </div>
            <div class="kv-item">
              <dt>Education &amp; Role</dt>
              <dd>${esc(p.education)}${p.profession ? ' • ' + esc(p.profession) : ''}</dd>
            </div>
            <div class="kv-item">
              <dt>Current City</dt>
              <dd>${esc(p.city)}${p.familyOrigin ? ' (Origin: ' + esc(p.familyOrigin) + ')' : ''}</dd>
            </div>
            <div class="kv-item">
              <dt>Languages</dt>
              <dd>${esc(p.languagesSpoken || p.motherTongue)}</dd>
            </div>
            <div class="kv-item kv-full">
              <dt>Parents</dt>
              <dd>
                ${esc(p.fatherName)}${p.fatherOccupation ? ' (' + esc(p.fatherOccupation) + ')' : ''}
                ${p.motherName ? ' &amp; ' + esc(p.motherName) + (p.motherOccupation ? ' (' + esc(p.motherOccupation) + ')' : '') : ''}
              </dd>
            </div>
          </dl>
        </section>

        <section class="card">
          <h2 class="t-headline-md">Contact Details</h2>
          ${contactBlock}
        </section>

        <section class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="material-symbols-outlined" style="font-size:20px;color:var(--error);" aria-hidden="true">flag</span>
              <h2 class="t-title-md">Something looks wrong?</h2>
            </div>
            <button id="toggle-detail-report-btn" type="button" class="btn btn-danger btn-sm">Report Profile</button>
          </div>
          ${state.detailReportOpen ? `
            <div class="divider-top" style="display:flex;flex-direction:column;gap:8px;">
              <span class="t-body-md muted">Select a reason to notify the community admin:</span>
              <label class="radio-option">
                <input type="radio" name="detail-report-reason" value="Profile details are wrong" checked>
                <span class="t-body-md">Profile details are wrong</span>
              </label>
              <label class="radio-option">
                <input type="radio" name="detail-report-reason" value="Contact details are wrong">
                <span class="t-body-md">Contact details are wrong</span>
              </label>
              <label class="radio-option">
                <input type="radio" name="detail-report-reason" value="Profile is not open for alliance">
                <span class="t-body-md">Profile is not open for alliance</span>
              </label>
              <button id="submit-detail-report-btn" type="button" class="btn btn-primary btn-lg">Send Report to Admin</button>
            </div>
          ` : ''}
          ${state.detailReportSent ? `
            <div class="alert-banner alert-success">
              <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">check_circle</span>
              <span class="t-body-md">Report sent to admin for verification.</span>
            </div>
          ` : ''}
        </section>
      </main>

      ${renderBottomNav()}
    `;

    bindBottomNav();
    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      render();
    });
    document.getElementById('back-browse-btn').addEventListener('click', () => navigate('browse'));
    document.getElementById('prev-photo-btn').addEventListener('click', () => {
      state.photoIndex = (state.photoIndex - 1 + photos.length) % photos.length;
      render();
    });
    document.getElementById('next-photo-btn').addEventListener('click', () => {
      state.photoIndex = (state.photoIndex + 1) % photos.length;
      render();
    });
    document.querySelectorAll('.thumb-dot').forEach((el) => {
      el.addEventListener('click', () => {
        state.photoIndex = Number(el.getAttribute('data-photo-idx')) || 0;
        render();
      });
    });

    const reqBtn = document.getElementById('request-contact-btn');
    if (reqBtn) {
      reqBtn.addEventListener('click', async () => {
        try {
          await api('/api/contact-requests', {
            method: 'POST',
            body: JSON.stringify({ targetProfileId: p.id })
          });
          showToast('Contact request sent for Admin Approval');
          await openProfileDetail(p.id);
        } catch (e) {
          showToast(e.message);
        }
      });
    }

    document.getElementById('toggle-detail-report-btn').addEventListener('click', () => {
      state.detailReportSent = false;
      state.detailReportOpen = !state.detailReportOpen;
      render();
    });

    const subRepBtn = document.getElementById('submit-detail-report-btn');
    if (subRepBtn) {
      subRepBtn.addEventListener('click', async () => {
        const chosen = document.querySelector('input[name="detail-report-reason"]:checked');
        const reason = chosen ? chosen.value : 'Profile details are wrong';
        try {
          await api('/api/reports', {
            method: 'POST',
            body: JSON.stringify({ profileId: p.id, reason })
          });
          state.detailReportOpen = false;
          state.detailReportSent = true;
          render();
        } catch (e) {
          showToast(e.message);
        }
      });
    }
  }

  // --- SCREEN 4: REQUESTS & MY SUBMISSIONS ---
  function renderRequests() {
    appEl.className = 'app-shell with-nav';
    appEl.innerHTML = `
      <header class="top-header">
        <div class="header-left">
          <span class="material-symbols-outlined primary-text" style="font-size:24px;" aria-hidden="true">contact_phone</span>
          <h1 class="t-headline-md">Requests &amp; My Profiles</h1>
        </div>
        <div class="header-actions">
          ${renderThemeButton()}
          <button id="req-add-profile-btn" type="button" class="chip chip-tint">
            <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">person_add</span>
            <span>Add Profile</span>
          </button>
        </div>
      </header>

      <main class="main-content">
        <section style="display:flex;flex-direction:column;gap:12px;">
          <h2 class="t-title-lg">My Contact Requests</h2>
          ${state.myRequests.length === 0 ? `
            <div class="card">
              <p class="t-body-md muted">You haven't requested any contact details yet. Browse verified profiles to request a family introduction.</p>
              <button id="req-go-browse-btn" type="button" class="btn btn-secondary">Browse Verified Profiles</button>
            </div>
          ` : state.myRequests.map((r) => `
            <article class="card card-compact">
              <div class="profile-row" style="align-items:center;">
                <img src="${esc(r.targetPhoto || '/assets/profiles/ananya_portrait_1.jpg')}" alt="${esc(r.targetProfileName)}" class="admin-thumb" style="width:60px;height:68px;">
                <div style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;">
                  <span class="badge ${r.status === 'APPROVED' ? 'badge-success' : r.status === 'HELD' ? 'badge-error' : 'badge-warning'}">
                    <span class="material-symbols-outlined" style="font-size:14px;" aria-hidden="true">${r.status === 'APPROVED' ? 'check_circle' : r.status === 'HELD' ? 'pause_circle' : 'hourglass_top'}</span>
                    <span>${r.status === 'APPROVED' ? 'Contact Approved' : r.status === 'HELD' ? 'Held by Admin' : 'Pending Admin Approval'}</span>
                  </span>
                  <h3 class="t-title-md">${esc(r.targetProfileName)}</h3>
                  <span class="t-body-md muted">${esc(r.targetGotraMatha)}</span>
                </div>
              </div>
              ${r.status === 'APPROVED' && r.contactPhone ? `
                <div class="sub-box">
                  <span class="t-label-sm muted">Verified Parent Phone</span>
                  <a href="tel:${esc(r.contactPhone)}" class="t-mono primary-text tabular-nums" style="text-decoration:none;">${esc(r.contactPhone)}</a>
                  <span class="t-label-sm muted" style="margin-top:4px;">Verified Address</span>
                  <span class="t-body-md">${esc(r.residentialAddress)}</span>
                </div>
              ` : ''}
              <button type="button" class="btn btn-subtle view-req-profile-btn" data-id="${esc(r.targetProfileId)}">Open Profile</button>
            </article>
          `).join('')}
        </section>

        <section style="display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <h2 class="t-title-lg">Profiles Submitted by Me</h2>
          </div>
          ${state.mySubmittedProfiles.length === 0 ? `
            <div class="card">
              <p class="t-body-md muted">Looking for an alliance for your son or daughter? Add a profile with 2–4 photos for admin verification.</p>
              <button id="req-create-profile-btn" type="button" class="btn btn-primary">+ Add New Profile</button>
            </div>
          ` : state.mySubmittedProfiles.map((mp) => `
            <article class="card card-compact">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <div>
                  <h3 class="t-title-md tabular-nums">${esc(mp.fullName)}, ${esc(mp.age)}</h3>
                  <span class="t-body-md muted">${esc(mp.gotra)} Gotra • ${esc(mp.matha)}</span>
                </div>
                <span class="badge ${mp.status === 'APPROVED' ? 'badge-success' : mp.status === 'DECLINED' ? 'badge-error' : 'badge-warning'}">
                  <span>${mp.status === 'APPROVED' ? 'Verified' : mp.status === 'DECLINED' ? 'Declined' : 'Pending Approval'}</span>
                </span>
              </div>
              <button type="button" class="btn btn-subtle view-req-profile-btn" data-id="${esc(mp.id)}">View Submission</button>
            </article>
          `).join('')}
        </section>

        <section class="tint-box" style="justify-content:space-between;align-items:center;">
          <div style="display:flex;flex-direction:column;gap:2px;">
            <span class="t-label-md">Need Help or Want to Report Abuse?</span>
            <span class="t-body-md">Reach Sri Narahari Rao (Community Admin)</span>
          </div>
          <button id="req-about-btn" type="button" class="btn btn-primary btn-sm">Helpdesk</button>
        </section>
      </main>

      ${renderBottomNav()}
    `;

    bindBottomNav();
    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      render();
    });
    document.getElementById('req-add-profile-btn').addEventListener('click', () => navigate('add'));
    document.getElementById('req-about-btn').addEventListener('click', () => navigate('about'));
    const goBrowse = document.getElementById('req-go-browse-btn');
    if (goBrowse) goBrowse.addEventListener('click', () => navigate('browse'));
    const createBtn = document.getElementById('req-create-profile-btn');
    if (createBtn) createBtn.addEventListener('click', () => navigate('add'));
    document.querySelectorAll('.view-req-profile-btn').forEach((btn) => {
      btn.addEventListener('click', () => openProfileDetail(btn.getAttribute('data-id')));
    });
  }

  // --- SCREEN 5: ADMIN APPROVAL QUEUE ---
  function renderAdmin() {
    appEl.className = 'app-shell with-nav';
    const isAdmin = state.user && state.user.role === 'admin';
    const q = state.adminQueue;
    const totalPending = state.adminCounts.totalPending || 0;

    if (!isAdmin) {
      appEl.innerHTML = `
        <header class="top-header">
          <div class="header-left">
            <span class="material-symbols-outlined primary-text" style="font-size:24px;" aria-hidden="true">admin_panel_settings</span>
            <h1 class="t-headline-md">Admin Approval</h1>
          </div>
          ${renderThemeButton()}
        </header>
        <main class="main-content">
          <section class="card">
            <span class="badge badge-warning">
              <span class="material-symbols-outlined" style="font-size:15px;" aria-hidden="true">lock</span>
              <span>Admin Authorization Required</span>
            </span>
            <h2 class="t-title-lg">Moderation &amp; Anti-Abuse Gate</h2>
            <p class="t-body-md muted">
              Only verified community admins can approve new profiles, unlock contact sharing, or view login audit &amp; analytics.
              You are currently signed in as <strong>${esc(state.user ? state.user.name : 'Member')}</strong>.
            </p>
            <p class="t-body-md muted">
              To enter Admin view, sign out and log in with Admin mobile <span class="t-mono tabular-nums">+91 98450 00001</span> via SMS OTP.
            </p>
            <button id="admin-gate-logout-btn" type="button" class="btn btn-primary btn-lg">
              <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">logout</span>
              <span>Sign Out to Log In as Admin</span>
            </button>
          </section>
        </main>
        ${renderBottomNav()}
      `;
      bindBottomNav();
      document.getElementById('theme-toggle-btn').addEventListener('click', () => {
        applyTheme(state.theme === 'dark' ? 'light' : 'dark');
        render();
      });
      document.getElementById('admin-gate-logout-btn').addEventListener('click', performLogout);
      return;
    }

    const analytics = state.adminAudit.analytics;
    const auditEvents = state.adminAudit.events || [];

    appEl.innerHTML = `
      <header class="top-header">
        <div class="header-left">
          <span class="material-symbols-outlined primary-text" style="font-size:24px;" aria-hidden="true">admin_panel_settings</span>
          <h1 class="t-headline-md">Admin Console</h1>
        </div>
        <div class="header-actions">
          ${renderThemeButton()}
          <span class="badge badge-secondary tabular-nums">${totalPending} Pending</span>
        </div>
      </header>

      <main class="main-content">
        <div role="tablist" class="segmented-2x2">
          <button type="button" role="tab" data-admintab="profiles" class="seg-btn ${state.adminTab === 'profiles' ? 'active' : ''}">
            Profiles (${q.pendingProfiles.length})
          </button>
          <button type="button" role="tab" data-admintab="contacts" class="seg-btn ${state.adminTab === 'contacts' ? 'active' : ''}">
            Contacts (${q.pendingContacts.length})
          </button>
          <button type="button" role="tab" data-admintab="reports" class="seg-btn ${state.adminTab === 'reports' ? 'active' : ''}">
            Reports (${q.openReports.length})
          </button>
          <button type="button" role="tab" data-admintab="audit" class="seg-btn ${state.adminTab === 'audit' ? 'active' : ''}">
            Audit &amp; Analytics
          </button>
        </div>

        ${state.adminTab === 'profiles' ? `
          <section style="display:flex;flex-direction:column;gap:14px;">
            ${q.pendingProfiles.length === 0 ? `
              <div class="card" style="text-align:center;padding:28px 20px;">
                <span class="material-symbols-outlined primary-text" style="font-size:32px;margin:0 auto;" aria-hidden="true">task_alt</span>
                <h2 class="t-title-lg">All new profiles reviewed</h2>
                <p class="t-body-md muted">No pending profile submissions in the queue.</p>
              </div>
            ` : q.pendingProfiles.map((p) => `
              <article class="card">
                <div class="profile-row">
                  <img src="${esc((p.photos && p.photos[0]) || '/assets/profiles/karthik_portrait_1.jpg')}" alt="${esc(p.fullName)}" class="admin-thumb">
                  <div style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;">
                    <span class="badge badge-warning">
                      <span class="material-symbols-outlined" style="font-size:14px;" aria-hidden="true">hourglass_top</span>
                      <span>Needs Verification</span>
                    </span>
                    <h2 class="t-title-lg tabular-nums">${esc(p.fullName)}, ${esc(p.age)}</h2>
                    <p class="t-body-md muted">${esc(p.gotra)} Gotra • ${esc(p.matha)} • ${(p.photos || []).length} Photos</p>
                  </div>
                </div>
                <p class="t-body-md">${esc(p.bio)}</p>
                <div class="sub-box">
                  <span class="t-body-md tabular-nums">Phone: ${esc(p.contactPhone)}</span>
                  <span class="t-body-md muted">Address: ${esc(p.residentialAddress)}</span>
                </div>
                <div class="grid-2">
                  <button type="button" class="btn btn-primary admin-prof-btn" data-id="${esc(p.id)}" data-decision="APPROVE">Approve &amp; Verify</button>
                  <button type="button" class="btn btn-danger admin-prof-btn" data-id="${esc(p.id)}" data-decision="DECLINE">Decline</button>
                </div>
              </article>
            `).join('')}
          </section>
        ` : ''}

        ${state.adminTab === 'contacts' ? `
          <section style="display:flex;flex-direction:column;gap:14px;">
            ${q.pendingContacts.length === 0 ? `
              <div class="card" style="text-align:center;padding:28px 20px;">
                <span class="material-symbols-outlined primary-text" style="font-size:32px;margin:0 auto;" aria-hidden="true">task_alt</span>
                <h2 class="t-title-lg">All contact requests reviewed</h2>
                <p class="t-body-md muted">No pending contact-sharing requests right now.</p>
              </div>
            ` : q.pendingContacts.map((r) => `
              <article class="card">
                <span class="badge badge-warning">
                  <span class="material-symbols-outlined" style="font-size:14px;" aria-hidden="true">contact_phone</span>
                  <span>Contact Share Request</span>
                </span>
                <h2 class="t-title-lg">${esc(r.requesterName)} → ${esc(r.targetProfileName)}</h2>
                <p class="t-body-md muted">Requester: ${esc(r.requesterRelation)} (${esc(r.requesterPhone)})</p>
                ${r.note ? `<p class="t-body-md">${esc(r.note)}</p>` : ''}
                <div class="grid-2">
                  <button type="button" class="btn btn-primary admin-req-btn" data-id="${esc(r.id)}" data-decision="APPROVE">Share Contact</button>
                  <button type="button" class="btn btn-danger admin-req-btn" data-id="${esc(r.id)}" data-decision="HOLD">Hold</button>
                </div>
              </article>
            `).join('')}
          </section>
        ` : ''}

        ${state.adminTab === 'reports' ? `
          <section style="display:flex;flex-direction:column;gap:14px;">
            ${q.openReports.length === 0 ? `
              <div class="card" style="text-align:center;padding:28px 20px;">
                <span class="material-symbols-outlined primary-text" style="font-size:32px;margin:0 auto;" aria-hidden="true">verified_user</span>
                <h2 class="t-title-lg">No open abuse reports</h2>
                <p class="t-body-md muted">Reported profiles appear here for admin investigation.</p>
              </div>
            ` : q.openReports.map((rep) => `
              <article class="card">
                <span class="badge badge-error">
                  <span class="material-symbols-outlined" style="font-size:14px;" aria-hidden="true">flag</span>
                  <span>Reported Profile</span>
                </span>
                <h2 class="t-title-lg">${esc(rep.profileName)} (${esc(rep.profileId)})</h2>
                <p class="t-body-md">Reason: <strong>${esc(rep.reason)}</strong></p>
                <p class="t-body-md muted">Reported by: ${esc(rep.reporterName)}</p>
                <div class="grid-2">
                  <button type="button" class="btn btn-subtle admin-rep-btn" data-id="${esc(rep.id)}" data-action="DISMISS">Dismiss</button>
                  <button type="button" class="btn btn-danger admin-rep-btn" data-id="${esc(rep.id)}" data-action="SUSPEND_PROFILE">Suspend Profile</button>
                </div>
              </article>
            `).join('')}
          </section>
        ` : ''}

        ${state.adminTab === 'audit' ? `
          <section style="display:flex;flex-direction:column;gap:14px;">
            ${analytics ? `
              <div class="stat-grid">
                <div class="stat-card">
                  <span class="t-label-sm muted">Registered Users</span>
                  <span class="stat-value tabular-nums">${analytics.totalUsers}</span>
                  <span class="t-label-sm muted tabular-nums">${analytics.uniqueLoggedInUsers} active logged-in</span>
                </div>
                <div class="stat-card">
                  <span class="t-label-sm muted">Total Logins</span>
                  <span class="stat-value tabular-nums">${analytics.totalLogins}</span>
                  <span class="t-label-sm muted tabular-nums">${analytics.totalAuditEvents} audit events</span>
                </div>
                <div class="stat-card">
                  <span class="t-label-sm muted">Profile Views</span>
                  <span class="stat-value tabular-nums">${analytics.totalProfileViews}</span>
                  <span class="t-label-sm muted tabular-nums">${analytics.approvedProfilesCount} live profiles</span>
                </div>
                <div class="stat-card">
                  <span class="t-label-sm muted">Contacts Shared</span>
                  <span class="stat-value tabular-nums">${analytics.approvedContactsCount} / ${analytics.totalContactRequests}</span>
                  <span class="t-label-sm muted tabular-nums">${analytics.pendingContactsCount} awaiting</span>
                </div>
              </div>

              <div class="card">
                <h2 class="t-title-lg">Most Viewed Profiles</h2>
                ${analytics.topViewedProfiles.length === 0 ? `
                  <p class="t-body-md muted">No profile views recorded yet.</p>
                ` : analytics.topViewedProfiles.map((tv) => `
                  <div class="audit-row" style="flex-direction:row;justify-content:space-between;align-items:center;">
                    <div>
                      <div class="t-label-lg">${esc(tv.profileName)}</div>
                      <div class="t-label-sm muted">${esc(tv.profileId)}</div>
                    </div>
                    <span class="badge badge-tint tabular-nums">${tv.views} ${tv.views === 1 ? 'view' : 'views'}</span>
                  </div>
                `).join('')}
              </div>

              <div class="card">
                <h2 class="t-title-lg">Member Login Activity</h2>
                ${analytics.userSummaries.map((us) => `
                  <div class="audit-row">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <span class="t-label-lg">${esc(us.name)}</span>
                      <span class="badge ${us.role === 'admin' ? 'badge-secondary' : 'badge-tint'}">${esc(us.role)}</span>
                    </div>
                    <div class="t-body-md muted tabular-nums">${esc(us.phone)}</div>
                    <div class="t-label-sm muted tabular-nums">
                      Logins: ${us.loginCount} • Actions: ${us.actionCount} • Last Login: ${esc(formatTimestamp(us.lastLoginAt))}
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : `
              <div class="card"><p class="t-body-md muted">Loading analytics…</p></div>
            `}

            <div class="card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <h2 class="t-title-lg">Audit Trail</h2>
                <button id="refresh-audit-btn" type="button" class="btn btn-subtle btn-sm">Refresh</button>
              </div>
              <div class="grid-2">
                <select id="audit-category-select" class="select">
                  <option value="ALL" ${state.adminAudit.category === 'ALL' ? 'selected' : ''}>All Events</option>
                  <option value="AUTH" ${state.adminAudit.category === 'AUTH' ? 'selected' : ''}>Logins &amp; Auth</option>
                  <option value="VIEWS" ${state.adminAudit.category === 'VIEWS' ? 'selected' : ''}>Views &amp; Filters</option>
                  <option value="CONTACTS" ${state.adminAudit.category === 'CONTACTS' ? 'selected' : ''}>Contact Requests</option>
                  <option value="PROFILES" ${state.adminAudit.category === 'PROFILES' ? 'selected' : ''}>Profile Submissions</option>
                  <option value="ADMIN" ${state.adminAudit.category === 'ADMIN' ? 'selected' : ''}>Admin &amp; Reports</option>
                </select>
                <input id="audit-search-input" class="input" style="min-height:46px;" type="text" value="${esc(state.adminAudit.search)}" placeholder="Search name/phone">
              </div>
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${auditEvents.length === 0 ? `
                  <p class="t-body-md muted">No matching audit events.</p>
                ` : auditEvents.map((ev) => `
                  <div class="audit-row">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                      <span class="badge badge-tint">${esc(ev.action)}</span>
                      <span class="t-label-sm muted tabular-nums">${esc(formatTimestamp(ev.timestamp))}</span>
                    </div>
                    <div class="t-body-md">${esc(ev.details)}</div>
                    <div class="t-label-sm muted tabular-nums">${esc(ev.userName)} • ${esc(ev.userPhone || 'N/A')}</div>
                  </div>
                `).join('')}
              </div>
            </div>
          </section>
        ` : ''}

        <button id="admin-logout-btn" type="button" class="btn btn-subtle btn-lg">Sign Out (Switch User)</button>
      </main>

      ${renderBottomNav()}
    `;

    bindBottomNav();
    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      render();
    });
    document.getElementById('admin-logout-btn').addEventListener('click', performLogout);

    document.querySelectorAll('[data-admintab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.adminTab = btn.getAttribute('data-admintab');
        if (state.adminTab === 'audit') {
          await loadAdminAudit();
        }
        render();
      });
    });

    if (state.adminTab === 'audit') {
      const catSel = document.getElementById('audit-category-select');
      const searchIn = document.getElementById('audit-search-input');
      const refBtn = document.getElementById('refresh-audit-btn');
      if (catSel) {
        catSel.addEventListener('change', async () => {
          state.adminAudit.category = catSel.value;
          await loadAdminAudit();
          render();
        });
      }
      if (refBtn) {
        refBtn.addEventListener('click', async () => {
          state.adminAudit.search = searchIn ? searchIn.value : '';
          await loadAdminAudit();
          render();
        });
      }
      if (searchIn) {
        searchIn.addEventListener('keydown', async (e) => {
          if (e.key === 'Enter') {
            state.adminAudit.search = searchIn.value;
            await loadAdminAudit();
            render();
          }
        });
      }
    }

    document.querySelectorAll('.admin-prof-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const decision = btn.getAttribute('data-decision');
        try {
          await api('/api/admin/profiles/' + encodeURIComponent(id) + '/decision', {
            method: 'POST',
            body: JSON.stringify({ decision })
          });
          showToast(decision === 'APPROVE' ? 'Profile verified and published!' : 'Profile declined.');
          await loadAdminQueue();
          render();
        } catch (e) {
          showToast(e.message);
        }
      });
    });

    document.querySelectorAll('.admin-req-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const decision = btn.getAttribute('data-decision');
        try {
          await api('/api/admin/contact-requests/' + encodeURIComponent(id) + '/decision', {
            method: 'POST',
            body: JSON.stringify({ decision })
          });
          showToast(decision === 'APPROVE' ? 'Contact details shared with requester!' : 'Request held for review.');
          await loadAdminQueue();
          render();
        } catch (e) {
          showToast(e.message);
        }
      });
    });

    document.querySelectorAll('.admin-rep-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const action = btn.getAttribute('data-action');
        try {
          await api('/api/admin/reports/' + encodeURIComponent(id) + '/resolve', {
            method: 'POST',
            body: JSON.stringify({ action })
          });
          showToast(action === 'SUSPEND_PROFILE' ? 'Profile suspended from listing.' : 'Report dismissed.');
          await loadAdminQueue();
          render();
        } catch (e) {
          showToast(e.message);
        }
      });
    });
  }

  // --- SCREEN 6: ADD NEW PROFILE ---
  function renderAddProfile() {
    appEl.className = 'app-shell';
    const photos = state.addForm.photos;

    if (state.addForm.submittedProfile) {
      const sp = state.addForm.submittedProfile;
      appEl.innerHTML = `
        <header class="top-header">
          <div class="header-left">
            <button id="add-back-btn" type="button" class="btn-icon" aria-label="Back to profiles">
              <span class="material-symbols-outlined" style="font-size:22px;" aria-hidden="true">arrow_back</span>
            </button>
            <div style="display:flex;flex-direction:column;">
              <h1 class="t-title-lg">Profile Submitted</h1>
              <span class="t-label-md muted">${esc(sp.id)}</span>
            </div>
          </div>
          ${renderThemeButton()}
        </header>
        <main class="main-content">
          <div class="alert-banner alert-warning" style="padding:20px;border-radius:20px;flex-direction:column;gap:12px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="material-symbols-outlined" style="font-size:26px;" aria-hidden="true">hourglass_top</span>
              <h2 class="t-title-lg">Submitted for Admin Approval</h2>
            </div>
            <p class="t-body-lg">
              Thank you! Profile <strong>${esc(sp.fullName)} (${esc(sp.id)})</strong> is now in the community admin verification queue.
              Once the admin verifies the address and phone number, it will appear in Browse.
            </p>
            <button id="add-done-browse-btn" type="button" class="btn btn-primary btn-lg">Return to Profiles</button>
          </div>
        </main>
      `;
      document.getElementById('theme-toggle-btn').addEventListener('click', () => {
        applyTheme(state.theme === 'dark' ? 'light' : 'dark');
        render();
      });
      document.getElementById('add-back-btn').addEventListener('click', () => {
        state.addForm.submittedProfile = null;
        navigate('browse');
      });
      document.getElementById('add-done-browse-btn').addEventListener('click', () => {
        state.addForm.submittedProfile = null;
        navigate('browse');
      });
      return;
    }

    const slots = [0, 1, 2, 3].map((i) => {
      if (photos[i]) {
        return `
          <div class="photo-slot-img-wrap">
            <img src="${esc(photos[i])}" alt="Photo ${i + 1}">
            <span class="photo-slot-badge">${i === 0 ? 'Primary' : 'Photo ' + (i + 1)}</span>
            <button type="button" class="photo-slot-remove" data-remove-photo="${i}" aria-label="Remove photo ${i + 1}">
              <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">close</span>
            </button>
          </div>
        `;
      }
      return `
        <button type="button" class="photo-add-btn trigger-upload-btn">
          <span class="material-symbols-outlined primary-text" style="font-size:24px;" aria-hidden="true">add_a_photo</span>
          <span class="t-label-md">Add Photo ${i + 1}</span>
        </button>
      `;
    }).join('');

    appEl.innerHTML = `
      <header class="top-header">
        <div class="header-left">
          <button id="add-back-btn" type="button" class="btn-icon" aria-label="Back to profiles">
            <span class="material-symbols-outlined" style="font-size:22px;" aria-hidden="true">arrow_back</span>
          </button>
          <div style="display:flex;flex-direction:column;">
            <h1 class="t-title-lg">Add New Profile</h1>
            <span class="t-label-md muted">Reviewed by admin before publishing</span>
          </div>
        </div>
        ${renderThemeButton()}
      </header>

      <main class="main-content">
        <div class="tint-box">
          <span class="material-symbols-outlined" style="font-size:22px;margin-top:2px;" aria-hidden="true">verified_user</span>
          <p class="t-body-md">
            New profiles require community admin approval. Phone numbers and addresses stay hidden until an admin approves a contact request.
          </p>
        </div>

        <form id="add-profile-form" style="display:flex;flex-direction:column;gap:18px;">
          <section class="card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <h2 class="t-headline-md">1. Photos (2–4)</h2>
              <span class="t-label-md primary-text tabular-nums">${photos.length} of 4 added</span>
            </div>
            <p class="t-body-md muted">Upload 2 to 4 clear, recent family or portrait photos.</p>
            <input id="photo-file-input" type="file" accept="image/*" multiple hidden>
            <div class="grid-2">${slots}</div>
            <button id="fill-demo-photos-btn" type="button" class="btn btn-subtle btn-sm">
              <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">photo_library</span>
              <span>Fill 2 Sample Photos (Quick Test)</span>
            </button>
          </section>

          <section class="card">
            <h2 class="t-headline-md">2. Basic &amp; Community</h2>
            <label class="field">
              <span class="t-label-lg">Full Name *</span>
              <input id="f-name" class="input" type="text" required placeholder="e.g. Aditya Deshpande">
            </label>
            <div class="grid-2">
              <label class="field">
                <span class="t-label-lg">Profile For *</span>
                <select id="f-gender" class="select" style="min-height:52px;">
                  <option value="Bride">Bride</option>
                  <option value="Groom">Groom</option>
                </select>
              </label>
              <label class="field">
                <span class="t-label-lg">Age (Years) *</span>
                <input id="f-age" class="input tabular-nums" type="number" min="18" max="80" required placeholder="27">
              </label>
            </div>
            <div class="grid-2">
              <label class="field">
                <span class="t-label-lg">Height</span>
                <input id="f-height" class="input tabular-nums" type="text" placeholder="5' 8&quot;">
              </label>
              <label class="field">
                <span class="t-label-lg">Current City *</span>
                <input id="f-city" class="input" type="text" required placeholder="Bengaluru">
              </label>
            </div>
            <div class="grid-2">
              <label class="field">
                <span class="t-label-lg">Gotra *</span>
                <select id="f-gotra" class="select" style="min-height:52px;">
                  ${GOTRAS.map((g) => `<option ${g === 'Kashyapa' ? 'selected' : ''}>${esc(g)}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span class="t-label-lg">Matha *</span>
                <select id="f-matha" class="select" style="min-height:52px;">
                  <option>Uttaradi Matha</option>
                  <option>Raghavendra Matha</option>
                  <option>Vyasaraja Matha</option>
                  <option>Puttige / Udupi</option>
                </select>
              </label>
            </div>
            <label class="field">
              <span class="t-label-lg">Nakshatra &amp; Rashi</span>
              <input id="f-nakshatra" class="input" type="text" placeholder="e.g. Rohini, Vrishabha">
            </label>
            <div class="grid-2">
              <label class="field">
                <span class="t-label-lg">Mother Tongue</span>
                <select id="f-tongue" class="select" style="min-height:52px;">
                  ${MOTHER_TONGUES.map((lang) => `<option ${lang === 'Kannada' ? 'selected' : ''}>${esc(lang)}</option>`).join('')}
                </select>
              </label>
              <label class="field">
                <span class="t-label-lg">Languages Spoken</span>
                <input id="f-langs" class="input" type="text" placeholder="Kannada, English, Hindi">
              </label>
            </div>
          </section>

          <section class="card">
            <h2 class="t-headline-md">3. Education &amp; Bio</h2>
            <label class="field">
              <span class="t-label-lg">Education &amp; Degree *</span>
              <input id="f-education" class="input" type="text" required placeholder="e.g. B.E. / M.Tech (CS)">
            </label>
            <div class="grid-2">
              <label class="field">
                <span class="t-label-lg">Profession</span>
                <input id="f-profession" class="input" type="text" placeholder="Software Engineer">
              </label>
              <label class="field">
                <span class="t-label-lg">Family Hometown</span>
                <input id="f-origin" class="input" type="text" placeholder="Dharwad">
              </label>
            </div>
            <label class="field">
              <span class="t-label-lg">Short Family &amp; Personal Bio *</span>
              <textarea id="f-bio" class="textarea" required placeholder="Mention family background, hometown, values, and preferences..."></textarea>
            </label>
          </section>

          <section class="card">
            <h2 class="t-headline-md">4. Parents Details</h2>
            <div class="sub-box">
              <span class="t-title-md primary-text">Father</span>
              <input id="f-father-name" class="input" style="min-height:46px;" type="text" placeholder="Father's Name (e.g. Sri Prakash Kulkarni)">
              <div class="grid-2">
                <input id="f-father-occ" class="input" style="min-height:46px;" type="text" placeholder="Occupation">
                <input id="f-father-city" class="input" style="min-height:46px;" type="text" placeholder="City">
              </div>
            </div>
            <div class="sub-box">
              <span class="t-title-md primary-text">Mother</span>
              <input id="f-mother-name" class="input" style="min-height:46px;" type="text" placeholder="Mother's Name (e.g. Smt. Vidya Kulkarni)">
              <div class="grid-2">
                <input id="f-mother-occ" class="input" style="min-height:46px;" type="text" placeholder="Occupation">
                <input id="f-mother-city" class="input" style="min-height:46px;" type="text" placeholder="City">
              </div>
            </div>
          </section>

          <section class="card">
            <div style="display:flex;flex-direction:column;gap:4px;">
              <h2 class="t-headline-md">5. Verified Contact &amp; Address</h2>
              <p class="t-body-md muted">Used by admins for verification. Shared only when an admin approves a family's request.</p>
            </div>
            <label class="field">
              <span class="t-label-lg">Parent / Guardian Mobile *</span>
              <div class="input-icon-wrap">
                <span class="material-symbols-outlined" aria-hidden="true">call</span>
                <input id="f-phone" class="input input-mono tabular-nums" type="tel" inputmode="numeric" required placeholder="+91 98450 12345">
              </div>
            </label>
            <label class="field">
              <span class="t-label-lg">Full Residential Address *</span>
              <textarea id="f-address" class="textarea" required placeholder="House No., Street, Area, City, PIN Code"></textarea>
            </label>
          </section>

          <button id="submit-profile-btn" type="submit" class="btn btn-primary btn-lg" ${state.addForm.uploading ? 'disabled' : ''}>
            <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">send</span>
            <span>${state.addForm.uploading ? 'Uploading Photos…' : 'Submit Profile for Approval'}</span>
          </button>
        </form>
      </main>
    `;

    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      render();
    });
    document.getElementById('add-back-btn').addEventListener('click', () => navigate('browse'));

    const fileInput = document.getElementById('photo-file-input');
    document.querySelectorAll('.trigger-upload-btn').forEach((btn) => {
      btn.addEventListener('click', () => fileInput.click());
    });

    fileInput.addEventListener('change', async () => {
      const files = Array.from(fileInput.files || []);
      if (!files.length) return;
      state.addForm.uploading = true;
      render();
      try {
        for (const file of files) {
          if (state.addForm.photos.length >= 4) break;
          const dataUrl = await readFileAsDataUrl(file);
          const up = await api('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({ filename: file.name, dataUrl })
          });
          state.addForm.photos.push(up.url);
        }
      } catch (e) {
        showToast(e.message);
      } finally {
        state.addForm.uploading = false;
        render();
      }
    });

    document.querySelectorAll('[data-remove-photo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-remove-photo'));
        state.addForm.photos.splice(idx, 1);
        render();
      });
    });

    document.getElementById('fill-demo-photos-btn').addEventListener('click', () => {
      state.addForm.photos = [
        '/assets/profiles/karthik_portrait_1.jpg',
        '/assets/profiles/ananya_portrait_2.jpg'
      ];
      render();
    });

    document.getElementById('add-profile-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (state.addForm.photos.length < 2 || state.addForm.photos.length > 4) {
        showToast('Please add between 2 and 4 photos.');
        return;
      }
      const payload = {
        photos: state.addForm.photos,
        fullName: document.getElementById('f-name').value.trim(),
        gender: document.getElementById('f-gender').value,
        age: document.getElementById('f-age').value,
        height: document.getElementById('f-height').value.trim(),
        city: document.getElementById('f-city').value.trim(),
        gotra: document.getElementById('f-gotra').value,
        matha: document.getElementById('f-matha').value,
        nakshatraRashi: document.getElementById('f-nakshatra').value.trim(),
        motherTongue: document.getElementById('f-tongue').value,
        languagesSpoken: document.getElementById('f-langs').value.trim(),
        education: document.getElementById('f-education').value.trim(),
        profession: document.getElementById('f-profession').value.trim(),
        familyOrigin: document.getElementById('f-origin').value.trim(),
        bio: document.getElementById('f-bio').value.trim(),
        fatherName: document.getElementById('f-father-name').value.trim(),
        fatherOccupation: document.getElementById('f-father-occ').value.trim(),
        fatherCity: document.getElementById('f-father-city').value.trim(),
        motherName: document.getElementById('f-mother-name').value.trim(),
        motherOccupation: document.getElementById('f-mother-occ').value.trim(),
        motherCity: document.getElementById('f-mother-city').value.trim(),
        contactPhone: document.getElementById('f-phone').value.trim(),
        residentialAddress: document.getElementById('f-address').value.trim()
      };
      try {
        const res = await api('/api/profiles', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        state.addForm.photos = [];
        state.addForm.submittedProfile = res.profile;
        render();
        window.scrollTo(0, 0);
      } catch (e) {
        showToast(e.message);
      }
    });
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });
  }

  // --- SCREEN 7: ABOUT US & ADMIN CONTACT ---
  function renderAbout() {
    appEl.className = 'app-shell';
    appEl.innerHTML = `
      <header class="top-header">
        <div class="header-left">
          <button id="about-back-btn" type="button" class="btn-icon" aria-label="Back to profiles">
            <span class="material-symbols-outlined" style="font-size:22px;" aria-hidden="true">arrow_back</span>
          </button>
          <div style="display:flex;flex-direction:column;">
            <h1 class="t-title-lg">About Us</h1>
            <span class="t-label-md muted">Community trust &amp; admin helpdesk</span>
          </div>
        </div>
        ${renderThemeButton()}
      </header>

      <main class="main-content">
        <section class="card">
          <div style="display:flex;align-items:center;gap:12px;">
            <div style="width:44px;height:44px;border-radius:9999px;background:var(--primary-tint);color:var(--on-primary-tint);display:flex;align-items:center;justify-content:center;">
              <span class="material-symbols-outlined" style="font-size:22px;" aria-hidden="true">temple_hindu</span>
            </div>
            <div>
              <h2 class="t-headline-md">Madhwa Vivaha</h2>
              <span class="t-label-md primary-text">Community Matrimony Initiative</span>
            </div>
          </div>
          <p class="t-body-lg">
            A simple, senior-citizen-friendly platform built for Madhwa families to connect with dignity and trust. Every profile, address, and contact request is personally verified by our volunteer community admins.
          </p>
        </section>

        <section class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <h2 class="t-headline-md">Admin Contact Details</h2>
            <span class="badge badge-success">
              <span class="material-symbols-outlined" style="font-size:14px;" aria-hidden="true">verified_user</span>
              <span>Official</span>
            </span>
          </div>
          <div class="sub-box" style="gap:12px;">
            <div style="display:flex;gap:10px;">
              <span class="material-symbols-outlined primary-text" style="font-size:20px;margin-top:2px;" aria-hidden="true">person</span>
              <div>
                <div class="t-label-sm muted">Lead Community Admin</div>
                <div class="t-body-lg">Sri Narahari Rao</div>
              </div>
            </div>
            <div class="divider-top" style="display:flex;gap:10px;">
              <span class="material-symbols-outlined primary-text" style="font-size:20px;margin-top:2px;" aria-hidden="true">mail</span>
              <div>
                <div class="t-label-sm muted">Admin Email ID</div>
                <div class="t-mono primary-text" style="word-break:break-all;">admin@madhwavivaha.org</div>
              </div>
            </div>
            <div class="divider-top" style="display:flex;gap:10px;">
              <span class="material-symbols-outlined primary-text" style="font-size:20px;margin-top:2px;" aria-hidden="true">call</span>
              <div>
                <div class="t-label-sm muted">Admin Helpline (Mon–Sat, 10 AM – 6 PM)</div>
                <div class="t-mono tabular-nums">+91 80 2661 4820</div>
              </div>
            </div>
            <div class="divider-top" style="display:flex;gap:10px;">
              <span class="material-symbols-outlined primary-text" style="font-size:20px;margin-top:2px;" aria-hidden="true">location_on</span>
              <div>
                <div class="t-label-sm muted">Office Address</div>
                <div class="t-body-md">Sri Raghavendra Seva Trust, #18, Bull Temple Road, Basavanagudi, Bengaluru 560004</div>
              </div>
            </div>
          </div>
          <a href="mailto:admin@madhwavivaha.org" class="btn btn-primary btn-lg">
            <span class="material-symbols-outlined" style="font-size:20px;" aria-hidden="true">mail</span>
            <span>Email Community Admin</span>
          </a>
          <button id="copy-admin-email-btn" type="button" class="btn btn-secondary btn-lg">
            <span class="material-symbols-outlined" style="font-size:18px;" aria-hidden="true">content_copy</span>
            <span id="copy-admin-email-label">Copy Email Address</span>
          </button>
        </section>

        ${state.user ? `
          <section class="card">
            <h2 class="t-title-md">Signed-In Account</h2>
            <p class="t-body-md muted tabular-nums">${esc(state.user.name)} (${esc(state.user.phone)}) • Role: ${esc(state.user.role)}</p>
            <button id="logout-btn" type="button" class="btn btn-danger btn-lg">Sign Out</button>
          </section>
        ` : ''}
      </main>
    `;

    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      render();
    });
    document.getElementById('about-back-btn').addEventListener('click', () => navigate('browse'));
    document.getElementById('copy-admin-email-btn').addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText('admin@madhwavivaha.org').catch(() => {});
      }
      document.getElementById('copy-admin-email-label').textContent = 'Email Copied';
      showToast('Copied admin@madhwavivaha.org');
    });
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', performLogout);
    }
  }

  function bindBottomNav() {
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.getAttribute('data-nav')));
    });
  }

  function render() {
    if (!state.user && state.screen !== 'login') {
      state.screen = 'login';
    }
    switch (state.screen) {
      case 'login': return renderLogin();
      case 'browse': return renderBrowse();
      case 'detail': return renderDetail();
      case 'requests': return renderRequests();
      case 'admin': return renderAdmin();
      case 'add': return renderAddProfile();
      case 'about': return renderAbout();
      default: return renderLogin();
    }
  }

  async function init() {
    applyTheme(state.theme);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    if (state.token) {
      try {
        const me = await api('/api/auth/me');
        state.user = me.user;
        state.screen = 'browse';
        await loadBrowseProfiles();
      } catch (_) {
        state.token = '';
        localStorage.removeItem(STORAGE_TOKEN);
        state.screen = 'login';
      }
    }
    render();
  }

  init();
})();
