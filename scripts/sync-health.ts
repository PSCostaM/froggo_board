import { readFileSync } from 'node:fs';
import {
  getAdminDb,
  getLocalDateKey,
  parseArgs,
  sanitizeText,
} from './firebase-admin.ts';
import { getValidGoogleHealthAccessToken } from './google-health-auth.ts';

const HEALTH_API_BASE = 'https://health.googleapis.com/v4';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface WorkoutInput {
  name: string;
  durationMin: number;
  caloriesKcal?: number;
}

interface DayHealthInput {
  date: string;
  steps?: number;
  caloriesBurned?: number;
  activeCalories?: number;
  activeZoneMinutes?: number;
  sleepMinutes?: number;
  restingHeartRateBpm?: number;
  hrvMs?: number;
  workouts?: WorkoutInput[];
}

interface CleanHealthPayload {
  steps?: number;
  caloriesBurned?: number;
  activeCalories?: number;
  activeZoneMinutes?: number;
  sleepMinutes?: number;
  restingHeartRateBpm?: number;
  hrvMs?: number;
  workouts?: WorkoutInput[];
  source: 'google-health' | 'manual';
  syncedAt: string;
}

function printHelp() {
  console.log(`Usage: pnpm exec tsx scripts/sync-health.ts [options]

Syncs daily Fitbit Air / Google Health API v4 metrics (steps, total calories burned,
active calories, active zone minutes, sleep, resting heart rate, HRV, and workouts)
into Firestore days/{YYYY-MM-DD}.health.

Options:
  --days <1..14>        Number of calendar days ending at --date to sync (default: 3)
  --date <YYYY-MM-DD>   End date in local calendar time (default: today)
  --fixture-json <json> Sync from a local JSON array instead of calling Google Health API
  --fixture-file <path> Path to a JSON file containing an array of daily health records
  --dry-run             Fetch and print normalized JSON without writing to Firestore
  --help                Show this message`);
}

