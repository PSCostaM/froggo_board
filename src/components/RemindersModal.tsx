import { useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Droplets,
  Laptop,
  Loader2,
  Smartphone,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import {
  getOrCreateDeviceId,
  getPushSupportStatus,
  registerDeviceForPush,
  REMINDER_SCHEDULE,
  triggerLocalTestNotification,
  unregisterCurrentDevicePush,
} from '../lib/notifications';
import type {
  NotificationSettings,
  PushDevice,
  PushPlatform,
} from '../types/models';

interface RemindersModalProps {
  settings: NotificationSettings;
  devices: PushDevice[];
  onClose: () => void;
  onSaveSettings: (
    next: Omit<NotificationSettings, 'updatedAt'>
  ) => Promise<void>;
  onUpsertDevice: (
    deviceId: string,
    input: {
      token: string;
      label: string;
      platform: PushPlatform;
      existingCreatedAt?: string;
    }
  ) => Promise<void>;
  onDeleteDevice: (deviceId: string) => Promise<void>;
}

export function RemindersModal({
  settings,
  devices,
  onClose,
  onSaveSettings,
  onUpsertDevice,
  onDeleteDevice,
}: RemindersModalProps) {
  const [busy, setBusy] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const currentDeviceId = getOrCreateDeviceId();
  const currentDevice = devices.find((d) => d.id === currentDeviceId);
  const isSubscribedHere = Boolean(currentDevice);
  const support = getPushSupportStatus();

  async function handleEnablePush() {
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const reg = await registerDeviceForPush();
      await onUpsertDevice(reg.deviceId, {
        token: reg.token,
        label: reg.label,
        platform: reg.platform,
        existingCreatedAt: currentDevice?.createdAt,
      });
      if (!settings.enabled) {
        await onSaveSettings({
          enabled: true,
          mealReminders: settings.mealReminders,
          waterReminders: settings.waterReminders,
          leadMinutesBeforeCoach: settings.leadMinutesBeforeCoach,
        });
      }
      setStatusMessage('Push notifications enabled for this device.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to enable push notifications.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisablePush() {
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const deviceId = await unregisterCurrentDevicePush();
      await onDeleteDevice(deviceId);
      setStatusMessage('Push notifications removed from this device.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to remove push notifications.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleTestAlert() {
    setError(null);
    setStatusMessage(null);
    try {
      await triggerLocalTestNotification();
      setStatusMessage('Test notification sent to this device.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not display a local test notification.'
      );
    }
  }

  async function handleToggle(
    field: 'enabled' | 'mealReminders' | 'waterReminders'
  ) {
    setError(null);
    setSavingToggle(true);
    try {
      await onSaveSettings({
        enabled: field === 'enabled' ? !settings.enabled : settings.enabled,
        mealReminders:
          field === 'mealReminders'
            ? !settings.mealReminders
            : settings.mealReminders,
        waterReminders:
          field === 'waterReminders'
            ? !settings.waterReminders
            : settings.waterReminders,
        leadMinutesBeforeCoach: settings.leadMinutesBeforeCoach,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update preference.'
      );
    } finally {
      setSavingToggle(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Notification reminders"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-neutral-800 bg-neutral-900 p-5 space-y-4 safe-bottom">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-emerald-400" />
            <h3 className="text-base font-semibold text-neutral-100">
              Reminders &amp; Push Alerts
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="close-reminders"
            aria-label="Close reminders"
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </p>
        )}

        {statusMessage && (
          <p className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {statusMessage}
          </p>
        )}

        {support.needsIosHomeScreen && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200 space-y-1">
            <p className="font-semibold">iPhone Home Screen Required</p>
            <p className="text-[11px] text-amber-100/90">
              iOS Safari delivers Web Push only to Home Screen apps. Tap{' '}
              <strong>Share → Add to Home Screen</strong>, then open Froggo from
              your Home Screen and tap <strong>Enable Push</strong>.
            </p>
          </div>
        )}

        {support.missingVapidKey && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200 space-y-1">
            <p className="font-semibold">Web Push Key Not Configured</p>
            <p className="text-[11px] text-amber-100/90">
              Generate a Web Push certificate in Firebase Console (Project
              Settings → Cloud Messaging → Web Push certificates) and add{' '}
              <code className="text-amber-100">VITE_FIREBASE_VAPID_KEY</code>{' '}
              via <code className="text-amber-100">pnpm app:setup --vapid-key</code>.
            </p>
          </div>
        )}

        {/* Current Device Push Registration */}
        <section className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-neutral-100">
                This Device
              </p>
              <p className="text-[11px] text-neutral-400">
                Receive lock-screen meal and water reminders via FCM.
              </p>
            </div>
            <span
              data-testid="push-status-badge"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                isSubscribedHere
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-neutral-800 text-neutral-400'
              }`}
            >
              {isSubscribedHere ? (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  Subscribed
                </>
              ) : (
                <>
                  <BellOff className="h-3 w-3" />
                  Not subscribed
                </>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isSubscribedHere ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleEnablePush}
                data-testid="enable-push-button"
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50 transition"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Bell className="h-3.5 w-3.5" />
                )}
                Enable Push on This Device
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleTestAlert}
                  data-testid="test-push-button"
                  className="flex-1 rounded-xl border border-emerald-500/35 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition"
                >
                  Test Alert
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDisablePush}
                  data-testid="disable-push-button"
                  className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-xs font-medium text-neutral-300 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50 transition"
                >
                  Disable
                </button>
              </>
            )}
          </div>
        </section>

        {/* Reminder Toggles */}
        <section className="rounded-2xl border border-neutral-800 bg-neutral-950/70 divide-y divide-neutral-800/80">
          <ToggleRow
            label="Daily Push Reminders"
            description="Master switch for scheduled meal and water alerts"
            checked={settings.enabled}
            disabled={savingToggle}
            testId="toggle-reminders-enabled"
            onToggle={() => handleToggle('enabled')}
          />
          <ToggleRow
            label="Log Food Reminders"
            description="Before Meal Coach & evening check (11:30 AM, 5:00 PM, 8:30 PM)"
            checked={settings.mealReminders}
            disabled={savingToggle || !settings.enabled}
            testId="toggle-meal-reminders"
            onToggle={() => handleToggle('mealReminders')}
          />
          <ToggleRow
            label="Drink Water Nudges"
            description="Checks pace at meal times + 9:00 AM & 3:00 PM"
            checked={settings.waterReminders}
            disabled={savingToggle || !settings.enabled}
            testId="toggle-water-reminders"
            onToggle={() => handleToggle('waterReminders')}
          />
        </section>

        {/* Schedule Overview */}
        <section
          data-testid="reminders-schedule"
          className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-neutral-200">
              Daily Schedule (America/Lima)
            </h4>
            <span className="text-[10px] text-neutral-400">
              Skips when on track
            </span>
          </div>
          <ul className="space-y-1.5">
            {REMINDER_SCHEDULE.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-neutral-800/70 bg-neutral-900/70 px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.kind === 'water-only' ? (
                    <Droplets className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                  ) : (
                    <Utensils className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-neutral-100">
                      {item.title}
                    </p>
                    <p className="truncate text-[11px] text-neutral-400">
                      {item.detail}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-neutral-200">
                  {item.timeLabel}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* Registered Devices */}
        {devices.length > 0 && (
          <section
            data-testid="registered-devices-list"
            className="rounded-2xl border border-neutral-800 bg-neutral-950/70 p-3.5 space-y-2"
          >
            <h4 className="text-xs font-semibold text-neutral-200">
              Registered Devices ({devices.length})
            </h4>
            <ul className="space-y-1.5">
              {devices.map((device) => {
                const isCurrent = device.id === currentDeviceId;
                return (
                  <li
                    key={device.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-neutral-800/70 bg-neutral-900/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {device.platform === 'desktop' ? (
                        <Laptop className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                      ) : (
                        <Smartphone className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-neutral-100">
                          {device.label}
                          {isCurrent && (
                            <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              This device
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${device.label}`}
                      onClick={() => onDeleteDevice(device.id)}
                      className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-800 hover:text-rose-400 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  testId,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  testId: string;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-neutral-100">{label}</p>
        <p className="text-[11px] text-neutral-400">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        data-testid={testId}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-40 ${
          checked ? 'bg-emerald-500' : 'bg-neutral-700'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-neutral-950 transition ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}
