import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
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

export interface ParsedServiceAccount extends ServiceAccount {
  project_id?: string;
  client_email: string;
  private_key: string;
}

export function decodeJsonEnv(
  rawValue: string,
  envName: string
): Record<string, unknown> {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    throw new Error(`${envName} is empty.`);
  }

  let jsonText = trimmed;
  if (!trimmed.startsWith('{')) {
    try {
      jsonText = Buffer.from(trimmed, 'base64').toString('utf-8').trim();
    } catch {
      throw new Error(
        `${envName} must be valid JSON or base64-encoded JSON.`
      );
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(`${envName} must be valid JSON or base64-encoded JSON.`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${envName} must decode to a JSON object.`);
  }

  return parsed as Record<string, unknown>;
}

export function parseServiceAccountEnv(
  rawValue: string = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || ''
): ParsedServiceAccount {
  const parsed = decodeJsonEnv(rawValue, 'FIREBASE_SERVICE_ACCOUNT_JSON');
  const clientEmail =
    typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const rawPrivateKey =
    typeof parsed.private_key === 'string' ? parsed.private_key : '';
  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
  const projectId =
    typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined;

  if (!clientEmail || !privateKey.includes('PRIVATE KEY')) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON is missing valid client_email or private_key.'
    );
  }

  return {
    ...parsed,
    ...(projectId ? { project_id: projectId } : {}),
    client_email: clientEmail,
    private_key: privateKey,
  } as ParsedServiceAccount;
}

function readProjectIdFromJsonFile(filePath: string): string | undefined {
  if (!existsSync(filePath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as {
      project_id?: unknown;
    };
    return typeof parsed.project_id === 'string' && parsed.project_id.trim()
      ? parsed.project_id.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

function ensureAdminApp() {
  if (getApps().length > 0) return;

  const usingEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (usingEmulator) {
    const projectId = process.env.FIREBASE_PROJECT_ID || DEMO_PROJECT_ID;
    initializeApp({ projectId });
    return;
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    const serviceAccount = parseServiceAccountEnv(
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    );
    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      readFirebasercDefaultProject() ||
      serviceAccount.project_id;
    if (!projectId) {
      throw new Error(
        'Set FIREBASE_PROJECT_ID or include project_id in FIREBASE_SERVICE_ACCOUNT_JSON.'
      );
    }
    initializeApp({
      credential: cert(serviceAccount),
      projectId,
    });
    return;
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
    const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS.trim();
    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      readFirebasercDefaultProject() ||
      readProjectIdFromJsonFile(credPath);
    if (!projectId) {
      throw new Error(
        'Set FIREBASE_PROJECT_ID or configure .firebaserc when using GOOGLE_APPLICATION_CREDENTIALS.'
      );
    }
    initializeApp({
      credential: applicationDefault(),
      projectId,
    });
    return;
  }

  if (existsSync(DEFAULT_KEY_PATH)) {
    const serviceAccount = JSON.parse(
      readFileSync(DEFAULT_KEY_PATH, 'utf-8')
    ) as ParsedServiceAccount;
    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      readFirebasercDefaultProject() ||
      serviceAccount.project_id;
    if (!projectId) {
      throw new Error(
        'Set FIREBASE_PROJECT_ID or run `pnpm app:setup --project <id> --email <email>` to configure .firebaserc.'
      );
    }
    initializeApp({
      credential: cert(serviceAccount),
      projectId,
    });
    return;
  }

  throw new Error(
    `Set FIREBASE_SERVICE_ACCOUNT_JSON, GOOGLE_APPLICATION_CREDENTIALS, FIRESTORE_EMULATOR_HOST, or place your key at ${DEFAULT_KEY_PATH}.`
  );
}

export function getAdminDb() {
  ensureAdminApp();
  return getFirestore();
}

export function getAdminMessaging() {
  ensureAdminApp();
  return getMessaging();
}

export function getConfiguredTimeZone(): string | undefined {
  const tz = (process.env.FROGGO_TIMEZONE || process.env.TZ || '').trim();
  return tz || undefined;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function getLocalDateParts(
  now: Date = new Date(),
  timeZone: string | undefined = getConfiguredTimeZone()
): { year: number; month: number; day: number; hour: number; minute: number } {
  if (timeZone) {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const parts = Object.fromEntries(
      formatter.formatToParts(now).map((p) => [p.type, p.value])
    );
    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: Number(parts.hour) % 24,
      minute: Number(parts.minute),
    };
  }

  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
  };
}

export function getLocalDateKey(
  now: Date = new Date(),
  timeZone?: string
): string {
  const { year, month, day } = getLocalDateParts(now, timeZone);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getLocalTimeHHMM(
  now: Date = new Date(),
  timeZone?: string
): string {
  const { hour, minute } = getLocalDateParts(now, timeZone);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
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