function parseDateParts(dateKey: string): {
  year: number;
  month: number;
  day: number;
} {
  const [y, m, d] = dateKey.split('-').map(Number);
  return { year: y, month: m, day: d };
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateParts(dateKey);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatCivilDate(d?: {
  year?: number;
  month?: number;
  day?: number;
}): string | null {
  if (!d?.year || !d.month || !d.day) return null;
  return `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

function parseDurationToMinutes(durationStr?: string): number {
  if (!durationStr) return 0;
  const match = durationStr.match(/^(-?\d+(?:\.\d+)?)s$/);
  if (!match) return 0;
  return Math.max(0, Math.round(Number(match[1]) / 60));
}

function extractLocalDateFromTimestamp(
  isoTimestamp?: string,
  utcOffsetStr?: string
): string | null {
  if (!isoTimestamp) return null;
  const baseMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(baseMs)) return null;
  const offsetMatch = utcOffsetStr?.match(/^(-?\d+(?:\.\d+)?)s$/);
  const offsetMs = offsetMatch ? Number(offsetMatch[1]) * 1000 : 0;
  const shifted = new Date(baseMs + offsetMs);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatExerciseType(raw?: string): string {
  if (!raw) return 'Workout';
  return raw
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

function clampOptionalInt(
  value: unknown,
  min: number,
  max: number
): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return undefined;
  return rounded;
}

function sanitizeHealthInput(
  input: DayHealthInput,
  nowIso: string
): CleanHealthPayload | null {
  const payload: CleanHealthPayload = {
    source: 'google-health',
    syncedAt: nowIso,
  };

  const steps = clampOptionalInt(input.steps, 0, 200000);
  const caloriesBurned = clampOptionalInt(input.caloriesBurned, 0, 20000);
  const activeCalories = clampOptionalInt(input.activeCalories, 0, 15000);
  const activeZoneMinutes = clampOptionalInt(input.activeZoneMinutes, 0, 1440);
  const sleepMinutes = clampOptionalInt(input.sleepMinutes, 0, 1440);
  const restingHeartRateBpm = clampOptionalInt(
    input.restingHeartRateBpm,
    25,
    220
  );
  const hrvMs = clampOptionalInt(input.hrvMs, 1, 300);

  if (steps !== undefined) payload.steps = steps;
  if (caloriesBurned !== undefined) payload.caloriesBurned = caloriesBurned;
  if (activeCalories !== undefined) payload.activeCalories = activeCalories;
  if (activeZoneMinutes !== undefined) {
    payload.activeZoneMinutes = activeZoneMinutes;
  }
  if (sleepMinutes !== undefined) payload.sleepMinutes = sleepMinutes;
  if (restingHeartRateBpm !== undefined) {
    payload.restingHeartRateBpm = restingHeartRateBpm;
  }
  if (hrvMs !== undefined) payload.hrvMs = hrvMs;

  if (Array.isArray(input.workouts) && input.workouts.length > 0) {
    const cleanWorkouts: WorkoutInput[] = [];
    for (const raw of input.workouts.slice(0, 10)) {
      const name = sanitizeText(String(raw.name || ''), 80);
      const durationMin = clampOptionalInt(raw.durationMin, 0, 1440);
      if (!name || durationMin === undefined) continue;
      const caloriesKcal = clampOptionalInt(raw.caloriesKcal, 0, 10000);
      cleanWorkouts.push({
        name,
        durationMin,
        ...(caloriesKcal !== undefined ? { caloriesKcal } : {}),
      });
    }
    if (cleanWorkouts.length > 0) {
      payload.workouts = cleanWorkouts;
    }
  }

  const hasAnyMetric =
    payload.steps !== undefined ||
    payload.caloriesBurned !== undefined ||
    payload.activeCalories !== undefined ||
    payload.activeZoneMinutes !== undefined ||
    payload.sleepMinutes !== undefined ||
    payload.restingHeartRateBpm !== undefined ||
    payload.hrvMs !== undefined ||
    (payload.workouts && payload.workouts.length > 0);

  return hasAnyMetric ? payload : null;
}

class HealthApiScopeError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function healthApiRequest<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${HEALTH_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 403) {
      throw new HealthApiScopeError(403, text || 'Permission denied');
    }
    throw new Error(
      `Google Health API ${res.status} on ${path}: ${text.slice(0, 300)}`
    );
  }

  return (await res.json()) as T;
}

async function fetchDailyRollUp(
  accessToken: string,
  dataType: string,
  startDate: string,
  endDateExclusive: string
): Promise<Array<Record<string, unknown>>> {
  const start = parseDateParts(startDate);
  const end = parseDateParts(endDateExclusive);
  const results: Array<Record<string, unknown>> = [];
  let pageToken: string | undefined;

  do {
    const body: Record<string, unknown> = {
      range: {
        start: {
          date: start,
          time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 },
        },
        end: {
          date: end,
          time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 },
        },
      },
      windowSizeDays: 1,
    };
    if (pageToken) body.pageToken = pageToken;

    const data = await healthApiRequest<{
      rollupDataPoints?: Array<Record<string, unknown>>;
      nextPageToken?: string;
    }>(accessToken, `/users/me/dataTypes/${dataType}/dataPoints:dailyRollUp`, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    if (Array.isArray(data.rollupDataPoints)) {
      results.push(...data.rollupDataPoints);
    }
    pageToken = data.nextPageToken || undefined;
  } while (pageToken);

  return results;
}

async function fetchDataPoints(
  accessToken: string,
  dataType: string,
  filter: string,
  options?: { reconcile?: boolean; pageSize?: number }
): Promise<Array<Record<string, unknown>>> {
  const suffix = options?.reconcile ? ':reconcile' : '';
  const results: Array<Record<string, unknown>> = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({ filter });
    if (options?.pageSize) params.set('pageSize', String(options.pageSize));
    if (pageToken) params.set('pageToken', pageToken);

    const data = await healthApiRequest<{
      dataPoints?: Array<Record<string, unknown>>;
      nextPageToken?: string;
    }>(
      accessToken,
      `/users/me/dataTypes/${dataType}/dataPoints${suffix}?${params.toString()}`
    );

    if (Array.isArray(data.dataPoints)) {
      results.push(...data.dataPoints);
    }
    pageToken = data.nextPageToken || undefined;
  } while (pageToken);

  return results;
}

async function fetchLiveGoogleHealthRange(
  startDate: string,
  endDate: string
): Promise<{ days: DayHealthInput[]; warnings: string[] }> {
  const accessToken = await getValidGoogleHealthAccessToken();
  const endDateExclusive = shiftDateKey(endDate, 1);
  const warnings: string[] = [];

  const byDate = new Map<string, DayHealthInput>();
  const ensureDay = (dateKey: string): DayHealthInput => {
    let entry = byDate.get(dateKey);
    if (!entry) {
      entry = { date: dateKey };
      byDate.set(dateKey, entry);
    }
    return entry;
  };

  async function runStream(label: string, fn: () => Promise<void>) {
    try {
      await fn();
    } catch (err) {
      if (err instanceof HealthApiScopeError) {
        warnings.push(
          `${label}: skipped (scope not granted — re-run google-health-auth.ts to enable)`
        );
        return;
      }
      throw err;
    }
  }

  await Promise.all([
    runStream('steps', async () => {
      const rows = await fetchDailyRollUp(
        accessToken,
        'steps',
        startDate,
        endDateExclusive
      );
      for (const row of rows) {
        const dateKey = formatCivilDate(
          (row.civilStartTime as { date?: { year?: number; month?: number; day?: number } })?.date
        );
        const countSum = (row.steps as { countSum?: string | number })?.countSum;
        if (dateKey && countSum !== undefined) {
          ensureDay(dateKey).steps = Number(countSum);
        }
      }
    }),

    runStream('total-calories', async () => {
      const rows = await fetchDailyRollUp(
        accessToken,
        'total-calories',
        startDate,
        endDateExclusive
      );
      for (const row of rows) {
        const dateKey = formatCivilDate(
          (row.civilStartTime as { date?: { year?: number; month?: number; day?: number } })?.date
        );
        const kcalSum = (row.totalCalories as { kcalSum?: number })?.kcalSum;
        if (dateKey && typeof kcalSum === 'number') {
          ensureDay(dateKey).caloriesBurned = Math.round(kcalSum);
        }
      }
    }),

    runStream('active-energy-burned', async () => {
      const rows = await fetchDailyRollUp(
        accessToken,
        'active-energy-burned',
        startDate,
        endDateExclusive
      );
      for (const row of rows) {
        const dateKey = formatCivilDate(
          (row.civilStartTime as { date?: { year?: number; month?: number; day?: number } })?.date
        );
        const kcalSum = (row.activeEnergyBurned as { kcalSum?: number })?.kcalSum;
        if (dateKey && typeof kcalSum === 'number') {
          ensureDay(dateKey).activeCalories = Math.round(kcalSum);
        }
      }
    }),

    runStream('active-zone-minutes', async () => {
      const rows = await fetchDailyRollUp(
        accessToken,
        'active-zone-minutes',
        startDate,
        endDateExclusive
      );
      for (const row of rows) {
        const dateKey = formatCivilDate(
          (row.civilStartTime as { date?: { year?: number; month?: number; day?: number } })?.date
        );
        const azm = row.activeZoneMinutes as
          | {
              sumInFatBurnHeartZone?: string | number;
              sumInCardioHeartZone?: string | number;
              sumInPeakHeartZone?: string | number;
            }
          | undefined;
        if (dateKey && azm) {
          const total =
            Number(azm.sumInFatBurnHeartZone || 0) +
            Number(azm.sumInCardioHeartZone || 0) +
            Number(azm.sumInPeakHeartZone || 0);
          ensureDay(dateKey).activeZoneMinutes = Math.round(total);
        }
      }
    }),

    runStream('sleep', async () => {
      const rows = await fetchDataPoints(
        accessToken,
        'sleep',
        `sleep.interval.civil_end_time >= "${startDate}" AND sleep.interval.civil_end_time < "${endDateExclusive}"`,
        { reconcile: true, pageSize: 25 }
      );

      const bestSleepByDate = new Map<
        string,
        { minutes: number; isMain: boolean }
      >();

      for (const row of rows) {
        const sleep = row.sleep as
          | {
              interval?: {
                startTime?: string;
                endTime?: string;
                endUtcOffset?: string;
              };
              metadata?: { mainSleep?: boolean };
              summary?: { minutesAsleep?: string | number };
            }
          | undefined;
        if (!sleep) continue;

        const wakeDate = extractLocalDateFromTimestamp(
          sleep.interval?.endTime,
          sleep.interval?.endUtcOffset
        );
        if (!wakeDate) continue;

        let minutes = Number(sleep.summary?.minutesAsleep || 0);
        if (
          minutes <= 0 &&
          sleep.interval?.startTime &&
          sleep.interval?.endTime
        ) {
          const diffMs =
            Date.parse(sleep.interval.endTime) -
            Date.parse(sleep.interval.startTime);
          if (diffMs > 0) minutes = Math.round(diffMs / 60_000);
        }
        if (minutes <= 0) continue;

        const isMain = Boolean(sleep.metadata?.mainSleep);
        const prev = bestSleepByDate.get(wakeDate);
        if (
          !prev ||
          (isMain && !prev.isMain) ||
          (isMain === prev.isMain && minutes > prev.minutes)
        ) {
          bestSleepByDate.set(wakeDate, { minutes: Math.round(minutes), isMain });
        }
      }

      for (const [dateKey, rec] of bestSleepByDate.entries()) {
        ensureDay(dateKey).sleepMinutes = rec.minutes;
      }
    }),

    runStream('exercise', async () => {
      const rows = await fetchDataPoints(
        accessToken,
        'exercise',
        `exercise.interval.civil_start_time >= "${startDate}" AND exercise.interval.civil_start_time < "${endDateExclusive}"`,
        { pageSize: 25 }
      );

      for (const row of rows) {
        const ex = row.exercise as
          | {
              interval?: {
                startTime?: string;
                startUtcOffset?: string;
                endTime?: string;
              };
              exerciseType?: string;
              displayName?: string;
              activeDuration?: string;
              metricsSummary?: { caloriesKcal?: number };
            }
          | undefined;
        if (!ex) continue;

        const startDateKey = extractLocalDateFromTimestamp(
          ex.interval?.startTime,
          ex.interval?.startUtcOffset
        );
        if (!startDateKey) continue;

        let durationMin = parseDurationToMinutes(ex.activeDuration);
        if (
          durationMin <= 0 &&
          ex.interval?.startTime &&
          ex.interval?.endTime
        ) {
          const diffMs =
            Date.parse(ex.interval.endTime) - Date.parse(ex.interval.startTime);
          if (diffMs > 0) durationMin = Math.round(diffMs / 60_000);
        }

        const name = sanitizeText(
          ex.displayName || formatExerciseType(ex.exerciseType),
          80
        );
        const day = ensureDay(startDateKey);
        if (!day.workouts) day.workouts = [];
        day.workouts.push({
          name,
          durationMin,
          ...(typeof ex.metricsSummary?.caloriesKcal === 'number'
            ? { caloriesKcal: Math.round(ex.metricsSummary.caloriesKcal) }
            : {}),
        });
      }
    }),

    runStream('daily-resting-heart-rate', async () => {
      const rows = await fetchDataPoints(
        accessToken,
        'daily-resting-heart-rate',
        `daily_resting_heart_rate.date >= "${startDate}" AND daily_resting_heart_rate.date < "${endDateExclusive}"`
      );
      for (const row of rows) {
        const rhr = row.dailyRestingHeartRate as
          | {
              date?: { year?: number; month?: number; day?: number };
              beatsPerMinute?: string | number;
            }
          | undefined;
        const dateKey = formatCivilDate(rhr?.date);
        if (dateKey && rhr?.beatsPerMinute !== undefined) {
          ensureDay(dateKey).restingHeartRateBpm = Number(rhr.beatsPerMinute);
        }
      }
    }),

    runStream('daily-heart-rate-variability', async () => {
      const rows = await fetchDataPoints(
        accessToken,
        'daily-heart-rate-variability',
        `daily_heart_rate_variability.date >= "${startDate}" AND daily_heart_rate_variability.date < "${endDateExclusive}"`
      );
      for (const row of rows) {
        const hrv = row.dailyHeartRateVariability as
          | {
              date?: { year?: number; month?: number; day?: number };
              averageHeartRateVariabilityMilliseconds?: number;
            }
          | undefined;
        const dateKey = formatCivilDate(hrv?.date);
        if (
          dateKey &&
          typeof hrv?.averageHeartRateVariabilityMilliseconds === 'number'
        ) {
          ensureDay(dateKey).hrvMs = Math.round(
            hrv.averageHeartRateVariabilityMilliseconds
          );
        }
      }
    }),
  ]);

  const days = Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  return { days, warnings };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const endDate =
    typeof args.date === 'string' ? args.date : getLocalDateKey();
  if (!DATE_RE.test(endDate)) {
    throw new Error(`Invalid --date "${endDate}". Use YYYY-MM-DD.`);
  }

  const daysCount =
    typeof args.days === 'string' ? Number(args.days) : 3;
  if (!Number.isInteger(daysCount) || daysCount < 1 || daysCount > 14) {
    throw new Error('--days must be an integer between 1 and 14.');
  }

  const startDate = shiftDateKey(endDate, -(daysCount - 1));
  const dryRun = Boolean(args['dry-run']);
  const nowIso = new Date().toISOString();

  let rawDays: DayHealthInput[];
  let warnings: string[] = [];

  if (
    typeof args['fixture-json'] === 'string' ||
    typeof args['fixture-file'] === 'string'
  ) {
    const rawJson =
      typeof args['fixture-file'] === 'string'
        ? readFileSync(args['fixture-file'], 'utf-8')
        : (args['fixture-json'] as string);
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('Fixture input must be a JSON array of daily records.');
    }
    rawDays = parsed as DayHealthInput[];
  } else {
    const live = await fetchLiveGoogleHealthRange(startDate, endDate);
    rawDays = live.days;
    warnings = live.warnings;
  }

  const normalized: Array<{ date: string; health: CleanHealthPayload }> = [];
  for (const item of rawDays) {
    if (!item || typeof item.date !== 'string' || !DATE_RE.test(item.date)) {
      continue;
    }
    const clean = sanitizeHealthInput(item, nowIso);
    if (clean) {
      normalized.push({ date: item.date, health: clean });
    }
  }

  if (dryRun) {
    console.log(
      JSON.stringify({
        status: 'dry_run',
        range: { startDate, endDate },
        daysFound: normalized.length,
        ...(warnings.length > 0 ? { warnings } : {}),
        days: normalized,
      })
    );
    return;
  }

  const db = getAdminDb();
  for (const entry of normalized) {
    const dayRef = db.doc(`days/${entry.date}`);
    const existing = await dayRef.get();
    const currentWater =
      existing.exists && typeof existing.data()?.waterMl === 'number'
        ? Number(existing.data()!.waterMl)
        : 0;

    await dayRef.set(
      {
        date: entry.date,
        waterMl: currentWater,
        health: entry.health,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  }

  console.log(
    JSON.stringify({
      status: 'synced',
      range: { startDate, endDate },
      daysSynced: normalized.length,
      dates: normalized.map((d) => d.date),
      ...(warnings.length > 0 ? { warnings } : {}),
    })
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
