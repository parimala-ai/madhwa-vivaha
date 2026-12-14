'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GOTRAS, MATHAS, MOTHER_TONGUES } from '@madhwa/shared';
import { apiFetch, type AdminCounts, type ProfileDetail } from '@/lib/api';
import { useApp } from '@/lib/context';
import { ThemeToggleButton } from '@/components/Shell';

interface UploadedItem {
  storageKey: string;
  url: string;
}

export default function AddProfilePage() {
  const router = useRouter();
  const { user, authLoading, setAdminCounts, showToast } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [photos, setPhotos] = useState<UploadedItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedProfile, setSubmittedProfile] = useState<ProfileDetail | null>(null);

  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<'BRIDE' | 'GROOM'>('BRIDE');
  const [age, setAge] = useState('');
  const [height, setHeight] = useState('');
  const [city, setCity] = useState('');
  const [gotra, setGotra] = useState('Kashyapa');
  const [matha, setMatha] = useState<string>(MATHAS[0]);
  const [nakshatraRashi, setNakshatraRashi] = useState('');
  const [motherTongue, setMotherTongue] = useState('Kannada');
  const [languagesSpoken, setLanguagesSpoken] = useState('');
  const [education, setEducation] = useState('');
  const [profession, setProfession] = useState('');
  const [familyOrigin, setFamilyOrigin] = useState('');
  const [bio, setBio] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [fatherOccupation, setFatherOccupation] = useState('');
  const [fatherCity, setFatherCity] = useState('');
  const [motherName, setMotherName] = useState('');
  const [motherOccupation, setMotherOccupation] = useState('');
  const [motherCity, setMotherCity] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [residentialAddress, setResidentialAddress] = useState('');

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const next: UploadedItem[] = [];
      for (const file of files) {
        if (photos.length + next.length >= 4) break;
        const fd = new FormData();
        fd.append('file', file);
        const res = await apiFetch<{ storageKey: string; url: string }>('/api/uploads', {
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (photos.length < 2 || photos.length > 4) {
      showToast('Please add between 2 and 4 photos.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ profile: ProfileDetail; adminCounts: AdminCounts }>('/api/profiles', {
        method: 'POST',
        body: JSON.stringify({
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
        })
      });
      setAdminCounts(res.adminCounts);
      setSubmittedProfile(res.profile);
      window.scrollTo(0, 0);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to submit profile.');
    } finally {
      setSubmitting(false);
    }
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
          <ThemeToggleButton />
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
            <Link href="/browse" className="btn btn-primary btn-lg">
              Return to Profiles
            </Link>
          </div>
        </main>
      </div>
    );
  }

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
            <h1 className="t-title-lg">Add New Profile</h1>
            <span className="t-label-md muted">Reviewed by admin before publishing</span>
          </div>
        </div>
        <ThemeToggleButton />
      </header>

      <main className="main-content">
        <div className="tint-box">
          <span className="material-symbols-outlined" style={{ fontSize: 22, marginTop: 2 }} aria-hidden="true">
            verified_user
          </span>
          <p className="t-body-md">
            New profiles require community admin approval. Phone numbers and addresses stay hidden until an admin approves a contact request.
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h2 className="t-headline-md">1. Photos (2–4)</h2>
              <span className="t-label-md primary-text tabular-nums">{photos.length} of 4 added</span>
            </div>
            <p className="t-body-md muted">
              Upload 2 to 4 clear, recent family or portrait photos (EXIF GPS metadata is automatically stripped).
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
                    <div key={item.storageKey} className="photo-slot-img-wrap">
                      <img src={item.url} alt={`Photo ${idx + 1}`} />
                      <span className="photo-slot-badge">{idx === 0 ? 'Primary' : `Photo ${idx + 1}`}</span>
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

          <button type="submit" className="btn btn-primary btn-lg" disabled={uploading || submitting}>
            <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
              send
            </span>
            <span>
              {uploading
                ? 'Uploading Photos…'
                : submitting
                  ? 'Submitting…'
                  : 'Submit Profile for Approval'}
            </span>
          </button>
        </form>
      </main>
    </div>
  );
}
