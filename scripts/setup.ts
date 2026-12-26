import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { parseArgs } from './firebase-admin.ts';
import {
  DEMO_OWNER_EMAIL,
  DEMO_PROJECT_ID,
  isValidEmail,
  isValidProjectId,
  parseEnvFile,
  renderFirestoreRules,
  rootPath,
  writeFirebaserc,
} from './project-config.ts';

interface FirebaseSdkConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

function printHelp() {
  console.log(`Usage: pnpm app:setup [options]

Bootstrap local emulator or production Firebase config from tracked templates.

Modes:
  --ensure-local                 Create firestore.rules for emulators only if missing (safe pre-step)
  --demo                         Generate local emulator-only files (.env.development.local + firestore.rules)
  --project <id> --email <addr>  Configure production & local files for a real Firebase project

Options (production mode):
  --project <id>                 Firebase project ID (lowercase letters, digits, hyphens)
  --email <email>                Single-owner Google account email for Auth & Firestore rules
  --web-app-id <id>              Optional Firebase Web App ID (when the project has multiple web apps)
  --recaptcha-site-key <key>     Optional reCAPTCHA Enterprise site key for Firebase App Check
  --vapid-key <key>              Optional Firebase Cloud Messaging Web Push VAPID public key
  --skip-sdkconfig               Skip fetching Web App config via Firebase CLI
  --api-key <key>                Manual Firebase Web API key (used with --skip-sdkconfig)
  --auth-domain <domain>         Manual Firebase authDomain (default: <project>.firebaseapp.com)
  --storage-bucket <bucket>      Manual Firebase storageBucket (default: <project>.firebasestorage.app)
  --messaging-sender-id <id>     Manual Firebase messagingSenderId
  --app-id <id>                  Manual Firebase appId (1:...:web:...)
  --json                         Print JSON output
  --help                         Show this message`);
}

function writeDevelopmentEnv(ownerEmail: string): void {
  const content = [
    `VITE_FIREBASE_API_KEY=demo-api-key`,
    `VITE_FIREBASE_AUTH_DOMAIN=${DEMO_PROJECT_ID}.firebaseapp.com`,
    `VITE_FIREBASE_PROJECT_ID=${DEMO_PROJECT_ID}`,
    `VITE_FIREBASE_STORAGE_BUCKET=${DEMO_PROJECT_ID}.firebasestorage.app`,
    `VITE_FIREBASE_MESSAGING_SENDER_ID=000000000000`,
    `VITE_FIREBASE_APP_ID=1:000000000000:web:0000000000000000000000`,
    `VITE_USE_EMULATORS=true`,
    `VITE_OWNER_EMAIL=${ownerEmail}`,
    '',
  ].join('\n');
  writeFileSync(rootPath('.env.development.local'), content, 'utf-8');
}

function writeProductionEnv(
  sdk: FirebaseSdkConfig,
  ownerEmail: string,
  recaptchaSiteKey?: string,
  vapidKey?: string
): void {
  const lines = [
    `VITE_FIREBASE_API_KEY=${sdk.apiKey}`,
    `VITE_FIREBASE_AUTH_DOMAIN=${sdk.authDomain}`,
    `VITE_FIREBASE_PROJECT_ID=${sdk.projectId}`,
    `VITE_FIREBASE_STORAGE_BUCKET=${sdk.storageBucket}`,
    `VITE_FIREBASE_MESSAGING_SENDER_ID=${sdk.messagingSenderId}`,
    `VITE_FIREBASE_APP_ID=${sdk.appId}`,
    `VITE_USE_EMULATORS=false`,
    `VITE_OWNER_EMAIL=${ownerEmail}`,
  ];
  if (recaptchaSiteKey) {
    lines.push(`VITE_RECAPTCHA_SITE_KEY=${recaptchaSiteKey}`);
  }
  if (vapidKey) {
    lines.push(`VITE_FIREBASE_VAPID_KEY=${vapidKey}`);
  }
  lines.push('');
  writeFileSync(rootPath('.env.production.local'), lines.join('\n'), 'utf-8');
}

