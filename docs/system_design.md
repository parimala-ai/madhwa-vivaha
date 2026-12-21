# Madhwa Vivaha — System Design & Architecture

This document explains the production architecture, engineering decisions (with trade-offs and reasons), database schema, core request flows, API contract, and cloud deployment topology of **Madhwa Vivaha**.

---

## 1. System Architecture Overview

Madhwa Vivaha is organized as an **npm workspaces TypeScript monorepo** separating shared domain contracts (`packages/shared`), a Fastify REST API (`apps/api`), and a Next.js 15 App Router PWA (`apps/web`).

```mermaid
flowchart LR
    U["Mobile / Desktop Browser (PWA)"] -->|"HTTPS / Same-Origin"| W["Vercel: Next.js 15 (@madhwa/web)"]
    W -->|"SSR / Rewrites (/api/* -> API_INTERNAL_URL)"| A["Render: Fastify 5 API (@madhwa/api)"]
    W -.->|"Imports Zod schemas & constants"| S["@madhwa/shared"]
    A -.->|"Imports Zod schemas & helpers"| S
    A -->|"Prisma ORM (TLS)"| DB["Neon: PostgreSQL 17"]
    A -->|"REST PutObject / Signed URL (15m)"| SB["Supabase Storage Private Bucket"]
    A -->|"HTTPS POST (OTP_MODE=msg91)"| M["MSG91 SMS Gateway"]
```

### Package Responsibilities
| Workspace | Package | Responsibility |
| :--- | :--- | :--- |
| `packages/shared` | `@madhwa/shared` | Zod request schemas, Indian mobile normalization/formatting, sorted domain constants (`GOTRAS`, `MATHAS`, `MOTHER_TONGUES`, `REPORT_REASONS`), shared TypeScript enums/types. |
| `apps/api` | `@madhwa/api` | Fastify HTTP server, HMAC session & OTP auth, `sharp` image sanitization, RBAC guards, PII presenter redaction, Prisma schema/migrations + `prisma/seed-data/`, S3/local storage adapters, Vitest integration tests. |
| `apps/web` | `@madhwa/web` | Next.js 15 mobile-first App Router UI, Stitch design system tokens (`Dark Slate` / `Light Ivory`), same-origin `/api/*` rewrite proxy, PWA manifest & service worker. |

---

## 2. Architectural Decisions & Rationale

