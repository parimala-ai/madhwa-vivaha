# Madhwa Vivaha — Software Requirements Specification

This document defines the product scope, functional and non-functional requirements, domain rules, and product decisions (with rationale) for **Madhwa Vivaha**, a minimalist, senior-citizen-friendly, admin-moderated matrimony Progressive Web App (PWA) built for the Madhwa community.

---

## 1. Product Vision & User Roles

Madhwa Vivaha prioritizes **trust, simplicity, and family safety** over algorithmic feeds or open-access social networking. Every new member profile and every contact-detail request passes through an administrator before sensitive details become visible.

### User Roles
| Role | Capabilities |
| :--- | :--- |
| **Guest (Unauthenticated)** | Access Sign In and Sign Up request form (`POST /api/auth/signup-request`). Closed-community profile directory and photos are blocked (`401`/`403`) until verified and signed in. |
| **Member (`MEMBER`)** | All guest capabilities plus: submit new family/candidate profiles (`PENDING_ADMIN`), upload 2–4 photos, request contact details for approved profiles, track own submitted profiles and contact requests, and report inaccurate/closed profiles. |
| **Administrator (`ADMIN`)** | All member capabilities plus: inspect unapproved/pending profiles (including unredacted phone and address), approve or decline profiles, approve or hold contact requests, resolve or dismiss abuse reports (with atomic profile suspension), and query the full audit & analytics console. |

---

## 2. Functional Requirements

### FR-1: Indian Mobile Authentication & First-Time Onboarding
- **FR-1.1 Indian Number Validation:** Login MUST accept only valid Indian 10-digit mobile numbers starting with `6`, `7`, `8`, or `9` (allowing optional `+91`, `91`, `0`, spaces, hyphens, or parentheses, normalized to `+91XXXXXXXXXX` and formatted as `+91 XXXXX XXXXX`).
- **FR-1.2 Closed-Community OTP Gate:** `POST /api/auth/send-otp` and `POST /api/auth/verify-otp` MUST reject any unregistered/unapproved mobile number (`403`) AND MUST reject any `ADMIN` account (`403`, `ADMIN_OTP_BLOCKED`) without issuing or sending an OTP.
- **FR-1.3 Admin Password Login (`/admin/login`):** `ADMIN` users authenticate strictly via `POST /api/auth/admin-login` using their mobile number and a `scrypt`-hashed password, with 5-attempt / 15-minute lockout, 24-hour session TTL, and in-app password rotation (`POST /api/admin/change-password`).
- **FR-1.4 Admin-Moderated Sign Up Request:** New prospective members MUST submit the Sign Up form (`POST /api/auth/signup-request`) with valid Indian mobile number, Full Name (`>= 2` chars), and optional **Referred By Name**. Upon submit, the UI informs them that Community Admin will contact them on the provided number for verification. Only after an `ADMIN` approves the request (`POST /api/admin/registrations/:id/decision`) is their `User` account created so they can log in via OTP.
- **FR-1.5 OTP Expiry & Attempt Limit:** Member OTP challenges expire after **5 minutes** and lock out after **5 failed verification attempts**.
- **FR-1.6 Session Persistence:** Successful member verification issues a 14-day `httpOnly` cookie session (`mv_session`); admin password login issues a 24-hour `httpOnly` session.

### FR-2: Profile Listing, Search & Filtering
- **FR-2.1 Approved-Only Directory:** `GET /api/profiles` MUST return only profiles with status `APPROVED`.
- **FR-2.2 Multi-Facet Filtering:** Users MUST be able to filter by:
  - **Quick chips:** All, Bengaluru, Uttaradi Matha, Ages 24–27
  - **Gender:** `All`, `BRIDE`, `GROOM`
  - **Gotra:** Alphabetically sorted list (`Atri`, `Bharadwaja`, `Gautama`, `Jamadagni`, `Kashyapa`, `Vasishta`, `Vishwamitra`)
  - **Matha:** `Uttaradi Matha`, `Raghavendra Matha`, `Vyasaraja Matha`, `Puttige / Udupi`
  - **Age Range:** `minAge` / `maxAge` (valid profile ages `18–80`)
  - **Education Bucket:** Engineering (`B.E.`/`M.Tech`/`B.Tech`), Finance/Management (`CA`/`Chartered`/`MBA`), Medical (`MBBS`/`MD`), or text match
  - **Free-text Search:** Matches `fullName`, `city`, `familyOrigin`, `gotra`, `matha`, or `education` (case-insensitive)
- **FR-2.3 Individual Profile Access:** `GET /api/profiles/:code` allows viewing `APPROVED` profiles publicly, while `PENDING_ADMIN`, `DECLINED`, and `SUSPENDED` profiles return `403` to everyone except the profile owner and `ADMIN`.

