import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO_PROJECT_ID = 'demo-froggo-board';
export const DEMO_OWNER_EMAIL = 'owner@froggo.local';

const PLACEHOLDER_PROJECTS = new Set([
  '',
  'your-firebase-project-id',
  DEMO_PROJECT_ID,
]);

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PROJECT_ID_RE = /^[a-z0-9][a-z0-9-]{4,29}$/;

export function rootPath(...segments: string[]): string {
  return join(ROOT_DIR, ...segments);
}

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export function isValidProjectId(value: string): boolean {
  return PROJECT_ID_RE.test(value.trim());
}

export function parseEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const result: Record<string, string> = {};
  const lines = readFileSync(filePath, 'utf-8').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }

  return result;
}

export function readFirebasercDefaultProject(): string | undefined {
  const rcPath = rootPath('.firebaserc');
  if (!existsSync(rcPath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(rcPath, 'utf-8')) as {
      projects?: { default?: unknown };
    };
    const project =
      typeof parsed.projects?.default === 'string'
        ? parsed.projects.default.trim()
        : '';
    if (!project || PLACEHOLDER_PROJECTS.has(project)) {
      return undefined;
    }
    return project;
  } catch {
    return undefined;
  }
}

export function extractRulesOwnerEmail(): string | undefined {
  const rulesPath = rootPath('firestore.rules');
  if (!existsSync(rulesPath)) return undefined;
  const content = readFileSync(rulesPath, 'utf-8');
  const match = content.match(/request\.auth\.token\.email\s*==\s*'([^']+)'/);
  return match?.[1]?.trim();
}

export function renderFirestoreRules(ownerEmail: string): void {
  const email = ownerEmail.trim();
  if (!isValidEmail(email)) {
    throw new Error(`Invalid owner email "${ownerEmail}".`);
  }
  const templatePath = rootPath('firestore.rules.template');
  if (!existsSync(templatePath)) {
    throw new Error('Missing firestore.rules.template in repository root.');
  }
  const template = readFileSync(templatePath, 'utf-8');
  if (!template.includes('{{OWNER_EMAIL}}')) {
    throw new Error('firestore.rules.template is missing {{OWNER_EMAIL}} placeholder.');
  }
  const rendered = template.replace('{{OWNER_EMAIL}}', email);
  writeFileSync(rootPath('firestore.rules'), rendered, 'utf-8');
}

export function writeFirebaserc(projectId: string): void {
  const payload = {
    projects: {
      default: projectId,
      demo: DEMO_PROJECT_ID,
    },
  };
  writeFileSync(
    rootPath('.firebaserc'),
    `${JSON.stringify(payload, null, 2)}\n`,
    'utf-8'
  );
}
