# Madhwa Vivaha — Trainee Deployment Handbook

Welcome! This handbook is written for **someone with zero prior deployment experience**. By following it step by step, you will be able to take code from GitHub, deploy updates safely to the cloud, verify that everything works on a real phone, and fix common problems without guessing.

---

## 1. The Big Picture (Plain-English Overview)

Instead of putting everything on one computer, **Madhwa Vivaha** uses four specialized cloud services that talk to each other automatically whenever code is pushed to GitHub (`https://github.com/parimala-ai/madhwa-vivaha.git`):

```mermaid
flowchart TB
    G["GitHub Repository<br/>(parimala-ai/madhwa-vivaha)"] -->|"Auto-builds Frontend"| V["1. Vercel<br/>Website & Mobile UI (apps/web)"]
    G -->|"Auto-builds Backend"| R["2. Render<br/>API Server (apps/api)"]
    U["Users on Mobile / Desktop"] -->|"Opens https://...vercel.app"| V
    V -->|"Forwards /api/* calls"| R
    R -->|"Saves users, profiles, audit logs"| N["3. Neon PostgreSQL<br/>Database (vivaha.prod schema)"]
    R -->|"Stores & signs private photos"| CF["4. Cloudflare R2<br/>Private Photo Storage"]
    R -->|"Sends real OTP (only when OTP_MODE=msg91)"| M["5. MSG91<br/>India SMS Service"]
```

### What Each Service Does
| Tool | Plain-English Role | Folder / Config in Repo |
| :--- | :--- | :--- |
| **GitHub** | Stores the master copy of all code. Pushing code here triggers deployments. | Entire repo |
| **Vercel** | Runs the **Frontend** (buttons, pages, forms users see on their phones) over `https://`. | `apps/web` + [vercel.json](../apps/web/vercel.json) |
| **Render** | Runs the **Backend API** (checks login OTPs, resizes/cleans photos, enforces admin rules). | `apps/api` + [render.yaml](../render.yaml) |
| **Neon** | Runs the **PostgreSQL Database** (stores profiles, users, contact requests, and audit logs). | `apps/api/prisma` |
| **Cloudflare R2** | Stores **profile photos privately** so unapproved photos cannot be viewed by strangers. | Configured via `R2_*` env vars |

### Mini Glossary (Terms You Will See)
- **Environment Variable (Env Var):** A secret setting stored in Vercel/Render (like a database password or API key) instead of being written inside the code.
- **Database Schema (`vivaha.prod`):** A named "folder" inside PostgreSQL. This project **never** uses PostgreSQL's default `public` schema:
  - Local coding uses `vivaha.dev`
  - Automated tests use `vivaha.test`
  - Live cloud uses **`vivaha.prod`**
- **Build Command vs. Start Command:** **Build** converts TypeScript code into runnable JavaScript; **Start** actually turns the server on.
- **Cold Start:** On Render's free plan, the backend goes to sleep after 15 minutes with no visitors. The first visitor after a break waits ~30–50 seconds while it wakes up.

---

## 2. Five Golden Rules (Read Before Every Deploy)

1. **Never commit secret files:** Never upload `.env` or `.env.local` to GitHub. Always check `git status` before running `git push`.
2. **Test locally before pushing:** Always run `npm run build` and `npm run test:api` on your computer first. Never push broken code to `main`.
3. **Always deploy Backend (Render) before Frontend (Vercel)** on a brand-new setup, because Vercel needs Render's URL during its build.
4. **Always check `?schema=vivaha.prod` (or `&schema=vivaha.prod`):** Your Neon `DATABASE_URL` in Render must always end with `schema=vivaha.prod` so production tables are isolated from `public`.
5. **If you change `API_INTERNAL_URL` in Vercel, click Redeploy:** Next.js bakes `API_INTERNAL_URL` in during the **build** step, not at runtime.

---

## 3. One-Time Cloud Setup (First Time Only)

You only do Steps 3.1 to 3.6 **once** when creating a new cloud environment. After that, routine code updates use **Section 4**.