### FR-3: Profile Submission & Photo Bounds
- **FR-3.1 Photo Count Constraint:** Submitting a profile MUST include **at least 2 and at most 4 photos** (`photoKeys`).
- **FR-3.2 Image Validation & Sanitization:** Each uploaded photo MUST be `1 byte` to `5 MB` in JPEG, PNG, or WebP format. The backend MUST strip EXIF/GPS metadata, auto-orient, bound dimensions within `1200x1200`, and re-encode as WebP.
- **FR-3.3 Domain Fields & Defaults:** Profiles capture personal details (`fullName`, `gender`, `age`, `height`), community details (`gotra`, `matha`, `nakshatraRashi`, sorted `motherTongue` including `Hindi`, `Kannada`, `Marathi`, `Tamil`, `Telugu`, `Tulu`, `languagesSpoken`), education/profession, `city`, `familyOrigin`, `bio` (`10–1500` chars), parent details (`father*`, `mother*`), verified `contactPhone` (valid Indian mobile), and `residentialAddress` (`8–500` chars).
- **FR-3.4 Mandatory Moderation:** Newly created profiles receive sequential `MV-xxxx` codes, start in `PENDING_ADMIN` status with `addressVerified = false` and `phoneVerified = false`, and do not appear in `/browse` until approved by an admin.
- **FR-3.5 Profile Editing & Photo Management (`/profile/[id]/edit`):** Profile owners and `ADMIN` users can edit all profile fields, remove existing photos, upload new photos, or promote a photo to primary while maintaining the `2–4` unique photo bound. Non-admin owner edits reset the profile to `PENDING_ADMIN` (`addressVerified = false`, `phoneVerified = false`) for fresh admin review; `SUSPENDED` profiles can only be modified by an `ADMIN`. Removed non-seed photos that are no longer referenced are deleted from storage.
- **FR-3.6 Personalized Pilot Invite Links (`/invite/[token]`):** Admins can generate personalized invite links (`POST /api/admin/invites`) with `inviteeName`, optional `inviteePhone` (enabling 1-tap WhatsApp sharing), optional note, `maxUses` (`1–10`), and expiry (`1–30` days), and can revoke links anytime. Invitees can upload `2–4` sanitized photos and submit profiles directly without OTP login or access to `/browse`, with submissions entering `PENDING_ADMIN`.

### FR-4: Contact Request & Privacy Gating
- **FR-4.1 PII Redaction:** `contactPhone` and `residentialAddress` MUST be returned as `null` in all summary and detail responses unless the viewer is:
  1. An `ADMIN`, OR
  2. The profile's `ownerUserId`, OR
  3. A `MEMBER` with an `APPROVED` `ContactRequest` targeting that profile.
- **FR-4.2 Request Creation & Deduplication:** Authenticated members can request contact details (`POST /api/contact-requests`) for `APPROVED` profiles with an optional relationship note (`relationshipNote`) and message (`note`). Duplicate `PENDING_ADMIN` or `APPROVED` requests by the same requester for the same profile MUST return the existing request without creating duplicates.
- **FR-4.3 Private Photo Gating:** Photos belonging to non-`APPROVED` profiles (or unattached draft uploads) MUST return `403` from `/api/photos/*` to everyone except the uploader/owner and `ADMIN`.
- **FR-4.4 Member Dashboard (`/requests`):** Authenticated users can view their submitted contact requests (showing revealed phone & address once `APPROVED`) and the moderation status of profiles they submitted.

### FR-5: Community Abuse Reporting
- **FR-5.1 Reporting:** Authenticated users can flag a profile (`POST /api/reports`) using standard community reasons (`Profile details are wrong`, `Contact details are wrong`, `Profile is not open for alliance`) or custom text (`3–200` chars).
- **FR-5.2 Report Resolution:** Admins resolve open reports (`POST /api/admin/reports/:id/resolve`) as either `DISMISS` or `SUSPEND_PROFILE`. Choosing `SUSPEND_PROFILE` MUST atomically mark the report `RESOLVED` and set the target profile's status to `SUSPENDED`.

### FR-6: Admin Moderation, Audit Trail & Analytics
- **FR-6.1 Moderation Queue (`/admin`):** Returns pending sign-up requests (with clickable mobile and optional `referredBy`), pending profiles (with unredacted contact/address for verification), pending contact requests (with requester phone/relation), open reports, and badge counts (`pendingRegistrations`, `pendingProfiles`, `pendingContacts`, `openReports`, `totalPending`).
- **FR-6.2 Moderation Actions:**
  - Sign-Up Requests: `APPROVE` (creates verified `MEMBER` account so user can sign in with OTP) or `DECLINE`.
  - Profiles: `APPROVE` (sets `status = APPROVED`, `addressVerified = true`, `phoneVerified = true`) or `DECLINE` (`status = DECLINED`).
  - Contact Requests: `APPROVE` (unlocks PII for requester) or `HOLD` (`status = HELD`).
