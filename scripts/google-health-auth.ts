import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { decodeJsonEnv, parseArgs } from './firebase-admin.ts';

export const GOOGLE_HEALTH_CONFIG_DIR = join(
  homedir(),
  '.config',
  'froggo-board'
);
export const DEFAULT_OAUTH_CLIENT_PATH = join(
  GOOGLE_HEALTH_CONFIG_DIR,
  'google-health-oauth.json'
);
export const DEFAULT_OAUTH_TOKEN_PATH = join(
  GOOGLE_HEALTH_CONFIG_DIR,
  'google-health-token.json'
);

export const GOOGLE_HEALTH_SCOPES = [
  'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
  'https://www.googleapis.com/auth/googlehealth.sleep.readonly',
  'https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly',
] as const;

export interface GoogleOAuthClientConfig {
  clientId: string;
  clientSecret: string;
}

export interface GoogleOAuthTokenStore {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope?: string;
  token_type?: string;
}

function extractOAuthClientConfig(
  raw: {
    installed?: { client_id?: string; client_secret?: string };
    web?: { client_id?: string; client_secret?: string };
    client_id?: string;
    client_secret?: string;
  },
  sourceLabel: string
): GoogleOAuthClientConfig {
  const source = raw.installed || raw.web || raw;
  const clientId = source.client_id?.trim() || '';
  const clientSecret = source.client_secret?.trim() || '';

  if (!clientId || !clientSecret) {
    throw new Error(
      `Invalid Google Health OAuth client config (${sourceLabel}): expected client_id and client_secret.`
    );
  }

  return { clientId, clientSecret };
}

export function loadGoogleHealthClientConfigFromEnv(): GoogleOAuthClientConfig | null {
  const envClientId = process.env.GOOGLE_HEALTH_CLIENT_ID?.trim();
  const envClientSecret = process.env.GOOGLE_HEALTH_CLIENT_SECRET?.trim();
  if (envClientId && envClientSecret) {
    return { clientId: envClientId, clientSecret: envClientSecret };
  }

  if (process.env.GOOGLE_HEALTH_OAUTH_CLIENT_JSON?.trim()) {
    const parsed = decodeJsonEnv(
      process.env.GOOGLE_HEALTH_OAUTH_CLIENT_JSON,
      'GOOGLE_HEALTH_OAUTH_CLIENT_JSON'
    ) as {
      installed?: { client_id?: string; client_secret?: string };
      web?: { client_id?: string; client_secret?: string };
      client_id?: string;
      client_secret?: string;
    };
    return extractOAuthClientConfig(
      parsed,
      'GOOGLE_HEALTH_OAUTH_CLIENT_JSON'
    );
  }

  return null;
}

export function loadGoogleHealthClientConfig(
  customPath?: string
): GoogleOAuthClientConfig {
  if (!customPath) {
    const fromEnv = loadGoogleHealthClientConfigFromEnv();
    if (fromEnv) return fromEnv;
  }

  const filePath =
    customPath ||
    process.env.GOOGLE_HEALTH_OAUTH_CLIENT ||
    DEFAULT_OAUTH_CLIENT_PATH;

  if (!existsSync(filePath)) {
    throw new Error(
      `Missing Google Health OAuth client config. Set GOOGLE_HEALTH_OAUTH_CLIENT_JSON (or GOOGLE_HEALTH_CLIENT_ID + GOOGLE_HEALTH_CLIENT_SECRET), or save your Desktop OAuth JSON at ${filePath} (chmod 600).`
    );
  }

  const raw = JSON.parse(readFileSync(filePath, 'utf-8')) as {
    installed?: { client_id?: string; client_secret?: string };
    web?: { client_id?: string; client_secret?: string };
    client_id?: string;
    client_secret?: string;
  };

  return extractOAuthClientConfig(raw, filePath);
}