function fetchSdkConfigFromCli(
  projectId: string,
  webAppId?: string
): FirebaseSdkConfig {
  const cliArgs = ['apps:sdkconfig', 'web'];
  if (webAppId) {
    cliArgs.push(webAppId);
  }
  cliArgs.push('--project', projectId, '--json', '--non-interactive');

  let stdout = '';
  try {
    stdout = execFileSync('firebase', cliArgs, {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const stderr =
      err instanceof Error && 'stderr' in err
        ? String((err as { stderr?: unknown }).stderr || '')
        : '';
    throw new Error(
      [
        `Could not fetch Firebase Web App config for "${projectId}".`,
        'Ensure you are signed in (`firebase login` or `FIREBASE_TOKEN`) and have a Web App registered:',
        `  firebase apps:create web "Froggo Board" --project ${projectId} --non-interactive`,
        'Or pass --skip-sdkconfig with manual --api-key / --messaging-sender-id / --app-id flags.',
        stderr ? `CLI output: ${stderr.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  const parsed = JSON.parse(stdout) as {
    result?: { sdkConfig?: Partial<FirebaseSdkConfig> };
  };
  const cfg = parsed.result?.sdkConfig;
  if (
    !cfg?.apiKey ||
    !cfg.authDomain ||
    !cfg.projectId ||
    !cfg.storageBucket ||
    !cfg.messagingSenderId ||
    !cfg.appId
  ) {
    throw new Error(
      `Firebase CLI returned an incomplete Web SDK config for "${projectId}".`
    );
  }

  return {
    apiKey: cfg.apiKey,
    authDomain: cfg.authDomain,
    projectId: cfg.projectId,
    storageBucket: cfg.storageBucket,
    messagingSenderId: cfg.messagingSenderId,
    appId: cfg.appId,
  };
}

function ensureLocalRulesOnly(): { created: boolean; ownerEmail?: string } {
  const rulesPath = rootPath('firestore.rules');
  if (existsSync(rulesPath)) {
    return { created: false };
  }
  const devEnv = parseEnvFile(rootPath('.env.development.local'));
  const email =
    devEnv.VITE_OWNER_EMAIL && isValidEmail(devEnv.VITE_OWNER_EMAIL)
      ? devEnv.VITE_OWNER_EMAIL
      : DEMO_OWNER_EMAIL;
  renderFirestoreRules(email);
  return { created: true, ownerEmail: email };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const asJson = Boolean(args.json);

  if (args.help) {
    printHelp();
    return;
  }

  if (args['ensure-local']) {
    const res = ensureLocalRulesOnly();
    if (asJson) {
      console.log(JSON.stringify(res));
    } else if (res.created) {
      console.log(
        `Generated local firestore.rules from template for ${res.ownerEmail}.`
      );
    }
    return;
  }

  if (args.demo) {
    const email =
      typeof args.email === 'string' && args.email.trim()
        ? args.email.trim()
        : DEMO_OWNER_EMAIL;
    if (!isValidEmail(email)) {
      throw new Error(`Invalid --email "${email}".`);
    }
    renderFirestoreRules(email);
    writeDevelopmentEnv(email);
    const summary = {
      mode: 'demo',
      ownerEmail: email,
      filesWritten: ['firestore.rules', '.env.development.local'],
    };
    if (asJson) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(`Configured local emulator mode for ${email}.`);
      console.log('Files written: firestore.rules, .env.development.local');
      console.log('Next: run `pnpm test:e2e:emulators` or `pnpm emulators`.');
    }
    return;
  }

  const projectId =
    typeof args.project === 'string' ? args.project.trim() : '';
  const email = typeof args.email === 'string' ? args.email.trim() : '';

  if (!projectId || !email) {
    printHelp();
    throw new Error(
      'Both --project <id> and --email <email> are required (or use --demo).'
    );
  }
  if (!isValidProjectId(projectId)) {
    throw new Error(
      `Invalid --project "${projectId}". Use 5-30 lowercase letters, digits, or hyphens.`
    );
  }
  if (!isValidEmail(email)) {
    throw new Error(`Invalid --email "${email}".`);
  }

  renderFirestoreRules(email);
  writeFirebaserc(projectId);
  writeDevelopmentEnv(email);

  const filesWritten = [
    'firestore.rules',
    '.firebaserc',
    '.env.development.local',
  ];

  const existingProdEnv = parseEnvFile(rootPath('.env.production.local'));
  const recaptchaSiteKey =
    typeof args['recaptcha-site-key'] === 'string'
      ? args['recaptcha-site-key'].trim()
      : existingProdEnv.VITE_RECAPTCHA_SITE_KEY || undefined;
  const vapidKey =
    typeof args['vapid-key'] === 'string'
      ? args['vapid-key'].trim()
      : existingProdEnv.VITE_FIREBASE_VAPID_KEY || undefined;

  if (args['skip-sdkconfig']) {
    const hasManualSdk =
      typeof args['api-key'] === 'string' &&
      typeof args['messaging-sender-id'] === 'string' &&
      typeof args['app-id'] === 'string';
    if (hasManualSdk) {
      writeProductionEnv(
        {
          apiKey: (args['api-key'] as string).trim(),
          authDomain:
            typeof args['auth-domain'] === 'string'
              ? args['auth-domain'].trim()
              : `${projectId}.firebaseapp.com`,
          projectId,
          storageBucket:
            typeof args['storage-bucket'] === 'string'
              ? args['storage-bucket'].trim()
              : `${projectId}.firebasestorage.app`,
          messagingSenderId: (args['messaging-sender-id'] as string).trim(),
          appId: (args['app-id'] as string).trim(),
        },
        email,
        recaptchaSiteKey,
        vapidKey
      );
      filesWritten.push('.env.production.local');
    }
  } else {
    const webAppId =
      typeof args['web-app-id'] === 'string'
        ? args['web-app-id'].trim()
        : undefined;
    const sdk = fetchSdkConfigFromCli(projectId, webAppId);
    writeProductionEnv(sdk, email, recaptchaSiteKey, vapidKey);
    filesWritten.push('.env.production.local');
  }

  const summary = {
    mode: 'production',
    projectId,
    ownerEmail: email,
    appCheckConfigured: Boolean(recaptchaSiteKey),
    webPushConfigured: Boolean(vapidKey),
    filesWritten,
  };

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`Configured Froggo Board for project "${projectId}" (${email}).`);
    console.log(`Files written: ${filesWritten.join(', ')}`);
    console.log('Next: run `pnpm app:doctor --prod` and `pnpm app:deploy`.');
  }
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
