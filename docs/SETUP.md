# Froggo Board — Setup & Deployment Guide

This guide walks through deploying your own personal copy of Froggo Board on the Firebase Spark (free) tier.

If you prefer an AI coding agent (Antigravity, Claude Code, Codex) to drive these steps, use [AGENT_DEPLOY.md](AGENT_DEPLOY.md) instead.

---

## Prerequisites

- **Node.js 20+** (`node --version`)
- **pnpm 10+** (`pnpm --version`)
- **Firebase CLI** (`npm install -g firebase-tools` or `npx firebase-tools`)
- **Java 21+** (only needed for local Firebase Emulators and E2E tests)
- A Google account for Firebase Console and single-owner app sign-in

Install dependencies first:

```bash
pnpm install
```

---

## 1. Create a Firebase Project and Web App

1. Sign in to the Firebase CLI:
   ```bash
   firebase login
   ```
2. Create a new Firebase project in the [Firebase Console](https://console.firebase.google.com/) (or reuse an existing Spark-tier project). Note your **Project ID** (for example, `my-froggo-board`).
3. Register a Web App in that project (CLI or Console):
   ```bash
   firebase apps:create web "Froggo Board" --project <your-project-id> --non-interactive
   ```

---

## 2. Enable Firebase Services in the Console

Complete these three one-time clicks in the Firebase Console for `<your-project-id>`:

1. **Authentication**
   - Open **Build → Authentication → Get started**.
   - Under **Sign-in method**, enable **Google**, choose a support email, and save.
   - Under **Settings → Authorized domains**, confirm `<your-project-id>.firebaseapp.com` and `<your-project-id>.web.app` are listed (Firebase adds them automatically).
2. **Cloud Firestore**
   - Open **Build → Firestore Database → Create database**.
   - Choose **Standard edition** in your preferred region and start in **Production mode** (our deploy script publishes strict single-owner rules).
3. **Firebase AI Logic (In-App Meal Photo & Text Analysis)**
   - Open **Build → AI Logic → Get started**.
   - Select the **Gemini Developer API** backend (available on Spark free tier).

---

## 3. Generate Local Config Files

Run the bootstrap script with your Firebase Project ID and Google email:

```bash
pnpm app:setup --project <your-project-id> --email <your-google-email>
```

This command fetches your Web App SDK config via the Firebase CLI and generates four gitignored files:
- `.firebaserc` — points `default` to `<your-project-id>`
- `firestore.rules` — rendered from `firestore.rules.template` locked to `<your-google-email>`
- `.env.production.local` — production Vite client config (`VITE_USE_EMULATORS=false`)
- `.env.development.local` — local emulator config (`VITE_USE_EMULATORS=true`)

> If you prefer not to fetch config via the CLI, pass `--skip-sdkconfig` along with `--api-key`, `--messaging-sender-id`, and `--app-id`. Run `pnpm app:setup --help` for all flags.

---

## 4. Optional: Enable Firebase App Check (Recommended for AI Logic)

To protect your Firebase AI Logic quota from unauthorized clients:

1. In Firebase Console, open **Build → App Check → Apps**, select your Web App, and register **reCAPTCHA Enterprise**.
2. Copy the public **reCAPTCHA Enterprise Site Key**.
3. Re-run setup with the key:
   ```bash
   pnpm app:setup --project <your-project-id> --email <your-google-email> --recaptcha-site-key <site-key>
   ```

---

## 5. Verify and Deploy

Run pre-flight checks, local E2E tests, and production deploy:

```bash
pnpm app:doctor --prod --check-auth
pnpm test:e2e:emulators
pnpm app:deploy
```

`pnpm app:deploy` validates your config, compiles the production PWA bundle (`pnpm build`), and deploys Firestore rules, Firestore indexes, and Firebase Hosting.

To preview checks and build without deploying:

```bash
pnpm app:deploy --dry-run
```

---

## 6. Install on iPhone (Safari PWA)

1. Open **`https://<your-project-id>.firebaseapp.com`** in iOS Safari.
2. Tap **Share → Add to Home Screen → Add**.
3. Launch **Froggo** from your Home Screen and sign in with your configured Google account.

> Why `.firebaseapp.com` instead of `.web.app`? iOS standalone web apps block cross-domain OAuth redirects. Hosting from `<your-project-id>.firebaseapp.com` matches `authDomain` so Google Sign-In stays first-party.

---

## 7. Optional: CLI Automations (Gmail Expense Scan & 3-Hour Meal Coach)

The `scripts/` CLI tools use `firebase-admin` to log meals, coach notes, and expenses directly to Firestore.

1. In Firebase Console, open **Project Settings → Service accounts → Generate new private key**.
2. Save the downloaded JSON file **outside the repository** at:
   ```bash
   mkdir -p ~/.config/froggo-board
   mv ~/Downloads/*firebase-adminsdk*.json ~/.config/froggo-board/service-account.json
   chmod 600 ~/.config/froggo-board/service-account.json
   ```
   Alternatively, export `GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/key.json`.
3. Test read-only summary output:
   ```bash
   pnpm exec tsx scripts/daily-summary.ts
   ```
4. View all CLI options:
   ```bash
   pnpm exec tsx scripts/log-meal.ts --help
   pnpm exec tsx scripts/log-expense.ts --help
   pnpm exec tsx scripts/daily-summary.ts --help
   pnpm exec tsx scripts/send-reminder.ts --help
   pnpm exec tsx scripts/google-health-auth.ts --help
   pnpm exec tsx scripts/sync-health.ts --help
   ```
5. *(Optional)* Enable **Google Fitbit Air / Google Health API v4 Sync** ($0 on Spark):
   - In Google Cloud Console, enable the **Google Health API**, configure the OAuth consent screen (**User type: External**, **Publishing status: Testing**), add your personal Google email under **Test users**, and add scopes `googlehealth.activity_and_fitness.readonly`, `googlehealth.sleep.readonly`, and `googlehealth.health_metrics_and_measurements.readonly`.
   - Create a **Desktop app** OAuth 2.0 Client ID and save the downloaded JSON outside the repo at `~/.config/froggo-board/google-health-oauth.json` (`chmod 600`).
   - Authorize once (and re-run weekly if using Testing mode):
     ```bash
     pnpm exec tsx scripts/google-health-auth.ts
     pnpm exec tsx scripts/sync-health.ts --days 7
     ```
6. *(Optional)* Enable native iPhone/desktop **Web Push Reminders** ($0 on Spark):
   - In Firebase Console, open **Project Settings → Cloud Messaging → Web Push certificates → Generate key pair** and copy the public key.
   - Re-run setup with `--vapid-key <public-key>` and deploy (`pnpm app:deploy`).
   - Open Froggo Board (from your iPhone Home Screen on iOS), tap the **Bell** icon in the top bar, and tap **Enable Push on This Device**.
7. In Antigravity (or your preferred scheduler), configure recurring jobs:
   - **Daily 6:00 AM Gmail scan**: read bank/receipt emails and call `scripts/log-expense.ts --message-id <gmail-id> ...` (automatically deduplicates by message ID).
   - **Pre-Meal Coach (7:00 AM, 12:00 PM, 6:00 PM)**: read `scripts/daily-summary.ts` and save a tailored upcoming-meal suggestion (breakfast, lunch, or dinner) with `scripts/log-meal.ts --coach-note "..."`.
   - **Fitbit Air Health Sync (6:00 AM, 11:00 AM, 5:00 PM)**: run `scripts/sync-health.ts --days 3` before Meal Coach runs.
   - **Meal & Hydration Reminders (9:00 AM, 11:00 AM, 3:00 PM, 5:00 PM, 8:00 PM)**: run `scripts/send-reminder.ts --slot auto` to send smart FCM push reminders only when meals or water intake are behind pace.

### Running Automations in the Cloud (Antigravity Cloud Automations / Remote Agents)

To run all automations in the cloud without keeping your laptop awake, attach your repository to a cloud project in Antigravity Web, allowlist these outbound API domains under **Settings → Agent → Permissions → Network Permissions → Read URLs** (`firestore.googleapis.com`, `oauth2.googleapis.com`, `health.googleapis.com`, `fcm.googleapis.com`, `registry.npmjs.org`), and configure these environment variables (**Settings → Environment** or **Project Settings → Environment**):

| Variable | Value |
| --- | --- |
| `TZ` (or `FROGGO_TIMEZONE`) | Your IANA timezone (for example, `America/Lima` or `America/New_York`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Single-line base64 (or raw JSON) of your Firebase Admin service account key (`project_id` is read automatically) |
| `GOOGLE_HEALTH_OAUTH_CLIENT_JSON` | Single-line base64 (or raw JSON) of your Desktop OAuth client JSON (or set `GOOGLE_HEALTH_CLIENT_ID` + `GOOGLE_HEALTH_CLIENT_SECRET`) |
| `GOOGLE_HEALTH_REFRESH_TOKEN` | Refresh token from `~/.config/froggo-board/google-health-token.json` (or `GOOGLE_HEALTH_TOKEN_JSON`) |

Verify your cloud environment variables inside a remote session without printing any secrets:

```bash
pnpm app:doctor --cloud
```

> If your Google Health OAuth consent screen is in **Testing** mode, refresh tokens expire every 7 days. Re-run `pnpm exec tsx scripts/google-health-auth.ts` locally and update `GOOGLE_HEALTH_REFRESH_TOKEN` in your cloud environment settings (or publish the OAuth app in Google Cloud Console).