export function loadGoogleHealthTokenFromEnv(): GoogleOAuthTokenStore | null {
  const refreshToken = process.env.GOOGLE_HEALTH_REFRESH_TOKEN?.trim();
  if (refreshToken) {
    return {
      access_token: '',
      refresh_token: refreshToken,
      expires_at: 0,
    };
  }

  if (process.env.GOOGLE_HEALTH_TOKEN_JSON?.trim()) {
    const parsed = decodeJsonEnv(
      process.env.GOOGLE_HEALTH_TOKEN_JSON,
      'GOOGLE_HEALTH_TOKEN_JSON'
    ) as Partial<GoogleOAuthTokenStore>;
    const token: GoogleOAuthTokenStore = {
      access_token:
        typeof parsed.access_token === 'string' ? parsed.access_token : '',
      refresh_token:
        typeof parsed.refresh_token === 'string'
          ? parsed.refresh_token.trim()
          : undefined,
      expires_at:
        typeof parsed.expires_at === 'number' ? parsed.expires_at : 0,
      scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
      token_type:
        typeof parsed.token_type === 'string' ? parsed.token_type : undefined,
    };
    if (!token.refresh_token && !token.access_token) {
      throw new Error(
        'GOOGLE_HEALTH_TOKEN_JSON is missing refresh_token and access_token.'
      );
    }
    return token;
  }

  return null;
}

export function saveGoogleHealthTokenStore(
  token: GoogleOAuthTokenStore,
  tokenPath: string = DEFAULT_OAUTH_TOKEN_PATH
): void {
  mkdirSync(dirname(tokenPath), { recursive: true, mode: 0o700 });
  writeFileSync(tokenPath, `${JSON.stringify(token, null, 2)}\n`, {
    encoding: 'utf-8',
    mode: 0o600,
  });
  try {
    chmodSync(tokenPath, 0o600);
  } catch {
    // Ignore chmod failures on non-POSIX filesystems.
  }
}

export async function getValidGoogleHealthAccessToken(options?: {
  credentialsPath?: string;
  tokenPath?: string;
}): Promise<string> {
  const envStore = !options?.tokenPath
    ? loadGoogleHealthTokenFromEnv()
    : null;
  const persistToDisk = !envStore;
  const tokenPath =
    options?.tokenPath ||
    process.env.GOOGLE_HEALTH_TOKEN_PATH ||
    DEFAULT_OAUTH_TOKEN_PATH;

  let stored: GoogleOAuthTokenStore;
  if (envStore) {
    stored = envStore;
  } else {
    if (!existsSync(tokenPath)) {
      throw new Error(
        `Google Health is not authorized yet (missing ${tokenPath} and GOOGLE_HEALTH_REFRESH_TOKEN). Run \`pnpm exec tsx scripts/google-health-auth.ts\` first or configure cloud env vars.`
      );
    }
    stored = JSON.parse(
      readFileSync(tokenPath, 'utf-8')
    ) as GoogleOAuthTokenStore;
  }

  const now = Date.now();
  if (stored.access_token && stored.expires_at > now + 60_000) {
    return stored.access_token;
  }

  if (!stored.refresh_token) {
    throw new Error(
      'Google Health access token expired and no refresh token is stored. Run `pnpm exec tsx scripts/google-health-auth.ts` to re-authorize.'
    );
  }

  const { clientId, clientSecret } = loadGoogleHealthClientConfig(
    options?.credentialsPath
  );

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: stored.refresh_token,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  const payload = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !payload.access_token) {
    if (payload.error === 'invalid_grant') {
      throw new Error(
        'Google Health refresh token expired or was revoked (Testing mode tokens expire every 7 days). Run `pnpm exec tsx scripts/google-health-auth.ts` locally and update GOOGLE_HEALTH_REFRESH_TOKEN if running in the cloud.'
      );
    }
    throw new Error(
      `Failed to refresh Google Health token: ${payload.error_description || payload.error || res.statusText}`
    );
  }

  const nextStore: GoogleOAuthTokenStore = {
    access_token: payload.access_token,
    refresh_token: stored.refresh_token,
    expires_at: Date.now() + Number(payload.expires_in || 3600) * 1000,
    scope: payload.scope || stored.scope,
    token_type: payload.token_type || stored.token_type || 'Bearer',
  };

  if (persistToDisk) {
    saveGoogleHealthTokenStore(nextStore, tokenPath);
  }
  return nextStore.access_token;
}