| Area | Decision | Alternatives Considered | Why This Decision Was Made |
| :--- | :--- | :--- | :--- |
| **Monorepo vs. Split Repos** | Single npm-workspaces repo (`@madhwa/shared` consumed by both `@madhwa/web` and `@madhwa/api`) | Separate FE/BE repos or duplicating Zod schemas | Guarantees one source of truth for Indian mobile regexes, profile bounds (`2–4` photos, age `18–80`), and sorted Gotra/Mother-Tongue lists. Frontend, backend, and DB engineers still work cleanly in isolated workspace folders. |
| **Dedicated Fastify API vs. Next.js Route Handlers** | Separate Fastify service (`apps/api`) behind Next.js `/api/*` rewrites | Writing backend routes inside Next.js `app/api` | Isolates heavy native binary processing (`sharp` image transcoding), keeps long-lived connection pooling predictable, allows pure Node container/PaaS hosting (Render/Docker), and lets API integration tests run independently via `fastify.inject`. |
| **Same-Origin `/api/*` Rewrite Proxy** | Browser calls `/api/*` on Next.js origin (`next.config.ts`), which proxies to `API_INTERNAL_URL` | Calling Render API domain directly from client JS with cross-site cookies | Eliminates third-party `SameSite=None` cookie rejection on iOS Safari / mobile PWAs and simplifies CORS. The `mv_session` cookie remains `httpOnly` and `sameSite: 'lax'`. |
| **Opaque DB Sessions vs. Stateless JWT** | 32-byte random token HMAC-SHA256 hashed in `Session` table (`SESSION_TTL_DAYS=14`) | Stateless JWT in cookie or `localStorage` | Allows immediate server-side session revocation on logout or account/admin changes, keeps user roles (`MEMBER` vs `ADMIN`) live from the database on every request, and prevents exposing user metadata client-side. |
| **Hashed OTP Challenges** | `OtpChallenge` stores `HMAC-SHA256(phone:code, SESSION_SECRET)` with `expiresAt` (5 min) and `attempts` counter (max 5) | Plaintext OTPs in DB or in-memory map | Survives server restarts, prevents plaintext OTP exposure on DB read, and blocks brute-force guessing on 6-digit codes. |
| **Admin Password Auth (`scrypt`) vs. Admin SMS OTP** | Separate `/admin/login` with Node `crypto.scrypt` (`timingSafeEqual`), 5-attempt/15m lock, 24h session TTL; `ADMIN` blocked on `/api/auth/send-otp` | Allowing SMS/demo OTP for `ADMIN` accounts | Admin phone is listed on About Us as helpline, and `OTP_MODE=demo` displays OTPs; blocking SMS OTP on `ADMIN` prevents impersonation via phone knowledge or SIM swap. |
| **Server-Side `sharp` Sanitization + Private Photo Gate** | Upload buffer verified via `sharp().metadata()`, auto-rotated, resized `<=1200px`, stripped of EXIF/GPS, encoded as WebP `84%`; served via `/api/photos/*` | Direct browser-to-S3 presigned PUTs or public bucket URLs | Direct uploads skip server byte inspection and risk leaking raw smartphone GPS coordinates embedded in JPEG EXIF tags. Routing `/api/photos/*` through Fastify enforces `APPROVED` status / draft-owner / admin checks before returning bytes (local) or issuing short-lived 15-minute signed R2 URLs. |
| **Presenter-Level PII Redaction** | `presentProfileSummary` & `presentProfileDetail` set `contactPhone: null` and `residentialAddress: null` unless authorized | Filtering or hiding phone/address only in React components | Prevents scraping unapproved contact details from raw JSON network responses. |
| **Provider Interfaces (`IOtpProvider`, `IStorageService`)** | Strategy pattern toggled by `OTP_MODE` (`demo`/`msg91`) and `STORAGE_MODE` (`local`/`r2`) | Hardcoding cloud SDKs | Zero-dependency local development and deterministic automated testing (`vitest`) with zero cloud cost, while production switches purely via environment variables. |
| **PostgreSQL + Prisma vs. JSON File Store** | Relational schema with composite indexes, dedicated environment schemas (`vivaha.dev`, `vivaha.test`, `vivaha.prod`), and Prisma transactions | File-based JSON (`db.json`) or using default `public` schema | Provides ACID atomicity (e.g., report resolution + profile suspension in `prisma.$transaction`), indexed browse filtering, SQL analytics, and schema isolation away from PostgreSQL's default `public` schema. |
| **Wildcard Photo Route & `trustProxy: true`** | Fastify configured with `trustProxy: true` and wildcard `GET /api/photos/*` | Fastify default (`trustProxy: false`) and single-segment `:storageKey` | Multi-segment storage keys like `uploads/<userId>/<uuid>.webp` risk path-matching issues across Next.js rewrites if `%2F` is decoded in transit; `trustProxy: true` ensures `req.ip` logs real client IPs behind Render/Vercel proxies for rate limiting and audit logs. |

---

## 3. Data Model & Indexing (`apps/api/prisma/schema.prisma`)

```mermaid
erDiagram
    User ||--o{ Session : "has"
    User ||--o{ Profile : "owns"
    User ||--o{ Profile : "reviews"
    User ||--o{ ContactRequest : "requests"
    User ||--o{ ContactRequest : "reviews"
    User ||--o{ Report : "submits"
    User ||--o{ AuditLog : "triggers"
    Profile ||--o{ ProfilePhoto : "contains (2-4)"
    Profile ||--o{ ContactRequest : "receives"
    Profile ||--o{ Report : "flagged by"
```