- **FR-6.3 Comprehensive Audit Trail:** Every key event MUST be written to `AuditLog` with user snapshot (`userId`, `userName`, `userPhone`, `userRole`), `action`, `targetId`, `details`, and client `ipAddress`:
  - Auth: `SIGNUP_REQUESTED`, `OTP_REQUESTED`, `ADMIN_OTP_BLOCKED`, `LOGIN_BLOCKED_UNAPPROVED`, `ADMIN_LOGIN_SUCCESS`, `ADMIN_LOGIN_FAILED`, `ADMIN_LOGIN_LOCKED`, `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`
  - Discovery: `SEARCH_FILTERED`, `PROFILE_VIEWED`
  - Submissions & Privacy: `PHOTO_UPLOADED`, `PROFILE_CREATED`, `PROFILE_UPDATED`, `INVITE_PROFILE_SUBMITTED`, `CONTACT_REQUESTED`, `PROFILE_REPORTED`
  - Admin Decisions: `ADMIN_PASSWORD_CHANGED`, `INVITE_CREATED`, `INVITE_REVOKED`, `ADMIN_REGISTRATION_DECISION`, `ADMIN_PROFILE_DECISION`, `ADMIN_CONTACT_DECISION`, `ADMIN_REPORT_RESOLVED`
- **FR-6.4 Analytics Console:** `GET /api/admin/audit` aggregates platform metrics (total users, total logins, unique logged-in users, total profile views, profile counts by status, contact request counts, open reports, total audit events), top 5 viewed profiles, per-user login/action summaries, and filterable audit logs (by category `ALL`/`AUTH`/`VIEWS`/`CONTACTS`/`PROFILES`/`ADMIN` and keyword search).

---

## 3. Non-Functional Requirements

- **NFR-1 Senior-Citizen Readability & Accessibility:** High-contrast typography (`Plus Jakarta Sans` headings, `Inter` body text, `JetBrains Mono` codes/tabular numerals), generous tap targets, bottom tab navigation with clear pending badge counts, and dual themes (Dark Slate default + Light Ivory toggle persisted in `localStorage`).
- **NFR-2 Privacy & Media Hygiene:** Stripping EXIF/GPS camera metadata from every uploaded image protects residential locations before admin contact approval.
- **NFR-3 Abuse & Rate Protection:** API applies `120 requests/minute` rate limiting (excluding test env), HTTP security headers (`@fastify/helmet`), strict origin allowlisting (`CORS_ORIGIN`), and `trustProxy: true` for accurate client IP tracking behind cloud load balancers.
- **NFR-4 Offline/PWA & HTTPS Portability:** Service worker (`apps/web/public/sw.js`) caches static assets only and explicitly bypasses `/api/` and non-`GET` requests so authenticated session responses and redacted PII are never served stale from browser cache. Both cloud hosting (Option 1) and quick-tunnel testing (Option 4 via `cloudflared`) serve the PWA over HTTPS to satisfy mobile browser PWA and cookie requirements.

---

## 4. Key Product Decisions & Rationale

| Decision | Choice Made | Why This Decision Was Made |
| :--- | :--- | :--- |
| **Login Mechanism** | Mobile number + 6-digit OTP only (no passwords/emails) | Parents and senior elders in the community struggle with password rules and email recovery; Indian mobile numbers are universal and directly tie accounts to traceable phone identities. |
| **Closed-Community Sign-Up Approval** | Block OTP for unknown numbers; require Sign Up (`phone`, `name`, optional `referredBy`) + Admin approval before `User` creation | Prevents strangers from self-registering or browsing community profiles unverified; lets the admin call and verify new families on their mobile number first. |
| **Dedicated Admin Password Login (`/admin/login`)** | Block `ADMIN` from SMS/demo OTP; require `scrypt`-hashed password + 5-attempt lockout + 24h session | Prevents anyone who sees the public admin helpline number on About Us from logging in as Admin via demo/intercepted SMS OTP. |
| **Mandatory Dual Approval** | Both new profiles AND contact requests require `ADMIN` sign-off | Prevents fake/troll listings from going live and stops scrapers or unsolicited callers from harvesting phone numbers and residential addresses merely by signing up. |
| **2–4 Photo Bound** | Hard minimum of 2, maximum of 4 photos per profile | Single-photo listings reduce trust for families evaluating alliances, while >4 photos bloat storage and mobile bandwidth. |
| **Sorted Gotra & Hindi Addition** | Alphabetically sort `GOTRAS` & `MOTHER_TONGUES` (with Hindi added) | Faster scanning for elders across all regions (including North/Central Indian Madhwa families speaking Hindi alongside Kannada/Telugu/Tamil/Marathi/Tulu). |
| **Demo Mode + MSG91 Switch** | `OTP_MODE=demo` for MVP/testing; `OTP_MODE=msg91` for live SMS | Enables zero-cost UAT by family testers and automated testing before committing to DLT-registered SMS templates with MSG91. |
| **Non-`public` DB Schemas** | Separate PostgreSQL schemas `vivaha.dev`, `vivaha.test`, and `vivaha.prod` | Avoids PostgreSQL's default `public` schema for clean environment isolation and safer multi-environment operation on local and Neon Postgres. |
| **Co-Located Seed Assets** | Store `seed.json` and sample portraits under `apps/api/prisma/seed-data/` | Keeps database seeding self-contained inside the Prisma workspace after retiring the legacy PowerShell prototype (`legacy-mvp`). |
