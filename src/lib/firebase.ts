import { initializeApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from 'firebase/app-check';
import {
  connectAuthEmulator,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
} from 'firebase/firestore';

export const USE_EMULATORS = import.meta.env.VITE_USE_EMULATORS === 'true';
export const OWNER_EMAIL =
  (import.meta.env.VITE_OWNER_EMAIL as string | undefined) ||
  'owner@froggo.local';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'demo-api-key',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    'demo-froggo-board.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'demo-froggo-board',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    'demo-froggo-board.firebasestorage.app',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '000000000000',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    '1:000000000000:web:0000000000000000000000',
};

export const app = initializeApp(firebaseConfig);
export const AUTH_DOMAIN = firebaseConfig.authDomain;
export const auth = getAuth(app);
export const db = getFirestore(app);

const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as
  | string
  | undefined;
if (!USE_EMULATORS && recaptchaSiteKey) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

let emulatorsConnected = false;

if (USE_EMULATORS && !emulatorsConnected) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  emulatorsConnected = true;
}

let signInInFlight: Promise<void> | null = null;

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export function isIosStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const standalone =
    nav.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;
  const isIos = /iPhone|iPad|iPod/i.test(window.navigator.userAgent);
  return standalone && isIos;
}

export function isSameOriginAuthHost(): boolean {
  if (typeof window === 'undefined') return true;
  return window.location.hostname === firebaseConfig.authDomain;
}

export async function signInOwner(): Promise<void> {
  if (signInInFlight) {
    return signInInFlight;
  }

  signInInFlight = (async () => {
    if (USE_EMULATORS) {
      const fakeIdToken = JSON.stringify({
        sub: 'froggo-owner-local-uid',
        email: OWNER_EMAIL,
        email_verified: true,
        name: 'Froggo Owner',
      });
      const credential = GoogleAuthProvider.credential(fakeIdToken);
      await signInWithCredential(auth, credential);
      return;
    }

    const provider = createGoogleProvider();
    // On iOS standalone PWA with matching first-party authDomain, redirect is reliable.
    if (isIosStandalonePwa() && isSameOriginAuthHost()) {
      await signInWithRedirect(auth, provider);
      return;
    }

    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        await signInWithRedirect(auth, provider);
        return;
      }
      if (code === 'auth/cancelled-popup-request') {
        return;
      }
      throw err;
    }
  })().finally(() => {
    signInInFlight = null;
  });

  return signInInFlight;
}

export async function signInOwnerWithRedirect(): Promise<void> {
  if (USE_EMULATORS) {
    await signInOwner();
    return;
  }
  await signInWithRedirect(auth, createGoogleProvider());
}

export async function consumeRedirectSignIn(): Promise<void> {
  if (USE_EMULATORS) return;
  await getRedirectResult(auth);
}

export async function signOutOwner(): Promise<void> {
  await signOut(auth);
}