### Core Tables & Key Constraints
- **`RegistrationRequest`**: `phone` (`@unique`), `phoneDisplay`, `name`, `referredBy`, `status` (`PENDING_ADMIN | APPROVED | DECLINED`), `reviewedByUserId`, `reviewedAt`. Indexed on `[status, createdAt(sort: Desc)]`.
- **`InviteLink`**: `token` (`@unique`, 24-char `base64url`), `inviteeName`, `inviteePhone`, `note`, `maxUses`, `usedCount`, `expiresAt`, `revokedAt`, `createdByUserId`. Enables submission-only pilot onboarding without exposing `/browse` or creating `User` accounts.
- **`User`**: `phone` (`@unique`, normalized `+91XXXXXXXXXX`), `phoneDisplay`, `name`, `role` (`MEMBER | ADMIN`), `consentAcceptedAt`. Only created when seeded or when a `RegistrationRequest` is approved by an `ADMIN`.
- **`OtpChallenge`**: `phone`, `codeHash`, `attempts` (max 5), `expiresAt`, `consumedAt`. Indexed by `@@index([phone, createdAt(sort: Desc)])`.
- **`Session`**: `tokenHash` (`@unique`), `userId`, `userAgent`, `ipAddress`, `expiresAt`. Cascades on user deletion; indexed on `[userId]` and `[expiresAt]`.
- **`Profile`**: `displayCode` (`@unique`, sequential `MV-xxxx` starting after `MV-1047`), `ownerUserId`, `gender` (`BRIDE | GROOM`), `age`, `gotra`, `matha`, `status` (`PENDING_ADMIN | APPROVED | DECLINED | SUSPENDED`), `addressVerified`, `phoneVerified`, `contactPhone`, `residentialAddress`, `reviewedByUserId`. Composite browse index `@@index([status, city, matha, gotra, age])` and `@@index([ownerUserId])`.
- **`ProfilePhoto`**: `profileId`, `storageKey`, `sortOrder`, `mimeType`, `sizeBytes`. Indexed on `[profileId, sortOrder]`.
- **`ContactRequest`**: `requesterUserId`, `targetProfileId`, `status` (`PENDING_ADMIN | APPROVED | HELD`), `requesterRelation`, `note`. Indexed on `[requesterUserId, targetProfileId]` and `[status, createdAt(sort: Desc)]`.
- **`Report`**: `profileId`, `reporterUserId`, `reason`, `status` (`OPEN | RESOLVED`), `resolutionAction`, `resolvedAt`. Indexed on `[status, createdAt(sort: Desc)]`.
- **`AuditLog`**: `userId` (`SetNull` on delete to preserve immutable audit history), `userName`, `userPhone`, `userRole`, `action`, `targetId`, `details`, `ipAddress`, `metadata` (`Json?`). Indexed on `[createdAt(sort: Desc)]`, `[action, createdAt(sort: Desc)]`, and `[userId, createdAt(sort: Desc)]`.

---

## 4. Core Request Flows

### 4.1 OTP Login & First-Time User Registration
```mermaid
sequenceDiagram
    participant C as Client (Next.js)
    participant API as Fastify API
    participant DB as PostgreSQL
    participant SMS as IOtpProvider (demo/msg91)

    C->>API: POST /api/auth/signup-request { phone, name, referredBy? }
    API->>DB: Upsert RegistrationRequest (PENDING_ADMIN) & log SIGNUP_REQUESTED
    API-->>C: 201 Admin (Ashwini) will contact you for verification

    Note over C,DB: After Admin approves RegistrationRequest -> User row created

    C->>API: POST /api/auth/send-otp { phone }
    API->>DB: Verify User exists (403 LOGIN_BLOCKED_UNAPPROVED if not!)
    API->>DB: Insert OtpChallenge (HMAC codeHash, 5m TTL)
    API->>SMS: sendOtp(phone, code)
    API-->>C: { ok, phone, demoCode? }

    C->>API: POST /api/auth/verify-otp { phone, code }
    API->>DB: Verify User & latest unexpired OtpChallenge
    API->>DB: Mark OtpChallenge consumed, create Session (14d), log LOGIN_SUCCESS
    API-->>C: Set-Cookie mv_session (httpOnly) + { user, token, adminCounts }
```

