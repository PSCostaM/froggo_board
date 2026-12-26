import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import {
  DEMO_PROJECT_ID,
  readFirebasercDefaultProject,
} from './project-config.ts';

const DEFAULT_KEY_PATH = join(
  homedir(),
  '.config',
  'froggo-board',
  'service-account.json'
);

function ensureAdminApp() {
  const usingEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    (usingEmulator ? DEMO_PROJECT_ID : readFirebasercDefaultProject());

  if (!projectId) {
    throw new Error(
      'Set FIREBASE_PROJECT_ID or run `pnpm app:setup --project <id> --email <email>` to configure .firebaserc.'
    );
  }

  if (getApps().length === 0) {
    if (usingEmulator) {
      initializeApp({ projectId });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      initializeApp({
        credential: applicationDefault(),
        projectId,
      });
    } else if (existsSync(DEFAULT_KEY_PATH)) {
      const serviceAccount = JSON.parse(
        readFileSync(DEFAULT_KEY_PATH, 'utf-8')
      );
      initializeApp({
        credential: cert(serviceAccount),
        projectId,
      });
    } else {
      throw new Error(
        `Set FIRESTORE_EMULATOR_HOST, GOOGLE_APPLICATION_CREDENTIALS, or place your key at ${DEFAULT_KEY_PATH}.`
      );
    }
  }
}

export function getAdminDb() {
  ensureAdminApp();
  return getFirestore();
}

export function getAdminMessaging() {
  ensureAdminApp();
  return getMessaging();
}

export function getLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseArgs(argv: string[]): Record<string, string | boolean> {
  const parsed: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      i += 1;
    }
  }
  return parsed;
}

export function sanitizeText(value: string, maxLen: number): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}
