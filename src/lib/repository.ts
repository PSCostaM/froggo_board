import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { getTodayDateKey } from './date';
import { isCompletedStreakDay } from './commitment';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PROFILE,
  type Currency,
  type DailyHealthMetrics,
  type DaySummary,
  type ExpenseCategory,
  type ExpenseEntry,
  type FavoriteFood,
  type MealEntry,
  type MealItem,
  type MealSlot,
  type MealSource,
  type NotificationSettings,
  type PenaltyEntry,
  type PushDevice,
  type PushPlatform,
  type UserProfile,
} from '../types/models';
import type { DailyNutritionSnapshot } from './trends';

export function subscribeProfile(
  onData: (profile: UserProfile) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const ref = doc(db, 'settings', 'profile');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData({ ...DEFAULT_PROFILE, ...(snap.data() as Partial<UserProfile>) });
      } else {
        onData(DEFAULT_PROFILE);
      }
    },
    (err) => onError(err)
  );
}

export async function saveProfile(
  profile: Omit<UserProfile, 'updatedAt'>
): Promise<void> {
  const ref = doc(db, 'settings', 'profile');
  const penaltyAmountPen = Math.max(
    0,
    Math.min(10000, Math.round(profile.penaltyAmountPen * 100) / 100)
  );
  const penaltyDestination =
    profile.penaltyDestination.trim().slice(0, 80) ||
    DEFAULT_PROFILE.penaltyDestination;
  await setDoc(
    ref,
    {
      ...profile,
      penaltyAmountPen,
      penaltyDestination,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export function subscribeDaySummary(
  dateKey: string,
  onData: (summary: DaySummary) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const ref = doc(db, 'days', dateKey);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<DaySummary>;
        onData({
          date: dateKey,
          waterMl: typeof data.waterMl === 'number' ? data.waterMl : 0,
          coachNote: data.coachNote,
          coachUpdatedAt: data.coachUpdatedAt,
          health: data.health,
          updatedAt: data.updatedAt || new Date().toISOString(),
        });
      } else {
        onData({
          date: dateKey,
          waterMl: 0,
          updatedAt: new Date().toISOString(),
        });
      }
    },
    (err) => onError(err)
  );
}

export async function setDayWater(
  dateKey: string,
  waterMl: number
): Promise<void> {
  const clamped = Math.max(0, Math.min(15000, Math.round(waterMl)));
  const ref = doc(db, 'days', dateKey);
  await setDoc(
    ref,
    {
      date: dateKey,
      waterMl: clamped,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export function subscribeTodayMeals(
  dateKey: string,
  onData: (meals: MealEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'days', dateKey, 'meals'),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: MealEntry[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MealEntry, 'id'>),
      }));
      onData(items);
    },
    (err) => onError(err)
  );
}

export interface AddMealInput {
  name?: string;
  slot: MealSlot;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  items?: MealItem[];
  source?: MealSource;
}

function sanitizeMealItem(item: MealItem): MealItem {
  const trimmed = item.name.trim();
  if (!trimmed || trimmed.length > 120) {
    throw new Error('Each plate name must be between 1 and 120 characters.');
  }
  return {
    name: trimmed,
    calories: Math.max(0, Math.min(5000, Math.round(item.calories))),
    proteinG: Math.max(0, Math.min(500, Math.round(item.proteinG))),
    carbsG: Math.max(0, Math.min(500, Math.round(item.carbsG))),
    fatG: Math.max(0, Math.min(500, Math.round(item.fatG))),
  };
}

export async function addMeal(
  dateKey: string,
  input: AddMealInput
): Promise<void> {
  const cleanItems =
    input.items && input.items.length > 0
      ? input.items.slice(0, 20).map(sanitizeMealItem)
      : undefined;

  const autoName = cleanItems
    ? cleanItems
        .map((i) => i.name)
        .join(' + ')
        .slice(0, 120)
    : '';
  const trimmedName = (input.name?.trim() || autoName).slice(0, 120);

  if (!trimmedName) {
    throw new Error('Meal name must be between 1 and 120 characters.');
  }

  const totals = cleanItems
    ? cleanItems.reduce(
        (acc, item) => ({
          calories: acc.calories + item.calories,
          proteinG: acc.proteinG + item.proteinG,
          carbsG: acc.carbsG + item.carbsG,
          fatG: acc.fatG + item.fatG,
        }),
        { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
      )
    : {
        calories: input.calories,
        proteinG: input.proteinG,
        carbsG: input.carbsG,
        fatG: input.fatG,
      };

  const payload: Record<string, unknown> = {
    name: trimmedName,
    slot: input.slot,
    calories: Math.max(0, Math.min(5000, Math.round(totals.calories))),
    proteinG: Math.max(0, Math.min(500, Math.round(totals.proteinG))),
    carbsG: Math.max(0, Math.min(500, Math.round(totals.carbsG))),
    fatG: Math.max(0, Math.min(500, Math.round(totals.fatG))),
    source: input.source ?? 'manual',
    createdAt: new Date().toISOString(),
  };

  if (cleanItems && cleanItems.length > 0) {
    payload.items = cleanItems;
  }

  await addDoc(collection(db, 'days', dateKey, 'meals'), payload);
}

export async function deleteMeal(
  dateKey: string,
  mealId: string
): Promise<void> {
  await deleteDoc(doc(db, 'days', dateKey, 'meals', mealId));
}

export function subscribeFavorites(
  onData: (favorites: FavoriteFood[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'favorites'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const items: FavoriteFood[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FavoriteFood, 'id'>),
      }));
      onData(items);
    },
    (err) => onError(err)
  );
}

