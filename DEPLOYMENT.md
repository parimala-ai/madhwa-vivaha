# Madhwa Vivaha — Cloud Deployment Guide (Option 1)

This guide deploys **Madhwa Vivaha** for 24/7 public/tester access on **Vercel + Render + Neon PostgreSQL + Cloudflare R2** using the repo's pre-configured [render.yaml](render.yaml) and [apps/web/vercel.json](apps/web/vercel.json).

---

## Step 1: Create PostgreSQL Database on Neon (Free Tier)

1. Sign up at [neon.tech](https://neon.tech) and create a new project (`madhwa-vivaha`).
2. Choose the closest region to your testers (e.g., AWS Asia Pacific **Mumbai** or **Singapore**).
3. Copy the **Connection String** (`postgresql://...?sslmode=require`) and append `&schema=vivaha.prod` so production tables live in the `vivaha.prod` schema instead of `public` (`postgresql://...?sslmode=require&schema=vivaha.prod`). This is your production `DATABASE_URL`.

---

## Step 2: Create Private Photo Bucket on Cloudflare R2 (Free Tier)

1. Sign up at [dash.cloudflare.com](https://dash.cloudflare.com) → **R2 Object Storage** → **Create bucket** named `madhwa-vivaha-photos` (leave public access **OFF** — the API issues short-lived signed URLs only for approved profiles).
2. Go to **R2** → **Manage R2 API Tokens** → **Create API token** with **Object Read & Write** permission for `madhwa-vivaha-photos`.
3. Save:
   - `R2_ACCOUNT_ID` (shown in R2 dashboard URL/overview)
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME` = `madhwa-vivaha-photos`

---

## Step 3: Deploy Backend API (`apps/api`) on Render

1. Push your code to `https://github.com/parimala-ai/madhwa-vivaha.git`.
2. Sign up at [render.com](https://render.com) → **New +** → **Blueprint** → connect `parimala-ai/madhwa-vivaha`.
   Render automatically reads `render.yaml` (`buildCommand`, `startCommand`, `/api/health` check, and `SESSION_SECRET` auto-generation).
3. Fill in the prompted environment variables:
   - `DATABASE_URL`: Your Neon connection string ending with `&schema=vivaha.prod`
   - `CORS_ORIGIN`: Temporarily `*` (once Vercel deploys in Step 5, update this to `https://<your-vercel-app>.vercel.app`)
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`
4. Wait for the Render service to go **Live**, and copy its URL (e.g. `https://madhwa-vivaha-api.onrender.com`).
5. Verify health in browser: `https://madhwa-vivaha-api.onrender.com/api/health` → `{"ok":true,"service":"madhwa-vivaha-api","otpMode":"demo"}`.

> **Free tier note:** Render's free web service spins down after 15 minutes of inactivity (~30–50s wake-up on the first request). Upgrade to Starter (\$7/mo) when you want instant responses 24/7.

---

## Step 4: Run One-Time Production Seed (Sample Profiles & R2 Photos)

From your local terminal (pointing at the Neon DB and Cloudflare R2 bucket), run the seed script once so testers immediately see the 4 verified profiles + 2 pending admin queue profiles + demo accounts:

```powershell
# Windows PowerShell
$env:DATABASE_URL="postgresql://...your-neon-url...?sslmode=require&schema=vivaha.prod"
$env:STORAGE_MODE="r2"
$env:R2_ACCOUNT_ID="your-r2-account-id"
$env:R2_ACCESS_KEY_ID="your-r2-access-key"
$env:R2_SECRET_ACCESS_KEY="your-r2-secret"
$env:R2_BUCKET_NAME="madhwa-vivaha-photos"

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
   - First-time registration with a 10-digit Indian mobile number (`6–9...`) + Name + Demo OTP
   - Uploading 2–4 real phone photos (`Add Profile`) → confirm it does not appear in Browse until approved
   - Signing in as Demo Admin (`+91 98450 00001`, OTP `482910`) → approve profile & check **Audit & Analytics**

---

## Switching to Real SMS OTP Later (Production Launch)

1. Complete India **DLT** Entity + OTP Template registration and configure **MSG91**.
2. In **Render → Environment**, set:
   - `OTP_MODE` = `msg91`
   - `MSG91_AUTH_KEY` = `<your-key>`
   - `MSG91_TEMPLATE_ID` = `<your-template-id>`
3. Update the demo Admin phone (`+91 98450 00001`) in PostgreSQL `User` table to your real community admin's mobile number before inviting the wider community.
