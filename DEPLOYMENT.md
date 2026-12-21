# Madhwa Vivaha — Deployment Guide

This guide covers:
- **Option 1 (24/7 Cloud Beta):** **Vercel + Render + Neon PostgreSQL (`vivaha.prod`) + Supabase Storage** using [render.yaml](render.yaml) and [apps/web/vercel.json](apps/web/vercel.json).
- **Option 4 (Instant Mobile Testing from Your PC):** Temporary HTTPS URL via Cloudflare Quick Tunnel ([scripts/mobile-tunnel.ps1](scripts/mobile-tunnel.ps1)) — jump to [Option 4](#option-4-instant-mobile-quick-tunnel-local-pc).
- **New to deployments?** See the step-by-step trainee handbook at [docs/deployment_training.md](docs/deployment_training.md) (no prior experience required).

---

## Step 1: Create PostgreSQL Database on Neon (Free Tier)

1. Sign up at [neon.tech](https://neon.tech) and create a new project (`madhwa-vivaha`).
2. Choose the closest region to your testers (e.g., AWS Asia Pacific **Mumbai** or **Singapore**).
3. Copy the **Connection String** (`postgresql://...?sslmode=require`) and append `&schema=vivaha.prod` so production tables live in the `vivaha.prod` schema instead of `public` (`postgresql://...?sslmode=require&schema=vivaha.prod`). This is your production `DATABASE_URL`.

---

## Step 2: Create Private Photo Bucket on Supabase Storage (Free Tier)

1. Sign up at [supabase.com](https://supabase.com) and create/open your project.
2. Go to **Storage** → **New bucket** named `madhwa-vivaha-photos` and leave **Public bucket OFF** (private bucket — the API issues short-lived 15-minute signed URLs only for authorized viewers).
3. Go to **Project Settings** → **API** and copy:
   - `SUPABASE_URL` (Project URL, e.g. `https://<project-ref>.supabase.co`)
   - `SUPABASE_SERVICE_ROLE_KEY` (`service_role` secret key — never expose this in frontend/Vercel)
   - `SUPABASE_BUCKET_NAME` = `madhwa-vivaha-photos`

*(Note: Cloudflare R2 via `STORAGE_MODE=r2` is also supported if you ever switch back.)*

---

## Step 3: Deploy Backend API (`apps/api`) on Render

1. Push your code to `https://github.com/parimala-ai/madhwa-vivaha.git`.
2. Sign up at [render.com](https://render.com) → **New +** → **Blueprint** → connect `parimala-ai/madhwa-vivaha`.
   Render automatically reads `render.yaml` (`buildCommand`, `startCommand`, `/api/health` check, and `SESSION_SECRET` auto-generation).
3. Fill in the prompted environment variables:
   - `DATABASE_URL`: Your Neon connection string ending with `&schema=vivaha.prod`
   - `CORS_ORIGIN`: Temporarily `*` (once Vercel deploys in Step 5, update this to `https://<your-vercel-app>.vercel.app`)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (and `SUPABASE_BUCKET_NAME` = `madhwa-vivaha-photos`)
   - `ADMIN_PASSWORD`: A strong password (`8+` chars) for Admin Sign In at `/admin/login` (SMS OTP is disabled for `ADMIN` accounts)
4. Wait for the Render service to go **Live**, and copy its URL (e.g. `https://madhwa-vivaha-api.onrender.com`).
5. Verify health in browser: `https://madhwa-vivaha-api.onrender.com/api/health` → `{"ok":true,"service":"madhwa-vivaha-api","otpMode":"demo"}`.

> **Free tier note:** Render's free web service spins down after 15 minutes of inactivity (~30–50s wake-up on the first request). Upgrade to Starter (\$7/mo) when you want instant responses 24/7.

---

## Step 4: Run One-Time Production Seed (Sample Profiles & Supabase Photos)

From your local terminal (pointing at the Neon DB and Supabase Storage bucket), run the seed script once (reads `apps/api/prisma/seed-data/`) so testers immediately see the 4 verified profiles + 2 pending admin queue profiles + demo accounts + Ashwini's admin password hash:

```powershell
# Windows PowerShell
$env:DATABASE_URL="postgresql://...your-neon-url...?sslmode=require&schema=vivaha.prod"
$env:STORAGE_MODE="supabase"
$env:SUPABASE_URL="https://your-project-ref.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="your-service-role-key"
$env:SUPABASE_BUCKET_NAME="madhwa-vivaha-photos"
$env:ADMIN_PASSWORD="YourStrongAdminPassword"

npx.cmd --workspace=@madhwa/api prisma migrate deploy
npm.cmd --workspace=@madhwa/api run prisma:seed
```

*(Or run `npm --workspace=@madhwa/api run prisma:seed` inside Render's Web Service **Shell** tab if on a paid tier.)*

---

## Step 5: Deploy Frontend PWA (`apps/web`) on Vercel

1. Sign up at [vercel.com](https://vercel.com) → **Add New Project** → import `parimala-ai/madhwa-vivaha`.
2. Set **Root Directory** to **`apps/web`** (Vercel will read `apps/web/vercel.json` automatically).
3. Under **Environment Variables**, add **before deploying**:
   - `API_INTERNAL_URL` = `https://madhwa-vivaha-api.onrender.com` *(your exact Render URL from Step 3, no trailing slash)*
4. Click **Deploy**.
   > **Important:** Next.js evaluates `API_INTERNAL_URL` in `next.config.ts` during `next build`. If you ever change `API_INTERNAL_URL`, trigger a **Redeploy** in Vercel.
5. Once Vercel gives you `https://<your-app>.vercel.app`, go back to **Render** → **Environment** and set:
   - `CORS_ORIGIN` = `https://<your-app>.vercel.app`

---

## Step 6: Smoke Test as a Tester

1. Open `https://<your-app>.vercel.app` on Android Chrome / iOS Safari.
2. Verify PWA install prompt / "Add to Home Screen" works (now served over HTTPS).
3. Test:
   - Attempting Sign In with an unregistered Indian mobile number → confirm OTP is blocked (`403`)
   - Submitting **Sign Up** (`phone`, `name`, optional `referredBy`) → confirm admin-contact confirmation screen
   - Signing in as Admin (`+91 88976 13936`) at **`/admin/login`** using your `ADMIN_PASSWORD` → approve the Sign-Up & profile, and check **Audit & Analytics**

---

## Switching to Real SMS OTP Later (Production Launch)

1. Complete India **DLT** Entity + OTP Template registration and configure **MSG91**.
2. In **Render → Environment**, set:
   - `OTP_MODE` = `msg91`
   - `MSG91_AUTH_KEY` = `<your-key>`
   - `MSG91_TEMPLATE_ID` = `<your-template-id>`
3. Verify the Community Admin account (`+91 88976 13936`, Ashwini) in PostgreSQL `User` table is the only `ADMIN` before inviting the wider community.

---

## Option 4: Instant Mobile Quick Tunnel (Local PC)

For immediate mobile testing without setting up Neon, R2, Render, or Vercel:

1. Ensure your local dev stack is running against PostgreSQL (`vivaha.dev` schema):
   - PostgreSQL 17 on `127.0.0.1:5432`
   - Fastify API on port `4000` (`npm run dev:api` or `node dist/server.js`)
   - Next.js Web on port `3000` (`npm run dev:web` or `next start -H 0.0.0.0 -p 3000`)
2. Run the helper script from the repository root:
   ```powershell
   .\scripts\mobile-tunnel.ps1
   ```
   The script uses `cloudflared` (installing it to `%LOCALAPPDATA%\Programs\cloudflared\cloudflared.exe` if absent) and prints a temporary `https://<random>.trycloudflare.com` URL forwarding to `http://127.0.0.1:3000`.
3. Open that `https://` URL on any phone (mobile data or Wi-Fi). All `/api/*` requests stay same-origin via Next.js rewrites, and `OTP_MODE="demo"` lets testers log in immediately.
   > **Note:** The tunnel URL stops working as soon as you close the script or put your PC to sleep.
