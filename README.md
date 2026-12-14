# Madhwa Vivaha — Community Matrimony

A minimalist, senior-citizen-friendly, admin-moderated matrimony Progressive Web App (PWA) built for the Madhwa community.

## Architecture

- **`apps/web`** — Next.js 15 (App Router, React 19, TypeScript) mobile-first PWA using the Madhwa Matrimony Design System (Dark Slate & Light Ivory themes, `Plus Jakarta Sans` / `Inter` / `JetBrains Mono`).
- **`apps/api`** — Fastify + TypeScript + Prisma ORM backend backed by PostgreSQL, `sharp` photo sanitization (EXIF/GPS stripping + WebP conversion), private photo serving (local disk or Cloudflare R2 presigned URLs), `HttpOnly` cookie sessions, and full audit/analytics logging.
- **`packages/shared`** — Shared Zod schemas, Indian mobile validation (`+91` `[6-9]XXXXXXXXX`), sorted `GOTRAS`, `MATHAS`, and `MOTHER_TONGUES`.
- **`legacy-mvp`** — Archived zero-dependency PowerShell MVP for reference.

## Key Features

- **Indian Mobile OTP Login:** Strict 10-digit Indian mobile validation before OTP generation, first-time user name registration, and pluggable `IOtpProvider` (`OTP_MODE="demo"` for testing or `"msg91"` for India DLT SMS).
- **2–4 Photos & Bio:** Profiles require 2–4 photos (sanitized with `sharp`), Gotra, Matha, Nakshatra, education, family details, and verified contact/address.
- **Mandatory Admin Approval & Anti-Abuse:**
  - New profiles remain `PENDING_ADMIN` (hidden from public browse and photo endpoints) until verified by an admin.
  - Contact phone numbers and residential addresses are redacted server-side until a contact request is approved by an admin.
  - Profile reporting, role-based access control (`ADMIN` vs `MEMBER`), and a full **Audit & Analytics** dashboard.

## Local Development

1. **Configure environment variables:**
   Copy `apps/api/.env.example` to `apps/api/.env` and set `DATABASE_URL` and `SESSION_SECRET`.
2. **Install & build:**
   ```bash
   npm install
   npm --workspace=@madhwa/shared run build
   npm --workspace=@madhwa/api run prisma:generate
   ```
3. **Migrate & seed PostgreSQL:**
   ```bash
   npm --workspace=@madhwa/api run prisma:migrate
   npm --workspace=@madhwa/api run prisma:seed
   ```
4. **Run tests & start servers:**
   ```bash
   npm run test:api
   npm run build
   npm run dev:api
   npm run dev:web
   ```
   Or on Windows, double-click `start-prod.bat`.
