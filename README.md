# Madhwa Vivaha — Community Matrimony

A minimalist, senior-citizen-friendly, admin-moderated matrimony Progressive Web App (PWA) built for the Madhwa community.

---

## 1. Monorepo Structure & Team Ownership

| Path | Package | Owner | Purpose |
| :--- | :--- | :--- | :--- |
| `apps/web` | `@madhwa/web` | **Frontend Team** | Next.js 15 (App Router, React 19, TypeScript) mobile-first PWA |
| `apps/api` | `@madhwa/api` | **Backend Team** | Fastify + TypeScript REST API, `sharp` photo sanitization, auth, RBAC, audit |
| `apps/api/prisma` | `@madhwa/api` | **Database Team** | PostgreSQL schema, SQL migrations, seed script, and `seed-data/` assets |
| `packages/shared` | `@madhwa/shared` | **Shared (All)** | Zod validation schemas, Indian phone helpers, sorted `GOTRAS`, `MATHAS`, `MOTHER_TONGUES` |
| `scripts` | — | **Dev / QA** | Local mobile HTTPS quick-tunnel helper (`mobile-tunnel.ps1`) |

---

## 2. Common Prerequisites (All Workstations)

1. **Git:** [git-scm.com/downloads](https://git-scm.com/downloads)
2. **Node.js 22 LTS** (`v22+` and `npm 10+`): [nodejs.org](https://nodejs.org)
3. **Clone and install workspace dependencies:**
   ```bash
   git clone https://github.com/parimala-ai/madhwa-vivaha.git
   cd madhwa-vivaha
   npm install
   npm --workspace=@madhwa/shared run build
   ```
   > **Windows PowerShell note:** If `npm` / `npx` is blocked by execution policy (`UnauthorizedAccess`), run `npm.cmd` and `npx.cmd` instead.

---

## 3. Database Developer Setup (`apps/api/prisma`)

Database developers manage the PostgreSQL schema (`apps/api/prisma/schema.prisma`), migrations, indexes, and seed data.

### Requirements
- **PostgreSQL 16 or 17** running locally on `127.0.0.1:5432` (or Docker / Neon PostgreSQL).

### Setup Steps
1. **Create development and test databases** in PostgreSQL:
   ```sql
   CREATE DATABASE madhwa_vivaha;
   CREATE DATABASE madhwa_vivaha_test;
   ```
2. **Configure `apps/api/.env`** from `apps/api/.env.example`:
   ```bash
   cp apps/api/.env.example apps/api/.env
   ```
   This project avoids PostgreSQL's `public` schema in favor of dedicated schemas (`vivaha.dev`, `vivaha.test`, and `vivaha.prod`). Update `DATABASE_URL` and `TEST_DATABASE_URL` if your Postgres username/password/port differs:
   ```env
   DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/madhwa_vivaha?schema=vivaha.dev"
   TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/madhwa_vivaha_test?schema=vivaha.test"
   ```
3. **Generate Prisma Client & apply migrations:**
   ```bash
   npm run prisma:generate
   npx --workspace=@madhwa/api prisma migrate deploy
   ```
   Also sync the test database schema:
   ```bash
   # Bash / macOS / Linux
   DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/madhwa_vivaha_test?schema=vivaha.test" npx --workspace=@madhwa/api prisma migrate deploy
   ```
   ```powershell
   # Windows PowerShell
   $env:DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/madhwa_vivaha_test?schema=vivaha.test"
   npx.cmd --workspace=@madhwa/api prisma migrate deploy
   ```
4. **Seed initial Madhwa community profiles, users, and audit logs** (reads `apps/api/prisma/seed-data/seed.json` and sanitizes sample portraits in `apps/api/prisma/seed-data/profiles/`):
   ```bash
   npm run prisma:seed
   ```
5. **Useful Database Commands:**
   - Open visual DB browser: `npx --workspace=@madhwa/api prisma studio`
   - Create a new migration after editing `schema.prisma`:
     `npx --workspace=@madhwa/api prisma migrate dev --name describe_your_change`
   - Validate schema without migrating: `npx --workspace=@madhwa/api prisma validate`

> **DB Team Guidelines:** Never edit already-applied files under `apps/api/prisma/migrations/`. Always create a new migration, update `prisma/seed.ts` if new required fields are added, and re-run `npm run test:api` before opening a PR.

---

## 4. Backend Developer Setup (`apps/api`)

Backend developers own the Fastify server, authentication/OTP providers, `sharp` photo pipeline, Cloudflare R2 storage, RBAC, and audit/analytics endpoints.

### Setup Steps
1. Complete the **Database Setup** above (local Postgres or a shared dev Neon `DATABASE_URL`).
2. Review `apps/api/.env` (copied from `apps/api/.env.example`):
   - `PORT=4000` / `HOST=0.0.0.0`
   - `SESSION_SECRET` — at least 16+ chars (use a 32+ char random secret in production)
   - `OTP_MODE="demo"` — returns `demoCode` in `/api/auth/send-otp` for testing; set `"msg91"` + `MSG91_AUTH_KEY` + `MSG91_TEMPLATE_ID` for India DLT SMS
   - `STORAGE_MODE="local"` — stores sanitized WebP photos in `apps/api/uploads/`; set `"supabase"` + `SUPABASE_*` vars (or `"r2"` + `R2_*` vars) for private cloud photo buckets
   - `CORS_ORIGIN` — comma-separated allowed frontend origins
   - `ADMIN_PASSWORD` — strong bootstrap password (`8+` chars) for `/admin/login` (`scrypt`-hashed into `User.passwordHash` on seed/first login)
3. **Start the Backend API in watch mode:**
   ```bash
   npm run dev:api
   ```
   Verify health at `http://127.0.0.1:4000/api/health` → `{"ok":true,"service":"madhwa-vivaha-api","otpMode":"demo"}`.
4. **Run Backend Integration Tests & Typecheck:**
   ```bash
   npm run test:api
   npm --workspace=@madhwa/api run build
   ```
   *(Tests in `apps/api/tests/api.test.ts` use `TEST_DATABASE_URL` and truncate only the test DB.)*

### Backend Security Rules to Preserve
- All login numbers must pass `normalizeIndianPhone()` (`+91[6-9]\d{9}`).
- First-time users must provide `name` (`>= 2` chars) before account creation.
- `contactPhone` and `residentialAddress` must remain `null` in all profile APIs unless the requester is `ADMIN`, the profile owner, or has an `APPROVED` `ContactRequest`.
- Unapproved profile photos (`status !== 'APPROVED'`) must return `403` from `/api/photos/*` to other members.
- All uploads must go through `sanitizeAndProcessImage()` (`sharp`) to strip EXIF/GPS metadata.

---

## 5. Frontend Developer Setup (`apps/web`)

Frontend developers own the Next.js 15 App Router pages, React components, PWA manifest/service worker, and Stitch Design System styles (`apps/web/src/app/globals.css`).

Next.js proxies all `/api/*` requests via `apps/web/next.config.ts` to `API_INTERNAL_URL`, so `HttpOnly` session cookies work seamlessly without CORS issues.

### Option A: Connect to a Teammate's / Staging API (No Local DB Needed)
1. Create `apps/web/.env.local` from `apps/web/.env.example`:
   ```bash
   cp apps/web/.env.example apps/web/.env.local
   ```
   Set `API_INTERNAL_URL` to your backend developer's LAN URL or staging API:
   ```env
   API_INTERNAL_URL="http://192.168.0.10:4000"
   ```
2. Start the Next.js dev server:
   ```bash
   npm run dev:web
   ```
   Open `http://localhost:3000/`.

### Option B: Run Full Stack Locally
1. Ensure PostgreSQL and `npm run dev:api` (port `4000`) are running.
2. Keep default `API_INTERNAL_URL="http://127.0.0.1:4000"` (no `.env.local` needed).
3. Start Next.js:
   ```bash
   npm run dev:web
   ```

### Mobile Testing on Same Wi-Fi or Option 4 Quick Tunnel
- **Same Wi-Fi:** `dev:web` binds to `0.0.0.0:3000`. Find your computer's Wi-Fi IPv4 address (`ipconfig` on Windows, `ifconfig`/`ip addr` on macOS/Linux) and open `http://<YOUR_PC_IP>:3000/` on your phone.
- **Public HTTPS Quick Tunnel (Option 4):** With local Postgres (`vivaha.dev`), API (`4000`), and Web (`3000`) running, run `.\scripts\mobile-tunnel.ps1` (Windows) — it auto-installs `cloudflared` if missing and generates a temporary `https://*.trycloudflare.com` URL for mobile testers anywhere. See [DEPLOYMENT.md](DEPLOYMENT.md#option-4-instant-mobile-quick-tunnel-local-pc) for details.

### Frontend Checks Before PR
```bash
npm --workspace=@madhwa/web run lint
npm --workspace=@madhwa/web run build
```

---

## 6. Working on Shared Types & Validation (`packages/shared`)

Both `@madhwa/api` and `@madhwa/web` import `@madhwa/shared` (`packages/shared/src/index.ts`). Whenever you update Zod schemas or dropdown constants (`GOTRAS`, `MATHAS`, `MOTHER_TONGUES`), rebuild the shared package:

```bash
npm --workspace=@madhwa/shared run build
```

---

## 7. Demo Login Accounts (`OTP_MODE="demo"`)

- **Member (`MEMBER`):** `+91 98450 22190` — OTP: `482910` (Srikanth Acharya)
- **Admin (`ADMIN`):** `+91 88976 13936` (`Ashwini`) signs in via **`/admin/login`** using `ADMIN_PASSWORD` (SMS/demo OTP is disabled for admin accounts).
- **New User Sign-Up Flow (Closed Community):** Unregistered numbers cannot obtain an OTP directly; prospective members submit the **Sign Up** tab (`phone`, `name`, optional `referredBy`), and an `ADMIN` approves the request under **Admin → Sign-Ups** before they can sign in.

---

## 8. Pre-Commit Checklist (All Developers)

```bash
npm run build
npm run test:api
```

Ensure `.env` and `.env.local` files are never committed (`git status` should never list them).

---

## 9. Cloud Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for the concise deployment guide (**Vercel + Render + Neon + Supabase Storage** with [render.yaml](render.yaml) and [apps/web/vercel.json](apps/web/vercel.json)), or hand over [docs/deployment_training.md](docs/deployment_training.md) to new trainees (zero prior deployment experience assumed).

---

## 10. Developer Architecture & Requirements Docs

- [docs/requirements.md](docs/requirements.md) — Functional/non-functional requirements, RBAC, privacy rules, and product decisions with rationale.
- [docs/system_design.md](docs/system_design.md) — Monorepo architecture, engineering trade-offs, Prisma schema/indexes, core sequence flows, REST API table, and security controls.
- [docs/deployment_training.md](docs/deployment_training.md) — Beginner-friendly trainee deployment handbook (initial setup, day-to-day updates, verification script, and troubleshooting).
