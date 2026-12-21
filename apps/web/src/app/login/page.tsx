'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isValidIndianPhone } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type UserProfile } from '@/lib/api';
import { useApp } from '@/lib/context';
import { ThemeToggleButton } from '@/components/Shell';

export default function LoginPage() {
  const router = useRouter();
  const { user, authLoading, setUser, setAdminCounts, showToast } = useApp();

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');

  // Sign In state
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [demoCode, setDemoCode] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [signinBlockedMsg, setSigninBlockedMsg] = useState('');
  const [signinIsAdmin, setSigninIsAdmin] = useState(false);

  // Sign Up request state
  const [signupPhone, setSignupPhone] = useState('');
  const [signupName, setSignupName] = useState('');
  const [referredBy, setReferredBy] = useState('');
  const [signupSubmitted, setSignupSubmitted] = useState<{
    phone: string;
    name: string;
    message: string;
  } | null>(null);

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace('/browse');
    }
  }, [authLoading, user, router]);

  const phoneValid = isValidIndianPhone(phone);
  const signupPhoneValid = isValidIndianPhone(signupPhone);

  async function handleSendOtp() {
    if (!phoneValid || busy) return;
    setBusy(true);
    setSigninBlockedMsg('');
    setSigninIsAdmin(false);
    try {
      const res = await apiFetch<{
        ok: boolean;
        phone: string;
        demoCode?: string;
      }>('/api/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phone.trim() })
      });
      setPhone(res.phone);
      setDemoCode(res.demoCode || '');
      setOtpInput('');
      setStep('otp');
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 403) {
        setSigninBlockedMsg(err.message);
        setSigninIsAdmin(err.message.includes('/admin/login'));
      }
      showToast(err.message || 'Failed to send SMS code.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        user: UserProfile;
        adminCounts: AdminCounts;
      }>('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          phone,
          code: otpInput.trim()
        })
      });
      setUser(res.user);
      setAdminCounts(res.adminCounts);
      showToast(`Welcome, ${res.user.name}`);
      router.push('/browse');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignupRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!signupPhoneValid || busy) return;
    if (signupName.trim().length < 2) {
      showToast('Please enter your full name (at least 2 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        phone: string;
        name: string;
        message: string;
      }>('/api/auth/signup-request', {
        method: 'POST',
        body: JSON.stringify({
          phone: signupPhone.trim(),
          name: signupName.trim(),
          referredBy: referredBy.trim()
        })
      });
      setSignupSubmitted({
        phone: res.phone,
        name: res.name,
        message: res.message
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to submit sign-up request.');
    } finally {
      setBusy(false);
    }
  }

  function switchToSignup(prefillPhone?: string) {
    setAuthTab('signup');
    setSignupSubmitted(null);
    if (prefillPhone && isValidIndianPhone(prefillPhone)) {
      setSignupPhone(prefillPhone);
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
                <span className="badge badge-tint">
                  <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                    temple_hindu
                  </span>
                  <span>Madhwa Vivaha</span>
                </span>
                <span className="badge badge-success">
                  <span className="material-symbols-outlined" style={{ fontSize: 15 }} aria-hidden="true">
                    lock
                  </span>
                  <span>Verified Closed Community</span>
                </span>
              </div>
              <ThemeToggleButton />
            </div>
            <h1 className="t-display">Simple, trusted community matrimony</h1>
            <p className="t-body-lg muted">
              Private Madhwa community portal. New registrations are activated only after personal verification by our community admin.
            </p>
          </header>

          <div role="tablist" className="segmented-2x2" aria-label="Sign in or sign up">
            <button
              id="tab-signin"
              type="button"
              role="tab"
              aria-selected={authTab === 'signin'}
              className={`seg-btn ${authTab === 'signin' ? 'active' : ''}`}
              onClick={() => {
                setAuthTab('signin');
                setSigninBlockedMsg('');
              }}
            >
              Sign In
            </button>
            <button
              id="tab-signup"
              type="button"
              role="tab"
              aria-selected={authTab === 'signup'}
              className={`seg-btn ${authTab === 'signup' ? 'active' : ''}`}
              onClick={() => switchToSignup()}
            >
              Sign Up
            </button>
          </div>

          {authTab === 'signin' ? (
            step === 'phone' ? (
              <section className="card">
                <label className="field">
                  <span className="t-label-lg">Registered Indian Mobile Number *</span>
                  <div className="input-icon-wrap">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      call
                    </span>
                    <input
                      id="login-phone-input"
                      className="input input-mono tabular-nums"
                      type="tel"
                      inputMode="numeric"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setSigninBlockedMsg('');
                        setSigninIsAdmin(false);
                      }}
                      placeholder="+91 98450 12345"
                    />
                  </div>
                  <span
                    id="phone-validation-hint"
                    className={`t-body-md ${phone.trim() && !phoneValid ? 'error-text' : phoneValid ? 'primary-text' : 'muted'}`}
                  >
                    {!phone.trim()
                      ? 'Enter your admin-approved 10-digit Indian mobile number.'
                      : !phoneValid
                        ? 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8, or 9).'
                        : 'Valid Indian mobile number. Ready to verify.'}
                  </span>
                </label>

                {signinBlockedMsg ? (
                  <div className="alert-banner alert-warning" style={{ flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 20, marginTop: 2 }} aria-hidden="true">
                        verified_user
                      </span>
                      <p className="t-body-md">{signinBlockedMsg}</p>
                    </div>
                    {signinIsAdmin ? (
                      <Link href="/admin/login" className="btn btn-primary btn-sm">
                        Go to Admin Sign In
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => switchToSignup(phone)}
                      >
                        Go to Sign Up Form
                      </button>
                    )}
                  </div>
                ) : null}

                <button
                  id="send-otp-btn"
                  type="button"
                  className="btn btn-primary btn-lg"
                  disabled={!phoneValid || busy}
                  onClick={handleSendOtp}
                >
                  {busy ? 'Sending…' : 'Send SMS Code'}
                </button>

                <div className="divider-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="t-body-md muted">New to Madhwa Vivaha?</span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      onClick={() => switchToSignup(phone)}
                    >
                      Request Sign Up
                    </button>
                    <Link href="/admin/login" className="btn btn-subtle btn-sm">
                      Admin Sign In
                    </Link>
                  </div>
                </div>
              </section>
            ) : (
              <section className="card">
                {demoCode ? (
                  <div className="tint-box" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 20, marginTop: 2 }} aria-hidden="true">
                        sms
                      </span>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span className="t-label-md">Demo SMS Received</span>
                        <span className="t-body-md">
                          Your Madhwa Vivaha code is <strong className="t-mono tabular-nums">{demoCode}</strong>
                        </span>
                      </div>
                    </div>
                    <button
                      id="autofill-otp-btn"
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setOtpInput(demoCode)}
                    >
                      Fill
                    </button>
                  </div>
                ) : null}

                <label className="field">
                  <span className="t-label-lg">Enter 6-Digit SMS Code *</span>
                  <input
                    id="login-otp-input"
                    className="input input-mono tabular-nums"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="482910"
                    style={{ letterSpacing: 4 }}
                  />
                  <span className="t-body-md muted">
                    Sent to <span className="tabular-nums">{phone}</span>
                  </span>
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button
                    id="verify-otp-btn"
                    type="button"
                    className="btn btn-primary btn-lg"
                    disabled={busy}
                    onClick={handleVerifyOtp}
                  >
                    {busy ? 'Verifying…' : 'Verify & Enter App'}
                  </button>
                  <button
                    id="change-phone-btn"
                    type="button"
                    className="btn btn-subtle btn-lg"
                    onClick={() => {
                      setStep('phone');
                      setDemoCode('');
                    }}
                  >
                    Change Mobile Number
                  </button>
                </div>
              </section>
            )
          ) : signupSubmitted ? (
            <section className="card">
              <div
                className="alert-banner alert-success"
                style={{ padding: 18, borderRadius: 16, flexDirection: 'column', gap: 10 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 24 }} aria-hidden="true">
                    mark_email_read
                  </span>
                  <h2 className="t-title-lg">Sign-Up Request Submitted</h2>
                </div>
                <p className="t-body-lg">
                  Thank you, <strong>{signupSubmitted.name}</strong>! Our community admin will contact you on{' '}
                  <strong className="t-mono tabular-nums">{signupSubmitted.phone}</strong> for verification before activating your account.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => {
                  setSignupSubmitted(null);
                  setAuthTab('signin');
                  setPhone(signupSubmitted.phone);
                }}
              >
                Back to Sign In
              </button>
            </section>
          ) : (
            <section className="card">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <h2 className="t-title-lg">Request Community Membership</h2>
                <p className="t-body-md muted">
                  Because this is a closed community, our admin verifies every new member before login is enabled.
                </p>
              </div>

              <form onSubmit={handleSignupRequest} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <label className="field">
                  <span className="t-label-lg">Indian Mobile Number *</span>
                  <div className="input-icon-wrap">
                    <span className="material-symbols-outlined" aria-hidden="true">
                      call
                    </span>
                    <input
                      id="signup-phone-input"
                      className="input input-mono tabular-nums"
                      type="tel"
                      inputMode="numeric"
                      required
                      value={signupPhone}
                      onChange={(e) => setSignupPhone(e.target.value)}
                      placeholder="+91 98450 12345"
                    />
                  </div>
                  <span
                    className={`t-body-md ${signupPhone.trim() && !signupPhoneValid ? 'error-text' : signupPhoneValid ? 'primary-text' : 'muted'}`}
                  >
                    {!signupPhone.trim()
                      ? 'Our admin will call this number for verification.'
                      : !signupPhoneValid
                        ? 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8, or 9).'
                        : 'Valid Indian mobile number.'}
                  </span>
                </label>

                <label className="field">
                  <span className="t-label-lg">Full Name *</span>
                  <input
                    id="signup-name-input"
                    className="input"
                    type="text"
                    required
                    value={signupName}
                    onChange={(e) => setSignupName(e.target.value)}
                    placeholder="e.g. Ramesh Kulkarni"
                  />
                </label>

                <label className="field">
                  <span className="t-label-lg">Referred By Name (Optional)</span>
                  <input
                    id="signup-referred-input"
                    className="input"
                    type="text"
                    value={referredBy}
                    onChange={(e) => setReferredBy(e.target.value)}
                    placeholder="Name of community member or family who referred you"
                  />
                </label>

                <button
                  id="submit-signup-btn"
                  type="submit"
                  className="btn btn-primary btn-lg"
                  disabled={!signupPhoneValid || busy}
                >
                  {busy ? 'Submitting…' : 'Submit Sign Up Request'}
                </button>
              </form>
            </section>
          )}
        </main>

        <footer className="sub-box" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <span className="material-symbols-outlined primary-text" style={{ fontSize: 22, marginTop: 2 }} aria-hidden="true">
            verified_user
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="t-label-md">Admin-Moderated Closed Community</span>
            <p className="t-body-md muted">
              New member sign-ups, profiles, and contact requests are reviewed by our community admin to prevent misuse.
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