### 4.2 Photo Upload, Sanitization & Private Serving
1. Authenticated user uploads via `POST /api/uploads` (multipart form file or base64 JSON `dataUrl`).
2. `storage.putPhoto(rawBuffer, "uploads/<userId>")` verifies size (`1B..5MB`), parses header with `sharp`, rejects anything outside `jpeg`/`png`/`webp`, calls `.rotate()` (applies orientation and removes EXIF/GPS), resizes `<=1200px` without upscaling, and writes `.webp` to `LocalStorageService` or Cloudflare `R2StorageService`.
3. Profile creation (`POST /api/profiles`) and editing (`PUT /api/profiles/:code`) validate `2 <= photoKeys.length <= 4` unique keys and verify ownership (`uploads/<userId>/`, `seed/`, `ADMIN`, or existing keys already attached to the edited profile). When photos are removed during an edit, unreferenced non-seed blobs are deleted via `storage.deletePhoto()`.
4. Subsequent `GET /api/photos/*` looks up `ProfilePhoto` (or draft key ownership). Unapproved profiles return `403` to non-owners/non-admins. Approved or authorized requests return WebP bytes with `Cache-Control: private, max-age=300` (local) or redirect `302` to a 15-minute signed R2 URL (`r2` mode).

### 4.3 Contact Request & Moderation Lifecycle
```mermaid
stateDiagram-v2
    [*] --> PENDING_ADMIN : POST /api/contact-requests (Member)
    PENDING_ADMIN --> APPROVED : Admin APPROVE -> PII unlocked
    PENDING_ADMIN --> HELD : Admin HOLD -> PII remains null
```

---

## 5. REST API Surface

