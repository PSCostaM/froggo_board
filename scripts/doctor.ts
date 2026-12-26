import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { parseArgs } from './firebase-admin.ts';
import {
  DEMO_OWNER_EMAIL,
  extractRulesOwnerEmail,
  isValidEmail,
  parseEnvFile,
  readFirebasercDefaultProject,
  rootPath,
} from './project-config.ts';

type Status = 'PASS' | 'WARN' | 'FAIL';

interface CheckResult {
  name: string;
  status: Status;
  detail: string;
}

const REQUIRED_PROD_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_OWNER_EMAIL',
];

function printHelp() {
  console.log(`Usage: pnpm app:doctor [options]

Verify local runtimes, templates, security rules, and Firebase deployment config.

Options:
  --local        Check local emulator and E2E prerequisites only
  --prod         Fail if production deployment config is incomplete or mismatched
  --check-auth   Also verify live Firebase CLI authentication via projects:list
  --json         Print JSON output
  --help         Show this message`);
}

function commandVersion(cmd: string, cmdArgs: string[]): string | null {
  try {
    const out = execFileSync(cmd, cmdArgs, {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    return out.split(/\r?\n/)[0] || 'ok';
  } catch {
    return null;
  }
}

export function runDoctorChecks(options: {
  mode: 'all' | 'local' | 'prod';
  checkAuth?: boolean;
}): CheckResult[] {
  const { mode, checkAuth = false } = options;
  const checks: CheckResult[] = [];
  const strictProd = mode === 'prod';
  const checkLocal = mode === 'local' || mode === 'all';
  const checkProd = mode === 'prod' || mode === 'all';

  // 1. Node.js
  const majorNode = Number(process.versions.node.split('.')[0]);
  checks.push({
    name: 'Node.js runtime',
    status: majorNode >= 20 ? 'PASS' : 'FAIL',
    detail: `v${process.versions.node} (requires >= 20)`,
  });

  // 2. pnpm
  const pnpmVer = commandVersion('pnpm', ['--version']);
  checks.push({
    name: 'pnpm package manager',
    status: pnpmVer ? 'PASS' : 'FAIL',
    detail: pnpmVer ? `v${pnpmVer}` : 'pnpm not found in PATH',
  });

  // 3. Firebase CLI
  const fbVer = commandVersion('firebase', ['--version']);
  checks.push({
    name: 'Firebase CLI',
    status: fbVer ? 'PASS' : 'FAIL',
    detail: fbVer ? `v${fbVer}` : 'firebase not found in PATH',
  });

  // 4. Java (needed for Firebase Emulators)
  if (checkLocal) {
    const javaOk = Boolean(commandVersion('java', ['-version']));
    checks.push({
      name: 'Java runtime (emulators)',
      status: javaOk ? 'PASS' : mode === 'local' ? 'FAIL' : 'WARN',
      detail: javaOk
        ? 'available for Auth/Firestore emulators'
        : 'java not found (required for `pnpm emulators` and `pnpm test:e2e:emulators`)',
    });
  }

  // 5. Template file
  const hasTemplate = existsSync(rootPath('firestore.rules.template'));
  checks.push({
    name: 'firestore.rules.template',
    status: hasTemplate ? 'PASS' : 'FAIL',
    detail: hasTemplate
      ? 'tracked template present'
      : 'missing firestore.rules.template',
  });

  // 6. Local firestore.rules
  const rulesEmail = extractRulesOwnerEmail();
  if (!rulesEmail) {
    checks.push({
      name: 'firestore.rules',
      status: strictProd ? 'FAIL' : 'WARN',
      detail:
        'not generated yet (run `pnpm app:setup --demo` for local or `pnpm app:setup --project <id> --email <email>` for prod)',
    });
  } else if (
    rulesEmail === '{{OWNER_EMAIL}}' ||
    !isValidEmail(rulesEmail)
  ) {
    checks.push({
      name: 'firestore.rules',
      status: 'FAIL',
      detail: `invalid owner email "${rulesEmail}" in firestore.rules`,
    });
  } else if (strictProd && rulesEmail === DEMO_OWNER_EMAIL) {
    checks.push({
      name: 'firestore.rules',
      status: 'FAIL',
      detail: `still set to demo email (${DEMO_OWNER_EMAIL}); run \`pnpm app:setup --project <id> --email <your-email>\``,
    });
  } else {
    checks.push({
      name: 'firestore.rules',
      status: 'PASS',
      detail: `locked to ${rulesEmail}`,
    });
  }

  // 7. Local development env check
  if (checkLocal) {
    const devEnv = parseEnvFile(rootPath('.env.development.local'));
    const devEmail = devEnv.VITE_OWNER_EMAIL || DEMO_OWNER_EMAIL;
    if (rulesEmail && devEmail !== rulesEmail) {
      checks.push({
        name: 'Local emulator owner match',
        status: 'WARN',
        detail: `.env.development.local (${devEmail}) differs from firestore.rules (${rulesEmail}); run \`pnpm app:setup\` to sync`,
      });
    } else {
      checks.push({
        name: 'Local emulator owner match',
        status: 'PASS',
        detail: `emulator sign-in uses ${devEmail}`,
      });
    }
  }

  // 8. Production config (.firebaserc + .env.production.local)
  if (checkProd) {
    const project = readFirebasercDefaultProject();
    checks.push({
      name: '.firebaserc default project',
      status: project ? 'PASS' : strictProd ? 'FAIL' : 'WARN',
      detail: project
        ? project
        : 'not configured for production (run `pnpm app:setup --project <id> --email <email>`)',
    });

    const prodEnvPath = rootPath('.env.production.local');
    const prodEnv = parseEnvFile(prodEnvPath);
    if (!existsSync(prodEnvPath)) {
      checks.push({
        name: '.env.production.local',
        status: strictProd ? 'FAIL' : 'WARN',
        detail: 'file missing (run `pnpm app:setup --project <id> --email <email>`)',
      });
    } else {
      const missing = REQUIRED_PROD_ENV_KEYS.filter(
        (key) => !prodEnv[key] || prodEnv[key].includes('demo-')
      );
      if (missing.length > 0) {
        checks.push({
          name: '.env.production.local',
          status: strictProd ? 'FAIL' : 'WARN',
          detail: `missing or demo values for: ${missing.join(', ')}`,
        });
      } else if (prodEnv.VITE_USE_EMULATORS === 'true') {
        checks.push({
          name: '.env.production.local',
          status: strictProd ? 'FAIL' : 'WARN',
          detail: 'VITE_USE_EMULATORS must be "false" in production',
        });
      } else if (rulesEmail && prodEnv.VITE_OWNER_EMAIL !== rulesEmail) {
        checks.push({
          name: '.env.production.local',
          status: strictProd ? 'FAIL' : 'WARN',
          detail: `VITE_OWNER_EMAIL (${prodEnv.VITE_OWNER_EMAIL}) does not match firestore.rules (${rulesEmail})`,
        });
      } else if (project && prodEnv.VITE_FIREBASE_PROJECT_ID !== project) {
        checks.push({
          name: '.env.production.local',
          status: strictProd ? 'FAIL' : 'WARN',
          detail: `VITE_FIREBASE_PROJECT_ID (${prodEnv.VITE_FIREBASE_PROJECT_ID}) does not match .firebaserc (${project})`,
        });
      } else {
        checks.push({
          name: '.env.production.local',
          status: 'PASS',
          detail: `configured for ${prodEnv.VITE_FIREBASE_PROJECT_ID} (${prodEnv.VITE_OWNER_EMAIL})`,
        });
      }

      checks.push({
        name: 'App Check (reCAPTCHA Enterprise)',
        status: prodEnv.VITE_RECAPTCHA_SITE_KEY ? 'PASS' : 'WARN',
        detail: prodEnv.VITE_RECAPTCHA_SITE_KEY
          ? 'VITE_RECAPTCHA_SITE_KEY configured'
          : 'optional — set VITE_RECAPTCHA_SITE_KEY to enforce Firebase App Check',
      });

      checks.push({
        name: 'Web Push (FCM VAPID key)',
        status: prodEnv.VITE_FIREBASE_VAPID_KEY ? 'PASS' : 'WARN',
        detail: prodEnv.VITE_FIREBASE_VAPID_KEY
          ? 'VITE_FIREBASE_VAPID_KEY configured'
          : 'optional — pass --vapid-key to pnpm app:setup for PWA push reminders',
      });
    }
  }

  // 9. Optional live Firebase auth check
  if (checkAuth) {
    const authOk = Boolean(
      commandVersion('firebase', ['projects:list', '--json', '--non-interactive'])
    );
    checks.push({
      name: 'Firebase CLI authentication',
      status: authOk ? 'PASS' : 'FAIL',
      detail: authOk
        ? 'authenticated'
        : 'not signed in (run `firebase login` or set FIREBASE_TOKEN)',
    });
  }

  return checks;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const mode: 'all' | 'local' | 'prod' = args.prod
    ? 'prod'
    : args.local
      ? 'local'
      : 'all';
  const checks = runDoctorChecks({
    mode,
    checkAuth: Boolean(args['check-auth']),
  });

  const failed = checks.filter((c) => c.status === 'FAIL');

  if (args.json) {
    console.log(
      JSON.stringify({ ok: failed.length === 0, mode, checks }, null, 2)
    );
  } else {
    console.log(`Froggo Board Doctor (${mode} mode)\n`);
    for (const check of checks) {
      const badge = `[${check.status}]`.padEnd(6, ' ');
      console.log(`${badge} ${check.name}: ${check.detail}`);
    }
    console.log('');
    console.log(
      failed.length === 0
        ? 'All required checks passed.'
        : `${failed.length} required check(s) failed.`
    );
  }

  if (failed.length > 0) {
    process.exit(1);
  }
}

const isDirectRun =
  process.argv[1] && process.argv[1].endsWith('doctor.ts');
if (isDirectRun) {
  main();
}