### 3.1 Make Sure Latest Code Is on GitHub
Open PowerShell in the project folder (`e:\My Projects\matri` or your clone folder) and verify everything passes locally:

```powershell
npm.cmd run build
npm.cmd run test:api
git status
```

If there are clean changes ready to deploy (and **no** `.env` files listed):

```powershell
git add .
git commit -m "chore: ready for deployment"
git push origin main
```

---

### 3.2 Create the Database on Neon (PostgreSQL)
1. Go to [neon.tech](https://neon.tech) and sign up / sign in.
2. Click **Create Project** → name it `madhwa-vivaha`.
3. Pick **AWS Asia Pacific (Mumbai)** or **Singapore** (fastest for India testers).
4. Copy the **Connection String**. It looks like:
   ```text
   postgresql://neondb_owner:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   ```
5. **IMPORTANT:** Add `&schema=vivaha.prod` to the very end so it becomes:
   ```text
   postgresql://neondb_owner:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&schema=vivaha.prod
   ```
   Save this full string in a temporary notepad while setting up Render (do **not** save it in git).

---

### 3.3 Create Private Photo Storage on Cloudflare R2
1. Sign in to [dash.cloudflare.com](https://dash.cloudflare.com).
2. In the left menu, click **R2 Object Storage** → **Create bucket**.
3. Name it `madhwa-vivaha-photos`.
4. **Leave Public Access OFF.** *(Why? Profiles waiting for admin approval must keep their photos private. Our API generates temporary 15-minute signed links only for authorized viewers.)*
5. Go back to **R2** overview → **Manage R2 API Tokens** → **Create API Token**:
   - **Permissions:** **Object Read & Write**
   - **Specify bucket:** `madhwa-vivaha-photos`
6. Save these 4 values from the confirmation screen (you only see the secret once!):
   - `R2_ACCOUNT_ID` (also visible in the R2 overview sidebar as "Account ID")
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME` = `madhwa-vivaha-photos`
   - `ADMIN_PASSWORD` = *(choose a strong password, `8+` characters, used at `/admin/login`)*

---

### 3.4 Deploy the Backend API (`apps/api`) on Render
1. Sign in to [render.com](https://render.com) with GitHub.
2. Click **New +** → **Blueprint**.
3. Select the repository **`parimala-ai/madhwa-vivaha`**.
   - Render reads [render.yaml](../render.yaml) automatically—you do **not** need to type build or start commands.
4. Render will ask you to fill in the secret Environment Variables:
   - `DATABASE_URL` = *(paste your full Neon URL ending with `&schema=vivaha.prod`)*
   - `CORS_ORIGIN` = `*` *(temporary! You will replace `*` with your Vercel URL in Step 3.6)*
   - `R2_ACCOUNT_ID` = *(from Step 3.3)*
   - `R2_ACCESS_KEY_ID` = *(from Step 3.3)*
   - `R2_SECRET_ACCESS_KEY` = *(from Step 3.3)*
   - `R2_BUCKET_NAME` = `madhwa-vivaha-photos`
   - `ADMIN_PASSWORD` = *(choose a strong password, `8+` characters, used at `/admin/login`)*
5. Click **Apply** and wait 3–5 minutes for status **Live**.
6. Copy your new Render URL (for example: `https://madhwa-vivaha-api.onrender.com`).
7. **Test it in your browser:** Open `https://madhwa-vivaha-api.onrender.com/api/health`.
   - You should see: `{"ok":true,"service":"madhwa-vivaha-api","otpMode":"demo"}`.

---

### 3.5 Create Tables & Load Sample Profiles (`prisma:seed`)
Render automatically creates empty database tables when it boots (`prisma migrate deploy`), **but** a brand-new database has zero sample profiles or demo admin accounts until you run the seed script once.

From your PC in PowerShell (at repo root):

```powershell
$env:DATABASE_URL="postgresql://...your-neon-url...?sslmode=require&schema=vivaha.prod"
$env:STORAGE_MODE="r2"
$env:R2_ACCOUNT_ID="your-r2-account-id"
$env:R2_ACCESS_KEY_ID="your-r2-access-key"
$env:R2_SECRET_ACCESS_KEY="your-r2-secret-key"
$env:R2_BUCKET_NAME="madhwa-vivaha-photos"

npx.cmd --workspace=@madhwa/api prisma migrate deploy
npm.cmd --workspace=@madhwa/api run prisma:seed
```

When it finishes, you will see: `Seeded PostgreSQL database for Madhwa Vivaha.`
Close that PowerShell window afterward so those temporary secrets don't stay in memory.

---

### 3.6 Deploy the Frontend Website (`apps/web`) on Vercel
1. Sign in to [vercel.com](https://vercel.com) with GitHub.
2. Click **Add New...** → **Project** → import **`parimala-ai/madhwa-vivaha`**.
3. **CRITICAL:** Next to **Root Directory**, click **Edit** and choose **`apps/web`**.
   - This makes Vercel read [apps/web/vercel.json](../apps/web/vercel.json) automatically.
4. Expand **Environment Variables** *before* clicking Deploy, and add:
   - **Name:** `API_INTERNAL_URL`
   - **Value:** `https://madhwa-vivaha-api.onrender.com` *(your exact Render URL from Step 3.4, **with NO trailing `/`**)*
5. Click **Deploy** and wait ~2 minutes.
6. Copy your live Vercel URL (for example: `https://madhwa-vivaha.vercel.app`).
7. **Final Lock-Down on Render:** Go back to **Render** → `madhwa-vivaha-api` → **Environment** → edit `CORS_ORIGIN`:
   - Change `*` to `https://madhwa-vivaha.vercel.app` (your exact Vercel URL, no trailing slash) and click **Save Changes**.

---

## 4. Day-to-Day Deployments (How to Release Future Updates)

Once Section 3 is set up, you **do not** recreate Neon, R2, Render, or Vercel for normal code updates. Follow the matching scenario below:

| What Changed in Code? | What You Do Locally Before Pushing | What Happens Automatically After `git push origin main` |
| :--- | :--- | :--- |
| **Only UI / text / styles** (`apps/web`) | `npm run build` | Vercel rebuilds and deploys in ~1–2 min. |
| **Only Backend logic** (`apps/api/src`) | `npm run build` and `npm run test:api` | Render rebuilds and restarts the API in ~2–3 min. |
| **Shared rules/dropdowns** (`packages/shared`) | `npm run build` and `npm run test:api` | Both Vercel and Render rebuild `@madhwa/shared` automatically (`vercel.json` and `render.yaml` handle it). |
| **Database table/column change** (`apps/api/prisma/schema.prisma`) | 1. Create a migration: `npx --workspace=@madhwa/api prisma migrate dev --name <short_name>`<br>2. Sync test DB & run `npm run test:api`<br>3. Commit the new `apps/api/prisma/migrations/...` folder! | Render runs `prisma migrate deploy` automatically on boot before starting the server. |
| **Just want a 1-hour preview from your laptop** | Run local Postgres (`vivaha.dev`), API (`4000`), Web (`3000`), then run `.\scripts\mobile-tunnel.ps1` | Prints a temporary `https://*.trycloudflare.com` URL (stops when laptop sleeps/closes). |

> **Database Safety Rule for Trainees:** Never edit or delete old folders inside `apps/api/prisma/migrations/`. Always create a **new** migration with `prisma migrate dev`.

---

## 5. Mandatory Post-Deploy Verification (5-Minute Test Script)

Run these checks on your mobile phone after every deployment before telling stakeholders it is ready:

1. **API Health:** Open `https://<your-vercel-domain>/api/health` → confirm `{"ok":true,"service":"madhwa-vivaha-api",...}`.
2. **Browse & Photos:** Open `https://<your-vercel-domain>/browse` → confirm 4 verified profiles load with crisp photos (if Render was sleeping, wait 40s and refresh once).
3. **Demo Login (Member):**
   - Tap Login → enter `+91 98450 22190` → OTP `482910`.
   - Open a profile → confirm phone and address show as **Protected** until requested/approved.
4. **Closed-Community Sign-Up Gate:**
   - Try signing in with an unregistered Indian number (e.g., `9876543210`) → confirm OTP is blocked.
   - Switch to **Sign Up**, enter Mobile Number + Full Name + optional Referred By → confirm it shows that Community Admin (Ashwini) will contact the provided number for verification.
5. **Add / Edit Profile & Photos:**
   - Sign in as Member (`+91 98450 22190`), go to **Add** (or open a submitted profile → **Edit & Manage Photos**), upload 2 photos, remove one, upload a replacement, and save → confirm it enters **Pending Admin Approval** (`status = PENDING_ADMIN`).
6. **Admin Approval & Audit Check:**
   - Go to `/admin/login`, sign in as Admin (`+91 88976 13936`) using your `ADMIN_PASSWORD` (note: SMS OTP is disabled for admin accounts) → approve the pending Sign-Up and profile → open **Audit & Analytics** tab and confirm your recent actions appear in the log.

---

## 6. Troubleshooting Playbook (Symptom → Fix)

| Symptom | Likely Cause | How to Fix It |
| :--- | :--- | :--- |
| **`/api/health` on Vercel gives `404` or `502`, or Login says "Request failed"** | `API_INTERNAL_URL` in Vercel is missing, has a trailing `/`, or was changed without redeploying; OR Render Free is waking up. | 1. Open Render `/api/health` directly to wake it up.<br>2. In Vercel → **Settings → Environment Variables**, verify `API_INTERNAL_URL=https://madhwa-vivaha-api.onrender.com` (no trailing slash).<br>3. Go to Vercel → **Deployments → ... → Redeploy**. |
| **Browser Console shows CORS error** | `CORS_ORIGIN` on Render doesn't match the exact `https://` Vercel domain. | In Render → **Environment**, set `CORS_ORIGIN` to exact Vercel URL (e.g., `https://madhwa-vivaha.vercel.app`, no trailing `/`). Wait ~2 min for Render restart. |
| **Profile cards load, but photos are broken (`403` or `404`)** | `STORAGE_MODE` is not `r2`, `R2_*` keys are wrong, or seed script wasn't run with `STORAGE_MODE="r2"`. | Check Render env vars (`STORAGE_MODE=r2`, `R2_*`). Re-verify R2 API token has **Object Read & Write** on `madhwa-vivaha-photos`. |
| **Render logs say `relation "User" does not exist` or tables went into `public`** | `DATABASE_URL` is missing `&schema=vivaha.prod`. | Update `DATABASE_URL` in Render to end with `&schema=vivaha.prod`, then trigger **Manual Deploy** on Render. |
| **Vercel build fails with `Cannot find module '@madhwa/shared'`** | Root Directory in Vercel was left as `.` instead of `apps/web`, so `vercel.json` was skipped. | In Vercel → **Settings → General → Root Directory**, set to `apps/web` and Redeploy. |
| **Phone browser shows old broken error after a fix** | Mobile browser cached an older error response or Service Worker state. | Do a hard refresh / close the tab and reopen in a fresh tab. |

---

## 7. Checklist Before Real Public Launch (Moving Off Demo Mode)

Right now, `render.yaml` deploys with `OTP_MODE=demo` so testers can sign in without SMS charges. **Before inviting real families publicly:**

1. Register with **MSG91** (with India DLT Entity + OTP Template approval).
2. In **Render → Environment**, update:
   - `OTP_MODE` = `msg91`
   - `MSG91_AUTH_KEY` = *(your MSG91 key)*
   - `MSG91_TEMPLATE_ID` = *(your DLT template ID)*
3. **Verify Admin Accounts:** Connect to Neon (`vivaha.prod` schema) and verify Ashwini (`+91 88976 13936`) is the intended `ADMIN` in `"vivaha.prod"."User"` (and no unintended test accounts have `role = 'ADMIN'`).
4. Remove or archive any dummy test profiles via the Admin panel so only genuine community profiles remain visible.
