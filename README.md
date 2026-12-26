# Froggo Board

A single-user Progressive Web App (PWA) for iPhone and desktop that tracks **daily calories and macros** alongside **monthly multi-currency expenses (`PEN` and `USD`)** — running at **$0/month** on Firebase Spark.

## Features

- **Daily Calories & Macros**: Log single or multi-plate meals, track protein/carbs/fat, reuse Favorite Foods, and track daily hydration.
- **In-App AI Meal Analysis**: Snap or upload a meal photo (including iPhone `.heic`) or type a meal description to auto-fill itemized plates via **Firebase AI Logic (Gemini)**, with per-plate portion scaling (`0.5x`–`3x`).
- **Monthly Multi-Currency Expenses**: Track `PEN` and `USD` spending separately with per-currency budgets, category breakdown, and currency filters.
- **7-Day Trends & Health Sync**: View 7-day nutrition, spending pace, and optional Fitbit / Google Health API v4 metrics (steps, calories burned, active zone minutes, sleep, resting heart rate, HRV, and workouts).
- **Native Web Push Reminders**: Opt-in FCM push reminders for meals and hydration on iPhone Home Screen PWA and desktop browsers.
- **Real-Time Sync & Single-Owner Security**: Cloud Firestore sync with strict single-owner Google Sign-In enforced in both UI and Firestore Security Rules.
- **Automation CLI Bridge**: Local TypeScript scripts (`scripts/log-meal.ts`, `scripts/log-expense.ts`, `scripts/daily-summary.ts`, `scripts/send-reminder.ts`, `scripts/sync-health.ts`) for optional scheduled meal coaching, push reminders, health sync, and Gmail receipt ingestion with message-ID deduplication.
- **iPhone Home Screen PWA**: Standalone iOS support with safe-area padding, app icons, and offline-ready manifest.

---

## Quick Start (Local Emulators — No Firebase Account Needed)

Requirements: **Node.js 20+**, **pnpm 10+**, **Firebase CLI**, and **Java 21+** (for local emulators).

```bash
pnpm install
pnpm app:setup --demo
pnpm test:e2e:emulators
```

To run the app interactively against local Auth and Firestore emulators:

```bash
# Terminal 1: Start Auth (:9099), Firestore (:8080), and Emulator UI (:4000)
pnpm emulators

# Terminal 2: Start Vite dev server (http://127.0.0.1:5173)
pnpm dev
```

Click **Sign in as Local Owner** to test all workflows offline.

---

## Deploy with Any AI Coding Agent

Froggo Board includes deterministic bootstrap scripts (`pnpm app:setup`, `pnpm app:doctor`, `pnpm app:deploy`) and a harness-agnostic deployment runbook at [docs/AGENT_DEPLOY.md](docs/AGENT_DEPLOY.md).

Open this repository in **Antigravity**, **Claude Code**, **Codex**, or any terminal-capable coding agent and paste:

```text
Read docs/AGENT_DEPLOY.md and deploy Froggo Board to my Firebase account.
Ask me for my Firebase project ID and Google email before making changes,
and pause whenever a Firebase Console click is required.
```

---

## Manual Deployment

Follow the complete step-by-step guide in [docs/SETUP.md](docs/SETUP.md), or run the short flow once your Firebase project, Google Sign-In, Firestore database, and AI Logic are enabled:

```bash
firebase login
pnpm install
pnpm app:setup --project <your-firebase-project-id> --email <your-google-email>
pnpm app:doctor --prod --check-auth
pnpm app:deploy
```

On iPhone, open **`https://<your-firebase-project-id>.firebaseapp.com`** in Safari and tap **Share → Add to Home Screen** (using the `.firebaseapp.com` domain keeps iOS standalone Google Sign-In first-party).

---

## Repository Structure

```text
├── src/                      # React 19 + TypeScript + Tailwind CSS 4 PWA
│   ├── components/           # CaloriesView, ExpensesView, TrendsView, GoalsModal, RemindersModal
│   ├── lib/                  # Firebase Auth/Firestore, repository, AI vision, coach, notifications, trends, date utils
│   └── types/                # Shared domain models and defaults
├── public/                   # PWA manifest, service worker, privacy page, iOS/Android icons
├── scripts/                  # Bootstrap, doctor, deploy, reminders, health sync, and Admin automation CLIs
├── e2e/                      # Playwright mobile-viewport E2E suite (runs against emulators)
├── docs/
│   ├── SETUP.md              # Step-by-step human setup and iPhone install guide
│   └── AGENT_DEPLOY.md       # Structured deployment protocol for AI coding harnesses
├── firestore.rules.template  # Single-owner Firestore security rules template ({{OWNER_EMAIL}})
├── firestore.indexes.json    # Firestore index configuration
├── .firebaserc.example       # Template for local .firebaserc
├── .env.example              # Template for local Vite environment files
└── AGENTS.md                 # Canonical engineering rules for AI coding agents
```

---

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Start Vite dev server on `http://127.0.0.1:5173` |
| `pnpm build` | Type-check (`tsc -b`) and build the production PWA bundle |
| `pnpm app:setup --demo` | Generate local emulator config (`firestore.rules`, `.env.development.local`) |
| `pnpm app:setup --project <id> --email <addr>` | Generate production `.firebaserc`, `firestore.rules`, and `.env.*.local` |
| `pnpm app:doctor` | Check runtimes, templates, rules, and env consistency (`--local`, `--prod`, `--check-auth`) |
| `pnpm app:deploy` | Run `app:doctor --prod`, build `dist/`, and deploy Firestore rules, indexes, and Hosting |
| `pnpm emulators` | Start local Firebase Auth (`:9099`) and Firestore (`:8080`) emulators |
| `pnpm test:e2e:emulators` | Run the full Playwright E2E suite inside Firebase Local Emulators |
| `pnpm test:e2e:report` | Open the Playwright HTML report and traces |

---

## Security & Privacy

- Personal config files (`.env*.local`, `.firebaserc`, `firestore.rules`, and `*service-account*.json`) are gitignored by default.
- Never commit Firebase Admin service account keys. Store them outside the repo (default lookup path: `~/.config/froggo-board/service-account.json`) or point `GOOGLE_APPLICATION_CREDENTIALS` to them.
- `firestore.rules` denies all access unless the signed-in user has a verified email matching your single configured `OWNER_EMAIL`.

## License

[MIT](LICENSE)
