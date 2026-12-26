import { app, isIosStandalonePwa, USE_EMULATORS } from './firebase';
import type { PushPlatform } from '../types/models';

const DEVICE_ID_STORAGE_KEY = 'froggo_push_device_id';

export const VAPID_KEY =
  (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined)?.trim() || '';

export interface ReminderSlotInfo {
  id: 'morning' | 'breakfast' | 'afternoon' | 'lunch' | 'dinner';
  timeLabel: string;
  title: string;
  detail: string;
  kind: 'meal-and-water' | 'water-only';
}

export const REMINDER_SCHEDULE: ReminderSlotInfo[] = [
  {
    id: 'morning',
    timeLabel: '9:00 AM',
    title: 'Morning Hydration Nudge',
    detail: 'Only fires if water is behind pace',
    kind: 'water-only',
  },
  {
    id: 'breakfast',
    timeLabel: '11:30 AM',
    title: 'Breakfast & Water Check',
    detail: '30 min before 12:00 PM Lunch Coach',
    kind: 'meal-and-water',
  },
  {
    id: 'afternoon',
    timeLabel: '3:00 PM',
    title: 'Afternoon Hydration Nudge',
    detail: 'Only fires if water is behind pace',
    kind: 'water-only',
  },
  {
    id: 'lunch',
    timeLabel: '5:00 PM',
    title: 'Lunch & Water Check',
    detail: '30 min before 5:30 PM Dinner Coach',
    kind: 'meal-and-water',
  },
  {
    id: 'dinner',
    timeLabel: '8:30 PM',
    title: 'Dinner & Water Wrap-Up',
    detail: 'Evening check to log dinner & finish water',
    kind: 'meal-and-water',
  },
];

export function isIosDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(window.navigator.userAgent);
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'dev_server_fallback';
  const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) {
    return existing;
  }
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  const nextId = `dev_${randomPart}`.slice(0, 64);
  window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, nextId);
  return nextId;
}

export function detectDeviceMeta(): { label: string; platform: PushPlatform } {
  if (typeof window === 'undefined') {
    return { label: 'Browser', platform: 'desktop' };
  }
  const ua = window.navigator.userAgent;
  if (isIosStandalonePwa()) {
    const isIpad = /iPad/i.test(ua);
    return {
      label: isIpad ? 'iPad Home Screen' : 'iPhone Home Screen',
      platform: 'ios-pwa',
    };
  }
  if (/iPhone|iPad|iPod|Android/i.test(ua)) {
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    return {
      label: isIos ? 'iPhone Safari' : 'Android Browser',
      platform: 'mobile-web',
    };
  }
  if (/Mac/i.test(ua)) {
    return { label: 'Mac Browser', platform: 'desktop' };
  }
  if (/Windows/i.test(ua)) {
    return { label: 'Windows Browser', platform: 'desktop' };
  }
  return { label: 'Desktop Browser', platform: 'desktop' };
}

export interface PushSupportStatus {
  supported: boolean;
  needsIosHomeScreen: boolean;
  missingVapidKey: boolean;
  permission: NotificationPermission | 'unsupported';
}

export function getPushSupportStatus(): PushSupportStatus {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      needsIosHomeScreen: false,
      missingVapidKey: false,
      permission: 'unsupported',
    };
  }

  if (USE_EMULATORS) {
    return {
      supported: true,
      needsIosHomeScreen: false,
      missingVapidKey: false,
      permission: 'Notification' in window ? Notification.permission : 'granted',
    };
  }

  const iosBrowserTab = isIosDevice() && !isIosStandalonePwa();
  const hasApis =
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  return {
    supported: hasApis && !iosBrowserTab,
    needsIosHomeScreen: iosBrowserTab,
    missingVapidKey: !VAPID_KEY,
    permission: 'Notification' in window ? Notification.permission : 'unsupported',
  };
}

export async function registerDeviceForPush(): Promise<{
  deviceId: string;
  token: string;
  label: string;
  platform: PushPlatform;
}> {
  const deviceId = getOrCreateDeviceId();
  const meta = detectDeviceMeta();

  if (USE_EMULATORS) {
    return {
      deviceId,
      token: `emulator-fcm-token-${deviceId}`,
      ...meta,
    };
  }

  const status = getPushSupportStatus();
  if (status.needsIosHomeScreen) {
    throw new Error(
      'On iPhone, add Froggo Board to your Home Screen first (Share → Add to Home Screen), then tap Enable Push inside the Home Screen app.'
    );
  }
  if (!status.supported) {
    throw new Error('This browser does not support Web Push notifications.');
  }
  if (!VAPID_KEY) {
    throw new Error(
      'Missing VITE_FIREBASE_VAPID_KEY. Copy your Web Push certificate key pair from Firebase Console → Project Settings → Cloud Messaging and re-run `pnpm app:setup` with `--vapid-key`.'
    );
  }

  // Must happen directly inside the user click gesture on iOS Safari.
  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      'Notification permission was denied. Enable notifications for Froggo Board in your browser or iOS Settings.'
    );
  }

  const existingReg = await navigator.serviceWorker.getRegistration('/sw.js');
  const registration =
    existingReg ?? (await navigator.serviceWorker.register('/sw.js'));
  const readyReg = await navigator.serviceWorker.ready;
  const activeReg = readyReg || registration;

  const { getMessaging, getToken, isSupported } = await import(
    'firebase/messaging'
  );
  if (!(await isSupported())) {
    throw new Error('Firebase Cloud Messaging is not supported in this browser.');
  }

  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: activeReg,
  });

  if (!token) {
    throw new Error(
      'Could not obtain a push token from Firebase Cloud Messaging. Try again.'
    );
  }

  return {
    deviceId,
    token,
    ...meta,
  };
}

export async function unregisterCurrentDevicePush(): Promise<string> {
  const deviceId = getOrCreateDeviceId();
  if (!USE_EMULATORS && typeof window !== 'undefined') {
    try {
      const { deleteToken, getMessaging, isSupported } = await import(
        'firebase/messaging'
      );
      if (await isSupported()) {
        await deleteToken(getMessaging(app));
      }
    } catch {
      // Best-effort browser token cleanup; Firestore removal still completes.
    }
  }
  return deviceId;
}

export async function triggerLocalTestNotification(): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    throw new Error('Notifications are not supported in this browser.');
  }
  if (Notification.permission !== 'granted') {
    throw new Error('Enable push notifications first to preview an alert.');
  }

  const title = 'Froggo Board — Test Reminder';
  const options: NotificationOptions = {
    body: 'Hydration & meal reminders are active on this device.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'froggo-test',
  };

  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    if (reg) {
      await reg.showNotification(title, options);
      return;
    }
  }
  new Notification(title, options);
}