| Domain | Method & Path | Auth | Behavior |
| :--- | :--- | :--- | :--- |
| **Health** | `GET /api/health` | Public | Runs `SELECT 1` DB check and returns `{ ok, service, otpMode }`. |
| **Auth** | `POST /api/auth/signup-request` | Public | Submits `RegistrationRequest` (`phone`, `name`, optional `referredBy`) for admin verification. |
| **Auth** | `POST /api/auth/send-otp` | Public (Approved Only) | Rejects unapproved numbers (`403`); creates `OtpChallenge` and sends OTP for approved users. |
| **Auth** | `POST /api/auth/verify-otp` | Public (Approved Members Only) | Verifies OTP for approved `MEMBER` `User` (rejects `ADMIN`), creates `Session`, sets `mv_session` cookie. |
| **Auth** | `POST /api/auth/admin-login` | Public (`ADMIN` Password) | Verifies `ADMIN` `scrypt` password with 5-attempt/15m lockout; creates 24h `Session` & `mv_session` cookie. |
| **Auth** | `GET /api/auth/me` | `requireAuth` | Returns active `user` and `adminCounts`. |
| **Auth** | `POST /api/auth/logout` | Optional | Deletes matching DB `Session`, writes `LOGOUT` audit, clears cookie. |
| **Media** | `POST /api/uploads` | `requireAuth` | Validates, strips EXIF, converts image to WebP, returns `storageKey` & photo URL. |
| **Media** | `GET /api/photos/*` | `requireAuth` + Gate | Gates unapproved/draft photos (`403`), serves local stream or 15m signed R2 redirect. |
| **Profiles** | `GET /api/profiles` | `requireAuth` | Queries `APPROVED` profiles with filters; redacts PII unless authorized; logs `SEARCH_FILTERED`. |
| **Profiles** | `GET /api/profiles/:code` | `requireAuth` + Gate | Returns profile details (`403` if unapproved and viewer is not owner/admin); logs `PROFILE_VIEWED`. |
| **Profiles** | `POST /api/profiles` | `requireAuth` | Validates payload & photo ownership (`2–4` unique photos), assigns `MV-xxxx`, inserts as `PENDING_ADMIN`. |
| **Profiles** | `PUT /api/profiles/:code` | `requireAuth` | Allows profile owner (non-`SUSPENDED`) or `ADMIN` to edit fields and replace/reorder `2–4` unique photos; resets non-admin edits to `PENDING_ADMIN`, deletes unreferenced removed photos, and logs `PROFILE_UPDATED`. |
| **Requests** | `POST /api/contact-requests` | `requireAuth` | Creates (or returns active duplicate) `PENDING_ADMIN` request against an `APPROVED` profile. |
| **Requests** | `GET /api/my-requests` | `requireAuth` | Returns requester's contact requests (with PII unlocked only when `APPROVED`) and user's submitted profiles. |
| **Reports** | `POST /api/reports` | `requireAuth` | Creates an `OPEN` report on any profile and logs `PROFILE_REPORTED`. |
| **Pilot Invites** | `GET /api/invites/:token` | Public (Token) | Returns personalized greeting metadata (`inviteeName`, `remainingUses`) if active; `404`/`410` otherwise. |
| **Pilot Invites** | `POST /api/invites/:token/uploads` & `GET /api/invites/:token/photos/*` | Public (Token-Scoped) | Sanitizes draft uploads under `uploads/invite-<id>/` and gates preview strictly to that invite's prefix. |
| **Pilot Invites** | `POST /api/invites/:token/submit` | Public (Token-Scoped) | Atomically increments `usedCount`, creates `PENDING_ADMIN` profile (`ownerUserId = invite.createdByUserId`), logs `INVITE_PROFILE_SUBMITTED`. |
| **Admin** | `GET` / `POST /api/admin/invites`, `POST /api/admin/invites/:id/revoke` | `requireAdmin` | Creates, lists, and revokes personalized pilot invite links (`INVITE_CREATED`, `INVITE_REVOKED`). |
| **Admin** | `GET /api/admin/queue` | `requireAdmin` | Lists `PENDING_ADMIN` sign-up requests, profiles (unredacted), contacts, `OPEN` reports, and badge counts. |
| **Admin** | `POST /api/admin/registrations/:id/decision` | `requireAdmin` | Approves sign-up (creates `MEMBER` account) or declines (`DECLINED`). |
| **Admin** | `POST /api/admin/profiles/:code/decision` | `requireAdmin` | Approves (`APPROVED` + sets verified flags) or declines (`DECLINED`) a profile. |
| **Admin** | `POST /api/admin/contact-requests/:id/decision` | `requireAdmin` | Approves (`APPROVED`) or holds (`HELD`) a contact request. |
| **Admin** | `POST /api/admin/reports/:id/resolve` | `requireAdmin` | Atomically resolves report (`DISMISS` or `SUSPEND_PROFILE` -> sets `Profile.status = SUSPENDED`). |
| **Admin** | `GET /api/admin/audit` | `requireAdmin` | Returns platform analytics, top 5 viewed profiles, per-user summaries, and latest 150 filtered audit events. |
| **Admin** | `POST /api/admin/change-password` | `requireAdmin` | Verifies current password, stores new `scrypt` `passwordHash`, revokes other admin sessions, logs `ADMIN_PASSWORD_CHANGED`. |

---

## 6. Security & Abuse Controls

- **Cookie Security:** `httpOnly: true`, `sameSite: 'lax'`, `secure: env.NODE_ENV === 'production'`. Token extracted from cookie first, with `x-session-token` / `Authorization: Bearer` fallback supported for automated API clients.
- **HTTP Hardening:** `@fastify/helmet` (`crossOriginResourcePolicy: 'cross-origin'`), strict `CORS_ORIGIN` check, and `@fastify/rate-limit` capped at `120` requests per minute per client IP.
- **Path Traversal Guard:** `LocalStorageService.resolveSafePath` rejects `..` segments and verifies resolved paths stay strictly within `uploadsDir`.
- **Ownership Verification:** Profile creation enforces that non-admin users may only attach `storageKey` values prefixed with `uploads/<theirUserId>/` or `seed/`.
- **Service Worker Isolation:** `apps/web/public/sw.js` explicitly skips caching `/api/` paths and non-`GET` methods so PII or session responses cannot leak across browser sessions.

