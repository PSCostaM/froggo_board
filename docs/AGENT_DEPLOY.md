# Froggo Board — AI Agent Deployment Runbook

This runbook defines a deterministic, harness-agnostic workflow for deploying Froggo Board using **Antigravity**, **Claude Code**, **Codex**, or any coding agent with shell access.

---

## Guardrails (Read First)

1. **Never commit secrets or personal config.** `.env*.local`, `.firebaserc`, `firestore.rules`, and `*service-account*.json` are gitignored. Never print `FIREBASE_TOKEN` or service account key contents.
2. **Never invent Firebase config values.** Fetch Web App SDK config via the Firebase CLI (`pnpm app:setup`) or ask the user.
3. **Stay on the Firebase Spark free tier.** Do not add Cloud Functions, Cloud Run, or Blaze-only services.
4. **Use non-interactive CLI flags.** Always pass `--non-interactive` to Firebase CLI commands.
5. **Do not bypass human-only console steps.** Pause and ask the user to complete Firebase Console toggles that lack a reliable CLI equivalent.

---

## Inputs to Collect Before Starting

Ask the user for these values upfront (skip any already provided):

| Input | Required | Notes |
| --- | --- | --- |
| `FIREBASE_PROJECT_ID` | Yes | Existing Firebase project ID, or a new globally unique lowercase ID (`5–30` chars, letters/digits/hyphens). |
| `OWNER_EMAIL` | Yes | The user's Google account email for single-owner Auth and Firestore rules. |
| `RECAPTCHA_SITE_KEY` | Optional | Public reCAPTCHA Enterprise site key if enabling Firebase App Check. |

---

## Phase 1 — Preflight & Authentication

1. Install dependencies and run local preflight:
   ```bash
   pnpm install
   pnpm app:doctor --local --json
   ```
   Stop and report any missing required runtime (`node >= 20`, `pnpm`, `firebase`).

2. Verify Firebase CLI authentication non-interactively:
   ```bash
   firebase projects:list --json --non-interactive
   ```
   - If authentication succeeds, proceed to Phase 2.
   - If authentication fails:
     - On a local machine with a browser, ask the user to run `firebase login` in their terminal (or confirm before running interactive login).
     - On a headless/remote container, ask the user to set `FIREBASE_TOKEN` in their environment and resume.

---

## Phase 2 — Project & Web App Provisioning

1. Check if `FIREBASE_PROJECT_ID` exists in the `projects:list` output.
   - If it does **not** exist and the user wants to create it:
     ```bash
     firebase projects:create <FIREBASE_PROJECT_ID> --display-name "Froggo Board" --non-interactive
     ```
2. Check for an existing Web App in the project:
   ```bash
   firebase apps:list web --project <FIREBASE_PROJECT_ID> --json --non-interactive
   ```
   - If `result` is empty, create one:
     ```bash
     firebase apps:create web "Froggo Board" --project <FIREBASE_PROJECT_ID> --non-interactive
     ```
   - If multiple Web Apps exist, ask the user which `appId` to use and pass `--web-app-id <appId>` in Phase 4.

---

## Phase 3 — Human Console Checkpoint

Pause and ask the user to complete these items in the Firebase Console (`https://console.firebase.google.com/project/<FIREBASE_PROJECT_ID>/overview`) and reply when ready:

1. **Authentication → Sign-in method**: Enable **Google** provider and save.
2. **Firestore Database**: Create the default Firestore database (Standard edition, Production mode) if it does not exist yet.
3. **Build → AI Logic**: Enable **Gemini Developer API** (Spark free tier) so meal photo and text analysis work in production.
4. *(Optional)* **Build → App Check**: Register **reCAPTCHA Enterprise** for the Web App and share the public site key.

Do **not** proceed to Phase 6 until the user confirms steps 1–3 are enabled (otherwise `firestore:rules` deploy or runtime auth/AI calls will fail).

---

## Phase 4 — Bootstrap Local Config

Run the deterministic bootstrap script:

```bash
pnpm app:setup --project <FIREBASE_PROJECT_ID> --email <OWNER_EMAIL> --json
```

If the user provided a reCAPTCHA Enterprise site key, append:

```bash
--recaptcha-site-key <RECAPTCHA_SITE_KEY>
```

Validate the generated configuration:

```bash
pnpm app:doctor --prod --check-auth --json
```

All required checks must return `PASS` before continuing.

---

## Phase 5 — Build & Emulator E2E Verification

1. Run the type-check and production bundle build:
   ```bash
   pnpm build
   ```
2. If Java is available (`pnpm app:doctor --local` reported `PASS` for Java), run the full emulator E2E suite:
   ```bash
   pnpm test:e2e:emulators
   ```
   If Java is unavailable in the current environment, note that E2E verification was skipped and proceed only with user acknowledgment.

---

## Phase 6 — Deploy to Firebase

Run the deployment script:

```bash
pnpm app:deploy
```

This runs `app:doctor --prod`, rebuilds `dist/`, and executes:

```bash
firebase deploy --only firestore:rules,firestore:indexes,hosting --project <FIREBASE_PROJECT_ID> --non-interactive
```

If Firestore database creation was missed in Phase 3, `firestore:rules` deploy will report that the default database does not exist. Report that clearly and re-run `pnpm app:deploy` after the user creates it.

---

## Phase 7 — Post-Deploy Handoff

Report back to the user with:
- Primary app URL (recommended for iPhone Safari Add to Home Screen): `https://<FIREBASE_PROJECT_ID>.firebaseapp.com`
- Mirror Hosting URL: `https://<FIREBASE_PROJECT_ID>.web.app`
- Confirmation of which checks ran (`pnpm app:doctor --prod`, `pnpm build`, `pnpm test:e2e:emulators`, `pnpm app:deploy`)
- Optional next step: setting up local CLI automations (`docs/SETUP.md` section 7) using a service account JSON stored outside the repo.