export async function addFavoriteFood(item: MealItem): Promise<void> {
  const clean = sanitizeMealItem(item);
  await addDoc(collection(db, 'favorites'), {
    ...clean,
    createdAt: new Date().toISOString(),
  });
}

export async function deleteFavoriteFood(favoriteId: string): Promise<void> {
  await deleteDoc(doc(db, 'favorites', favoriteId));
}

export function subscribeMonthExpenses(
  monthKey: string,
  onData: (expenses: ExpenseEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'expenses'),
    where('monthKey', '==', monthKey)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ExpenseEntry[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ExpenseEntry, 'id'>),
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items);
    },
    (err) => onError(err)
  );
}

export interface AddExpenseInput {
  merchant: string;
  category: ExpenseCategory;
  amount: number;
  currency: Currency;
  date: string;
  notes?: string;
}

export async function addExpense(input: AddExpenseInput): Promise<void> {
  const trimmedMerchant = input.merchant.trim();
  if (!trimmedMerchant || trimmedMerchant.length > 120) {
    throw new Error('Merchant must be between 1 and 120 characters.');
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  const monthKey = input.date.slice(0, 7);
  await addDoc(collection(db, 'expenses'), {
    monthKey,
    date: input.date,
    merchant: trimmedMerchant,
    category: input.category,
    amount: Math.round(input.amount * 100) / 100,
    currency: input.currency,
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 240) } : {}),
    source: 'manual',
    createdAt: new Date().toISOString(),
  });
}

export async function deleteExpense(expenseId: string): Promise<void> {
  await deleteDoc(doc(db, 'expenses', expenseId));
}

export function subscribeRecentNutrition(
  dateKeys: string[],
  onData: (snapshotsByDate: Record<string, DailyNutritionSnapshot>) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const state: Record<string, DailyNutritionSnapshot> = {};
  for (const dateKey of dateKeys) {
    state[dateKey] = { dateKey, waterMl: 0, meals: [] };
  }

  const emit = () => {
    onData({ ...state });
  };

  const unsubs: Unsubscribe[] = [];

  for (const dateKey of dateKeys) {
    const dayRef = doc(db, 'days', dateKey);
    unsubs.push(
      onSnapshot(
        dayRef,
        (snap) => {
          const data = snap.exists() ? snap.data() : undefined;
          const waterMl =
            typeof data?.waterMl === 'number' ? data.waterMl : 0;
          const health = data?.health as DailyHealthMetrics | undefined;
          state[dateKey] = { ...state[dateKey], waterMl, health };
          emit();
        },
        (err) => onError(err)
      )
    );

    const mealsRef = collection(db, 'days', dateKey, 'meals');
    unsubs.push(
      onSnapshot(
        mealsRef,
        (snap) => {
          const meals: MealEntry[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MealEntry, 'id'>),
          }));
          state[dateKey] = { ...state[dateKey], meals };
          emit();
        },
        (err) => onError(err)
      )
    );
  }

  emit();

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

export function subscribeDateRangeExpenses(
  startDateKey: string,
  endDateKey: string,
  onData: (expenses: ExpenseEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'expenses'),
    where('date', '>=', startDateKey),
    where('date', '<=', endDateKey)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ExpenseEntry[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ExpenseEntry, 'id'>),
        }))
        .sort((a, b) => b.date.localeCompare(a.date));
      onData(items);
    },
    (err) => onError(err)
  );
}

export function subscribeNotificationSettings(
  onData: (settings: NotificationSettings) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const ref = doc(db, 'settings', 'notifications');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData({
          ...DEFAULT_NOTIFICATION_SETTINGS,
          ...(snap.data() as Partial<NotificationSettings>),
        });
      } else {
        onData(DEFAULT_NOTIFICATION_SETTINGS);
      }
    },
    (err) => onError(err)
  );
}

export async function saveNotificationSettings(
  settings: Omit<NotificationSettings, 'updatedAt'>
): Promise<void> {
  const ref = doc(db, 'settings', 'notifications');
  const leadMinutes = Math.max(
    5,
    Math.min(120, Math.round(settings.leadMinutesBeforeCoach))
  );
  await setDoc(ref, {
    enabled: Boolean(settings.enabled),
    mealReminders: Boolean(settings.mealReminders),
    waterReminders: Boolean(settings.waterReminders),
    leadMinutesBeforeCoach: leadMinutes,
    updatedAt: new Date().toISOString(),
  });
}

export function subscribePushDevices(
  onData: (devices: PushDevice[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'pushDevices'), orderBy('updatedAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const items: PushDevice[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PushDevice, 'id'>),
      }));
      onData(items);
    },
    (err) => onError(err)
  );
}