function base64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function printHelp() {
  console.log(`Usage: pnpm exec tsx scripts/google-health-auth.ts [options]

Authorize Froggo Board to read your Fitbit Air / Google Health API v4 data
(activity, workouts, sleep, resting heart rate, and HRV) via local OAuth 2.0.

Options:
  --credentials <path>  Path to Google Cloud Desktop OAuth client JSON
                        (default: ${DEFAULT_OAUTH_CLIENT_PATH})
  --token-out <path>    Where to save the local OAuth token JSON
                        (default: ${DEFAULT_OAUTH_TOKEN_PATH})
  --no-open             Print the authorization URL without opening a browser
  --help                Show this message

Cloud / headless env vars (read automatically by scripts/sync-health.ts):
  GOOGLE_HEALTH_OAUTH_CLIENT_JSON   Raw or base64 Desktop OAuth client JSON
  GOOGLE_HEALTH_CLIENT_ID / SECRET  Alternative to GOOGLE_HEALTH_OAUTH_CLIENT_JSON
  GOOGLE_HEALTH_REFRESH_TOKEN       Refresh token string (or GOOGLE_HEALTH_TOKEN_JSON)`);
}

async function runInteractiveAuth() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const credentialsPath =
    typeof args.credentials === 'string' ? args.credentials : undefined;
  const tokenPath =
    typeof args['token-out'] === 'string'
      ? args['token-out']
      : DEFAULT_OAUTH_TOKEN_PATH;

  const { clientId, clientSecret } =
    loadGoogleHealthClientConfig(credentialsPath);

  const state = base64Url(randomBytes(24));
  const codeVerifier = base64Url(randomBytes(32));
  const codeChallenge = base64Url(
    createHash('sha256').update(codeVerifier).digest()
  );

  const { port, codePromise, closeServer } = await new Promise<{
    port: number;
    codePromise: Promise<string>;
    closeServer: () => void;
  }>((resolveSetup, rejectSetup) => {
    let resolveCode!: (code: string) => void;
    let rejectCode!: (err: Error) => void;
    const codePromise = new Promise<string>((res, rej) => {
      resolveCode = res;
      rejectCode = rej;
    });

    const server = createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/callback') {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const error = reqUrl.searchParams.get('error');
        const returnedState = reqUrl.searchParams.get('state');
        const code = reqUrl.searchParams.get('code');

        if (error) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<h2>Google Health authorization was denied.</h2><p>You can close this tab.</p>');
          rejectCode(new Error(`OAuth consent returned error: ${error}`));
          return;
        }
        if (!code || returnedState !== state) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<h2>Invalid OAuth callback state.</h2>');
          rejectCode(new Error('Invalid OAuth state or missing authorization code.'));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<h2>Froggo Board connected to Google Health!</h2><p>You can close this tab and return to your terminal.</p>'
        );
        resolveCode(code);
      } catch (err) {
        rejectCode(err instanceof Error ? err : new Error(String(err)));
      }
    });

    server.on('error', rejectSetup);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        rejectSetup(new Error('Could not bind local OAuth callback port.'));
        return;
      }
      resolveSetup({
        port: addr.port,
        codePromise,
        closeServer: () => server.close(),
      });
    });
  });

  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('scope', GOOGLE_HEALTH_SCOPES.join(' '));
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  console.log('\nAuthorize Froggo Board with your Google Health account:');
  console.log(authUrl.toString());
  console.log('\nWaiting for OAuth callback on 127.0.0.1...\n');

  if (!args['no-open'] && process.platform === 'darwin') {
    execFile('open', [authUrl.toString()], () => {
      // Non-fatal if browser open fails; URL is already printed above.
    });
  }

  let authCode: string;
  try {
    authCode = await codePromise;
  } finally {
    closeServer();
  }

  const exchangeBody = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code: authCode,
    code_verifier: codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: exchangeBody,
  });

  const tokenPayload = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenPayload.access_token) {
    throw new Error(
      `Token exchange failed: ${tokenPayload.error_description || tokenPayload.error || tokenRes.statusText}`
    );
  }

  saveGoogleHealthTokenStore(
    {
      access_token: tokenPayload.access_token,
      refresh_token: tokenPayload.refresh_token,
      expires_at: Date.now() + Number(tokenPayload.expires_in || 3600) * 1000,
      scope: tokenPayload.scope,
      token_type: tokenPayload.token_type || 'Bearer',
    },
    tokenPath
  );

  console.log(`Saved Google Health OAuth tokens to ${tokenPath} (chmod 600).`);
  console.log(
    'Next: run `pnpm exec tsx scripts/sync-health.ts --days 7` to sync your Fitbit Air data.'
  );
}

const isDirectRun =
  process.argv[1] && process.argv[1].endsWith('google-health-auth.ts');
if (isDirectRun) {
  runInteractiveAuth().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