---

## 7. Deployment Topology & Environment Variables

Recommended cloud deployment (Option 1, documented in [DEPLOYMENT.md](../DEPLOYMENT.md)):
- **Frontend (`apps/web`) on Vercel:** Uses [vercel.json](../apps/web/vercel.json) to install workspace dependencies from monorepo root and build `@madhwa/shared` + `@madhwa/web`. Configured with `API_INTERNAL_URL` pointing to the Render service URL (read at `next build` time by `next.config.ts`).
- **Backend (`apps/api`) on Render:** Defined via [render.yaml](../render.yaml) (Node runtime) or [Dockerfile](../apps/api/Dockerfile), running `npx prisma migrate deploy` on boot and exposing `/api/health`.
- **Database on Neon PostgreSQL:** Managed Postgres 17 via TLS `DATABASE_URL` targeting the `vivaha.prod` schema (`&schema=vivaha.prod`).
- **Environment Schema Isolation:** Avoids `public` across all environments (`vivaha.dev` for local development, `vivaha.test` for Vitest integration tests, and `vivaha.prod` for production).
- **Object Storage on Supabase Storage (or R2):** Private bucket (`STORAGE_MODE=supabase` using `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, or `STORAGE_MODE=r2`).

### Local Mobile Quick-Tunnel Option (Option 4)
For rapid device testing before cloud provisioning, [scripts/mobile-tunnel.ps1](../scripts/mobile-tunnel.ps1) opens a Cloudflare Quick Tunnel (`https://*.trycloudflare.com` → `http://127.0.0.1:3000`). Because Next.js handles `/api/*` rewrites internally to `http://127.0.0.1:4000`, mobile clients talk to a single HTTPS origin with no cross-origin cookie failures, while `apps/api` stays connected to the local `vivaha.dev` schema.

### Environment Reference (`apps/api/src/config/env.ts`)
| Variable | Default / Required | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Enables `secure` cookies in `production`; disables rate-limit and verbose Fastify logging in `test`. |
| `PORT` / `HOST` | `4000` / `0.0.0.0` | HTTP bind settings for Fastify (`server.ts`). |
| `DATABASE_URL` | Required | PostgreSQL connection string for Prisma (`?schema=vivaha.dev` in dev, `&schema=vivaha.prod` in production). |
| `TEST_DATABASE_URL` | Optional | Test PostgreSQL connection string used by `tests/api.test.ts` (`?schema=vivaha.test`). |
| `SESSION_SECRET` | Min 16 chars | HMAC signing secret for `Session` token hashes and `OtpChallenge` code hashes. |
| `OTP_MODE` | `demo` | `demo` returns `demoCode` in API payload (fixed `482910` for 3 seeded demo numbers); `msg91` triggers live SMS via `MSG91_*`. |
| `STORAGE_MODE` | `local` | `local` saves WebPs to `apps/api/uploads`; `supabase` uses private Supabase Storage with cached 15-minute signed URLs; `r2` uses Cloudflare R2 S3 presigned URLs. |
| `CORS_ORIGIN` | `http://127.0.0.1:3000,http://localhost:3000` | Comma-separated allowed browser origins. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET_NAME` | Required if `STORAGE_MODE=supabase` | Supabase project URL, `service_role` secret key, and private bucket name (`madhwa-vivaha-photos`). |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Required if `STORAGE_MODE=r2` | Cloudflare R2 S3 API credentials and private bucket name. |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | Required if `OTP_MODE=msg91` | MSG91 v5 OTP credentials and DLT-approved template ID. |
| `ADMIN_PASSWORD` | Optional (`8+` chars) | Initial bootstrap password for `ADMIN` `/admin/login` (hashed via `scrypt` on seed/first login; ignored once DB `passwordHash` is set). |