export async function upsertPushDevice(
  deviceId: string,
  input: {
    token: string;
    label: string;
    platform: PushPlatform;
    existingCreatedAt?: string;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const ref = doc(db, 'pushDevices', deviceId);
  await setDoc(ref, {
    token: input.token.trim().slice(0, 512),
    label: input.label.trim().slice(0, 80) || 'Browser',
    platform: input.platform,
    createdAt: input.existingCreatedAt || nowIso,
    updatedAt: nowIso,
  });
}

export async function deletePushDevice(deviceId: string): Promise<void> {
  await deleteDoc(doc(db, 'pushDevices', deviceId));
}

export interface PenaltyWriteInput {
  date: string;
  amount: number;
  destination: string;
  overCalories: number;
  caloriesConsumed: number;
  caloriesGoal: number;
  existingCreatedAt?: string;
}

export function subscribeMonthPenalties(
  monthKey: string,
  onData: (penalties: PenaltyEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'penalties'),
    where('monthKey', '==', monthKey)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: PenaltyEntry[] = snap.docs
        .map((d) => ({
          ...(d.data() as PenaltyEntry),
          date: d.id,
        }))
        .sort((a, b) => b.date.localeCompare(a.date));
      onData(items);
    },
    (err) => onError(err)
  );
}

function buildPenaltyPayload(
  input: PenaltyWriteInput,
  status: 'pending' | 'settled'
): PenaltyEntry {
  const nowIso = new Date().toISOString();
  const amount = Math.max(
    0.01,
    Math.min(10000, Math.round(input.amount * 100) / 100)
  );
  const destination =
    input.destination.trim().slice(0, 80) || DEFAULT_PROFILE.penaltyDestination;
  const overCalories = Math.max(
    1,
    Math.min(20000, Math.round(input.overCalories))
  );
  const caloriesConsumed = Math.max(
    1,
    Math.min(25000, Math.round(input.caloriesConsumed))
  );
  const caloriesGoal = Math.max(
    500,
    Math.min(10000, Math.round(input.caloriesGoal))
  );

  const base: PenaltyEntry = {
    date: input.date,
    monthKey: input.date.slice(0, 7),
    amount,
    currency: 'PEN',
    destination,
    overCalories,
    caloriesConsumed,
    caloriesGoal,
    status,
    createdAt: input.existingCreatedAt || nowIso,
  };

  if (status === 'settled') {
    base.settledAt = nowIso;
  }

  return base;
}

export async function upsertPendingPenalty(
  input: PenaltyWriteInput
): Promise<void> {
  const payload = buildPenaltyPayload(input, 'pending');
  await setDoc(doc(db, 'penalties', input.date), payload);
}

export async function settlePenalty(input: PenaltyWriteInput): Promise<void> {
  const payload = buildPenaltyPayload(input, 'settled');
  await setDoc(doc(db, 'penalties', input.date), payload);
}

export async function deletePendingPenalty(dateKey: string): Promise<void> {
  await deleteDoc(doc(db, 'penalties', dateKey));
}

export async function fetchRecentNutrition(
  dateKeys: string[]
): Promise<Record<string, DailyNutritionSnapshot>> {
  const entries = await Promise.all(
    dateKeys.map(async (dateKey) => {
      const [daySnap, mealsSnap] = await Promise.all([
        getDoc(doc(db, 'days', dateKey)),
        getDocs(collection(db, 'days', dateKey, 'meals')),
      ]);
      const data = daySnap.exists() ? daySnap.data() : undefined;
      const waterMl = typeof data?.waterMl === 'number' ? data.waterMl : 0;
      const health = data?.health as DailyHealthMetrics | undefined;
      const meals: MealEntry[] = mealsSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<MealEntry, 'id'>),
      }));
      return [dateKey, { dateKey, waterMl, meals, health }] as const;
    })
  );
  return Object.fromEntries(entries);
}

export async function fetchOlderStreakHits(
  beforeDateKey: string,
  profile: UserProfile,
  maxLookback = 60
): Promise<number> {
  const [y, m, d] = beforeDateKey.split('-').map(Number);
  let hits = 0;

  for (let offset = 1; offset <= maxLookback; offset += 1) {
    const cursor = new Date(y, (m || 1) - 1, (d || 1) - offset);
    const dateKey = getTodayDateKey(cursor);

    const [daySnap, mealsSnap] = await Promise.all([
      getDoc(doc(db, 'days', dateKey)),
      getDocs(collection(db, 'days', dateKey, 'meals')),
    ]);

    const waterMl =
      daySnap.exists() && typeof daySnap.data()?.waterMl === 'number'
        ? (daySnap.data()!.waterMl as number)
        : 0;
    let calories = 0;
    for (const mealDoc of mealsSnap.docs) {
      const cal = mealDoc.data()?.calories;
      if (typeof cal === 'number') calories += cal;
    }

    if (isCompletedStreakDay(calories, mealsSnap.size, waterMl, profile)) {
      hits += 1;
    } else {
      break;
    }
  }

  return hits;
}
