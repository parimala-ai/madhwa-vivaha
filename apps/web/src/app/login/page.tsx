'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isValidIndianPhone } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type UserProfile } from '@/lib/api';
import { useApp } from '@/lib/context';
import { ThemeToggleButton } from '@/components/Shell';

export default function LoginPage() {
  const router = useRouter();
  const { user, authLoading, setUser, setAdminCounts, showToast } = useApp();

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [demoCode, setDemoCode] = useState('');
  const [isNewUser, setIsNewUser] = useState(false);
  const [fullName, setFullName] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace('/browse');
    }
  }, [authLoading, user, router]);

  const phoneValid = isValidIndianPhone(phone);

  async function handleSendOtp() {
    if (!phoneValid || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        phone: string;
        isNewUser: boolean;
        demoCode?: string;
      }>('/api/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phone.trim() })
      });
      setPhone(res.phone);
      setDemoCode(res.demoCode || '');
      setIsNewUser(Boolean(res.isNewUser));
      setFullName('');
      setOtpInput('');
      setStep('otp');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to send SMS code.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp() {
    if (busy) return;
    if (isNewUser && fullName.trim().length < 2) {
      showToast('Please enter your full name for first-time registration.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        user: UserProfile;
        adminCounts: AdminCounts;
      }>('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          phone,
          code: otpInput.trim(),
          name: isNewUser ? fullName.trim() : undefined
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
        <main style={{ display: 'flex', flexDirection: 'column', gap: 22, paddingTop: 12 }}>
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
                    volunteer_activism
                  </span>
                  <span>100% Free • Community Trusted</span>
                </span>
              </div>
              <ThemeToggleButton />
            </div>
            <h1 className="t-display">Simple, trusted community matrimony</h1>
            <p className="t-body-lg muted">
              Sign in with your Indian mobile number. Completely free for all Madhwa families, with no passwords to remember.
            </p>
          </header>

          {step === 'phone' ? (
            <section className="card">
              <label className="field">
                <span className="t-label-lg">Indian Mobile Number *</span>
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
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98450 12345"
                  />
                </div>
                <span
                  id="phone-validation-hint"
                  className={`t-body-md ${phone.trim() && !phoneValid ? 'error-text' : phoneValid ? 'primary-text' : 'muted'}`}
                >
                  {!phone.trim()
                    ? 'Demo SMS OTP is enabled only after entering a valid Indian mobile number.'
                    : !phoneValid
                      ? 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8, or 9).'
                      : 'Valid Indian mobile number. Ready to send SMS code.'}
                </span>
              </label>

              <button
                id="send-otp-btn"
                type="button"
                className="btn btn-primary btn-lg"
                disabled={!phoneValid || busy}
                onClick={handleSendOtp}
              >
                {busy ? 'Sending…' : 'Send SMS Code'}
              </button>

              <div className="divider-top">
                <span className="t-body-md muted">
                  Demo directory: Member <span className="t-mono tabular-nums">+91 98450 22190</span> • Admin{' '}
                  <span className="t-mono tabular-nums">+91 98450 00001</span> (or enter any new Indian number).
                </span>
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

              {isNewUser ? (
                <label className="field">
                  <span className="t-label-lg">Your Full Name *</span>
                  <input
                    id="login-name-input"
                    className="input"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Ramesh Kulkarni"
                    required
                  />
                  <span className="t-body-md muted">
                    First time using this mobile number — please tell us your name.
                  </span>
                </label>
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
                    setIsNewUser(false);
                  }}
                >
                  Change Mobile Number
                </button>
              </div>
            </section>
          )}
        </main>

        <footer className="sub-box" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <span className="material-symbols-outlined primary-text" style={{ fontSize: 22, marginTop: 2 }} aria-hidden="true">
            verified_user
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="t-label-md">Admin-Moderated Community</span>
            <p className="t-body-md muted">
              Every new profile and contact request is reviewed by a community admin to prevent misuse.
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
