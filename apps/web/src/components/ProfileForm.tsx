'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GOTRAS, MATHAS, MOTHER_TONGUES } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type ProfileDetail } from '@/lib/api';
import { useApp } from '@/lib/context';
import { SignOutButton, ThemeToggleButton } from '@/components/Shell';

interface UploadedItem {
  storageKey: string;
  url: string;
}

interface InviteInfo {
  inviteeName: string;
  note?: string;
  remainingUses: number;
}

interface ProfileFormProps {
  mode: 'create' | 'edit' | 'invite';
  initialProfile?: ProfileDetail;
  inviteToken?: string;
  inviteInfo?: InviteInfo;
}

export function ProfileForm({ mode, initialProfile, inviteToken, inviteInfo }: ProfileFormProps) {
  const router = useRouter();
  const { user, authLoading, setAdminCounts, showToast } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isEdit = mode === 'edit' && Boolean(initialProfile);
  const isInvite = mode === 'invite' && Boolean(inviteToken);

  const [photos, setPhotos] = useState<UploadedItem[]>(() =>
    initialProfile?.photoItems?.length
      ? initialProfile.photoItems
      : (initialProfile?.photos || []).map((url) => ({ storageKey: url, url }))
  );
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedProfile, setSubmittedProfile] = useState<ProfileDetail | null>(null);
  const [inviteSubmitted, setInviteSubmitted] = useState<{
    profileCode: string;
    fullName: string;
    remainingUses: number;
    message: string;
  } | null>(null);

  const [fullName, setFullName] = useState(initialProfile?.fullName ?? '');
  const [gender, setGender] = useState<'BRIDE' | 'GROOM'>(initialProfile?.gender ?? 'BRIDE');
  const [age, setAge] = useState(initialProfile ? String(initialProfile.age) : '');
  const [height, setHeight] = useState(initialProfile?.height ?? '');
  const [city, setCity] = useState(initialProfile?.city ?? '');
  const [gotra, setGotra] = useState(initialProfile?.gotra ?? 'Kashyapa');
  const [matha, setMatha] = useState<string>(initialProfile?.matha ?? MATHAS[0]);
  const [nakshatraRashi, setNakshatraRashi] = useState(
    initialProfile?.nakshatraRashi === 'Not specified' ? '' : (initialProfile?.nakshatraRashi ?? '')
  );
  const [motherTongue, setMotherTongue] = useState(initialProfile?.motherTongue ?? 'Kannada');
  const [languagesSpoken, setLanguagesSpoken] = useState(initialProfile?.languagesSpoken ?? '');
  const [education, setEducation] = useState(initialProfile?.education ?? '');
  const [profession, setProfession] = useState(initialProfile?.profession ?? '');
  const [familyOrigin, setFamilyOrigin] = useState(initialProfile?.familyOrigin ?? '');
  const [bio, setBio] = useState(initialProfile?.bio ?? '');
  const [fatherName, setFatherName] = useState(initialProfile?.fatherName ?? '');
  const [fatherOccupation, setFatherOccupation] = useState(initialProfile?.fatherOccupation ?? '');
  const [fatherCity, setFatherCity] = useState(initialProfile?.fatherCity ?? '');
  const [motherName, setMotherName] = useState(initialProfile?.motherName ?? '');
  const [motherOccupation, setMotherOccupation] = useState(initialProfile?.motherOccupation ?? '');
  const [motherCity, setMotherCity] = useState(initialProfile?.motherCity ?? '');
  const [contactPhone, setContactPhone] = useState(initialProfile?.contactPhone ?? '');
  const [residentialAddress, setResidentialAddress] = useState(
    initialProfile?.residentialAddress ?? ''
  );

  useEffect(() => {
    if (isInvite) return;
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [isInvite, authLoading, user, router]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const uploadPath = isInvite
        ? `/api/invites/${encodeURIComponent(inviteToken!)}/uploads`
        : '/api/uploads';
      const next: UploadedItem[] = [];
      for (const file of files) {
        if (photos.length + next.length >= 4) break;
        const fd = new FormData();
        fd.append('file', file);
        const res = await apiFetch<{ storageKey: string; url: string }>(uploadPath, {
          method: 'POST',
          body: fd
        });
        next.push({ storageKey: res.storageKey, url: res.url });
      }
      setPhotos((prev) => [...prev, ...next].slice(0, 4));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function makePrimaryPhoto(index: number) {
    if (index <= 0 || index >= photos.length) return;
    setPhotos((prev) => {
      const selected = prev[index];
      return [selected, ...prev.filter((_, i) => i !== index)];
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (photos.length < 2 || photos.length > 4) {
      showToast('Please include between 2 and 4 photos.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        fullName,
        gender,
        age: Number(age),
        height: height || "5' 6\"",
        city,
        gotra,
        matha,
        nakshatraRashi: nakshatraRashi || 'Not specified',
        motherTongue,
        languagesSpoken: languagesSpoken || `${motherTongue}, English`,
        education,
        profession,
        familyOrigin,
        bio,
        fatherName,
        fatherOccupation,
        fatherCity,
        motherName,
        motherOccupation,
        motherCity,
        contactPhone,
        residentialAddress,
        photoKeys: photos.map((p) => p.storageKey)
      };

      if (isInvite && inviteToken) {
        const res = await apiFetch<{
          profileCode: string;
          fullName: string;
          remainingUses: number;
          message: string;
        }>(`/api/invites/${encodeURIComponent(inviteToken)}/submit`, {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        setInviteSubmitted(res);
        window.scrollTo(0, 0);
        return;
      }

      if (isEdit && initialProfile) {
        const res = await apiFetch<{ profile: ProfileDetail; adminCounts: AdminCounts }>(
          `/api/profiles/${encodeURIComponent(initialProfile.id)}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload)
          }
        );
        setAdminCounts(res.adminCounts);
        showToast(
          user?.role === 'ADMIN'
            ? 'Profile changes saved.'
            : 'Profile updated and sent for admin approval.'
        );
        router.push(`/profile/${encodeURIComponent(res.profile.id)}`);
        return;
      }

      const res = await apiFetch<{ profile: ProfileDetail; adminCounts: AdminCounts }>(
        '/api/profiles',
        {
          method: 'POST',
          body: JSON.stringify(payload)
        }
      );
      setAdminCounts(res.adminCounts);
      setSubmittedProfile(res.profile);
      window.scrollTo(0, 0);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSubmitting(false);
    }
  }

  if (inviteSubmitted) {
    return (
      <div className="app-shell">
        <header className="top-header">
          <div className="header-left">
            <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
              temple_hindu
            </span>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <h1 className="t-title-lg">Profile Submitted</h1>
              <span className="t-label-md muted">{inviteSubmitted.profileCode}</span>
            </div>
          </div>
          <ThemeToggleButton />
        </header>
        <main className="main-content">
          <div
            className="alert-banner alert-success"
            style={{ padding: 20, borderRadius: 20, flexDirection: 'column', gap: 12 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26 }} aria-hidden="true">
                task_alt
              </span>
              <h2 className="t-title-lg">Thank You, {inviteInfo?.inviteeName}!</h2>
            </div>
            <p className="t-body-lg">{inviteSubmitted.message}</p>
            <p className="t-body-md muted">
              Your details remain private and will only be reviewed by Community Admin (Ashwini) before our launch.
            </p>
            {inviteSubmitted.remainingUses > 0 ? (
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => {
                  setInviteSubmitted(null);
                  setPhotos([]);
                  setFullName('');
                  setAge('');
                  setBio('');
                  setContactPhone('');
                  setResidentialAddress('');
                }}
              >
                Add Another Profile ({inviteSubmitted.remainingUses} left)
              </button>
            ) : null}
          </div>
        </main>
      </div>
    );
  }

  if (submittedProfile) {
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
              <h1 className="t-title-lg">Profile Submitted</h1>
              <span className="t-label-md muted">{submittedProfile.id}</span>
            </div>
          </div>
          <div className="header-actions">
            <ThemeToggleButton />
            <SignOutButton />
          </div>
        </header>
        <main className="main-content">
          <div
            className="alert-banner alert-warning"
            style={{ padding: 20, borderRadius: 20, flexDirection: 'column', gap: 12 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26 }} aria-hidden="true">
                hourglass_top
              </span>
              <h2 className="t-title-lg">Submitted for Admin Approval</h2>
            </div>
            <p className="t-body-lg">
              Thank you! Profile{' '}
              <strong>
                {submittedProfile.fullName} ({submittedProfile.id})
              </strong>{' '}
              is now in the community admin verification queue. Once verified, it will appear in Browse.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Link href="/browse" className="btn btn-primary btn-lg">
                Return to Profiles
              </Link>
              <Link
                href={`/profile/${encodeURIComponent(submittedProfile.id)}/edit`}
                className="btn btn-subtle btn-lg"
              >
                Edit Profile
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const backHref =
    isEdit && initialProfile ? `/profile/${encodeURIComponent(initialProfile.id)}` : '/browse';

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="header-left">
          {!isInvite ? (
            <Link href={backHref} className="btn-icon" aria-label="Back">
              <span className="material-symbols-outlined" style={{ fontSize: 22 }} aria-hidden="true">
                arrow_back
              </span>
            </Link>
          ) : (
            <span className="material-symbols-outlined primary-text" style={{ fontSize: 22 }} aria-hidden="true">
              temple_hindu
            </span>
          )}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <h1 className="t-title-lg">
              {isEdit ? 'Edit Profile' : isInvite ? 'Madhwa Vivaha Invite' : 'Add New Profile'}
            </h1>
            <span className="t-label-md muted">
              {isEdit && initialProfile
                ? `${initialProfile.id} • Remove or upload photos anytime`
                : isInvite && inviteInfo
                  ? `Personal link for ${inviteInfo.inviteeName}`
                  : 'Reviewed by admin before publishing'}
            </span>
          </div>
        </div>
        <div className="header-actions">
          <ThemeToggleButton />
          {!isInvite ? <SignOutButton /> : null}
        </div>
      </header>

      <main className="main-content">
        <div className="tint-box">
          <span className="material-symbols-outlined" style={{ fontSize: 22, marginTop: 2 }} aria-hidden="true">
            verified_user
          </span>
          <p className="t-body-md">
            {isEdit
              ? user?.role === 'ADMIN'
                ? 'Admin edit mode: changes are saved immediately while preserving current verification status.'
                : 'For community safety, saving edits moves this profile to Pending Admin Approval until reviewed.'
              : isInvite && inviteInfo
                ? `Namaskara ${inviteInfo.inviteeName}! Community Admin (Ashwini) invited you to submit a profile for the Madhwa Vivaha pilot.${inviteInfo.note ? ` Note: ${inviteInfo.note}` : ''} Phone and address stay hidden until admin approves contact requests.`
                : 'New profiles require community admin approval. Phone numbers and addresses stay hidden until an admin approves a contact request.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h2 className="t-headline-md">1. Photos (2–4)</h2>
              <span className="t-label-md primary-text tabular-nums">{photos.length} of 4 added</span>
            </div>
            <p className="t-body-md muted">
              Keep 2 to 4 clear family or portrait photos. Remove unwanted photos with × or upload new ones (EXIF GPS metadata is stripped automatically).
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={handleFileChange}
            />
            <div className="grid-2">
              {[0, 1, 2, 3].map((idx) => {
                const item = photos[idx];
                if (item) {
                  return (
                    <div key={`${item.storageKey}-${idx}`} className="photo-slot-img-wrap">
                      <img src={item.url} alt={`Photo ${idx + 1}`} />
                      <span className="photo-slot-badge">{idx === 0 ? 'Primary' : `Photo ${idx + 1}`}</span>
                      {idx > 0 ? (
                        <button
                          type="button"
                          className="photo-slot-primary-btn"
                          onClick={() => makePrimaryPhoto(idx)}
                        >
                          Make 1st
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="photo-slot-remove"
                        aria-label={`Remove photo ${idx + 1}`}
                        onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                          close
                        </span>
                      </button>
                    </div>
                  );
                }
                return (
                  <button
                    key={idx}
                    type="button"
                    className="photo-add-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    <span className="material-symbols-outlined primary-text" style={{ fontSize: 24 }} aria-hidden="true">
                      add_a_photo
                    </span>
                    <span className="t-label-md">Add Photo {idx + 1}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card">
            <h2 className="t-headline-md">2. Basic &amp; Community</h2>
            <label className="field">
              <span className="t-label-lg">Full Name *</span>
              <input
                className="input"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Aditya Deshpande"
              />
            </label>
            <div className="grid-2">
              <label className="field">
                <span className="t-label-lg">Profile For *</span>
                <select
                  className="select"
                  style={{ minHeight: 52 }}
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'BRIDE' | 'GROOM')}
                >
                  <option value="BRIDE">Bride</option>
                  <option value="GROOM">Groom</option>
                </select>
              </label>
              <label className="field">
                <span className="t-label-lg">Age (Years) *</span>
                <input
                  className="input tabular-nums"
                  type="number"
                  min={18}
                  max={80}
                  required
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="27"
                />
              </label>
            </div>
            <div className="grid-2">
              <label className="field">
                <span className="t-label-lg">Height</span>
                <input
                  className="input tabular-nums"
                  type="text"
                  value={height}
                  onChange={(e) => setHeight(e.target.value)}
                  placeholder="5' 8&quot;"
                />
              </label>
              <label className="field">
                <span className="t-label-lg">Current City *</span>
                <input
                  className="input"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Bengaluru"
                />
              </label>
            </div>
            <div className="grid-2">
              <label className="field">
                <span className="t-label-lg">Gotra *</span>
                <select
                  id="f-gotra"
                  className="select"
                  style={{ minHeight: 52 }}
                  value={gotra}
                  onChange={(e) => setGotra(e.target.value)}
                >
                  {GOTRAS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="t-label-lg">Matha *</span>
                <select
                  className="select"
                  style={{ minHeight: 52 }}
                  value={matha}
                  onChange={(e) => setMatha(e.target.value)}
                >
                  {MATHAS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span className="t-label-lg">Nakshatra &amp; Rashi</span>
              <input
                className="input"
                type="text"
                value={nakshatraRashi}
                onChange={(e) => setNakshatraRashi(e.target.value)}
                placeholder="e.g. Rohini, Vrishabha"
              />
            </label>
            <div className="grid-2">
              <label className="field">
                <span className="t-label-lg">Mother Tongue</span>
                <select
                  id="f-tongue"
                  className="select"
                  style={{ minHeight: 52 }}
                  value={motherTongue}
                  onChange={(e) => setMotherTongue(e.target.value)}
                >
                  {MOTHER_TONGUES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="t-label-lg">Languages Spoken</span>
                <input
                  id="f-langs"
                  className="input"
                  type="text"
                  value={languagesSpoken}
                  onChange={(e) => setLanguagesSpoken(e.target.value)}
                  placeholder="Kannada, English, Hindi"
                />
              </label>
            </div>
          </section>

          <section className="card">
            <h2 className="t-headline-md">3. Education &amp; Bio</h2>
            <label className="field">
              <span className="t-label-lg">Education &amp; Degree *</span>
              <input
                className="input"
                type="text"
                required
                value={education}
                onChange={(e) => setEducation(e.target.value)}
                placeholder="e.g. B.E. / M.Tech (CS)"
              />
            </label>
            <div className="grid-2">
              <label className="field">
                <span className="t-label-lg">Profession</span>
                <input
                  className="input"
                  type="text"
                  value={profession}
                  onChange={(e) => setProfession(e.target.value)}
                  placeholder="Software Engineer"
                />
              </label>
              <label className="field">
                <span className="t-label-lg">Family Hometown</span>
                <input
                  className="input"
                  type="text"
                  value={familyOrigin}
                  onChange={(e) => setFamilyOrigin(e.target.value)}
                  placeholder="Dharwad"
                />
              </label>
            </div>
            <label className="field">
              <span className="t-label-lg">Short Family &amp; Personal Bio *</span>
              <textarea
                className="textarea"
                required
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Mention family background, hometown, values, and preferences..."
              />
            </label>
          </section>

          <section className="card">
            <h2 className="t-headline-md">4. Parents Details</h2>
            <div className="sub-box">
              <span className="t-title-md primary-text">Father</span>
              <input
                className="input"
                style={{ minHeight: 46 }}
                type="text"
                value={fatherName}
                onChange={(e) => setFatherName(e.target.value)}
                placeholder="Father's Name (e.g. Sri Prakash Kulkarni)"
              />
              <div className="grid-2">
                <input
                  className="input"
                  style={{ minHeight: 46 }}
                  type="text"
                  value={fatherOccupation}
                  onChange={(e) => setFatherOccupation(e.target.value)}
                  placeholder="Occupation"
                />
                <input
                  className="input"
                  style={{ minHeight: 46 }}
                  type="text"
                  value={fatherCity}
                  onChange={(e) => setFatherCity(e.target.value)}
                  placeholder="City"
                />
              </div>
            </div>
            <div className="sub-box">
              <span className="t-title-md primary-text">Mother</span>
              <input
                className="input"
                style={{ minHeight: 46 }}
                type="text"
                value={motherName}
                onChange={(e) => setMotherName(e.target.value)}
                placeholder="Mother's Name (e.g. Smt. Vidya Kulkarni)"
              />
              <div className="grid-2">
                <input
                  className="input"
                  style={{ minHeight: 46 }}
                  type="text"
                  value={motherOccupation}
                  onChange={(e) => setMotherOccupation(e.target.value)}
                  placeholder="Occupation"
                />
                <input
                  className="input"
                  style={{ minHeight: 46 }}
                  type="text"
                  value={motherCity}
                  onChange={(e) => setMotherCity(e.target.value)}
                  placeholder="City"
                />
              </div>
            </div>
          </section>

          <section className="card">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <h2 className="t-headline-md">5. Verified Contact &amp; Address</h2>
              <p className="t-body-md muted">
                Used by admins for verification. Shared only when an admin approves a family&apos;s request.
              </p>
            </div>
            <label className="field">
              <span className="t-label-lg">Parent / Guardian Indian Mobile *</span>
              <div className="input-icon-wrap">
                <span className="material-symbols-outlined" aria-hidden="true">
                  call
                </span>
                <input
                  className="input input-mono tabular-nums"
                  type="tel"
                  inputMode="numeric"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+91 98450 12345"
                />
              </div>
            </label>
            <label className="field">
              <span className="t-label-lg">Full Residential Address *</span>
              <textarea
                className="textarea"
                required
                value={residentialAddress}
                onChange={(e) => setResidentialAddress(e.target.value)}
                placeholder="House No., Street, Area, City, PIN Code"
              />
            </label>
          </section>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary btn-lg" style={{ flex: 1 }} disabled={uploading || submitting}>
              <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                {isEdit ? 'save' : 'send'}
              </span>
              <span>
                {uploading
                  ? 'Uploading Photos…'
                  : submitting
                    ? isEdit
                      ? 'Saving…'
                      : 'Submitting…'
                    : isEdit
                      ? 'Save Profile Changes'
                      : 'Submit Profile for Approval'}
              </span>
            </button>
            {isEdit ? (
              <Link href={backHref} className="btn btn-subtle btn-lg">
                Cancel
              </Link>
            ) : null}
          </div>
        </form>
      </main>
    </div>
  );
}
