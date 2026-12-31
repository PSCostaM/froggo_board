export type Currency = 'PEN' | 'USD';

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type MealSource = 'manual' | 'antigravity-chat' | 'automation';

export type ExpenseCategory =
  | 'food'
  | 'transport'
  | 'groceries'
  | 'bills'
  | 'health'
  | 'shopping'
  | 'other';

export type ExpenseSource = 'manual' | 'gmail-auto';

export type PushPlatform = 'ios-pwa' | 'desktop' | 'mobile-web';

export type PenaltyStatus = 'pending' | 'settled';

export interface PenaltyEntry {
  date: string;
  monthKey: string;
  amount: number;
  currency: 'PEN';
  destination: string;
  overCalories: number;
  caloriesConsumed: number;
  caloriesGoal: number;
  status: PenaltyStatus;
  createdAt: string;
  settledAt?: string;
}

export interface NotificationSettings {
  enabled: boolean;
  mealReminders: boolean;
  waterReminders: boolean;
  leadMinutesBeforeCoach: number;
  updatedAt: string;
}

export interface PushDevice {
  id: string;
  token: string;
  label: string;
  platform: PushPlatform;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  caloriesGoal: number;
  proteinGoalG: number;
  carbsGoalG: number;
  fatGoalG: number;
  waterGoalMl: number;
  defaultCurrency: Currency;
  monthlyBudgetPen: number;
  monthlyBudgetUsd: number;
  penaltyAmountPen: number;
  penaltyDestination: string;
  updatedAt: string;
}

export interface WorkoutSummary {
  name: string;
  durationMin: number;
  caloriesKcal?: number;
}

export interface DailyHealthMetrics {
  steps?: number;
  caloriesBurned?: number;
  activeCalories?: number;
  activeZoneMinutes?: number;
  sleepMinutes?: number;
  restingHeartRateBpm?: number;
  hrvMs?: number;
  workouts?: WorkoutSummary[];
  source?: 'google-health' | 'manual';
  syncedAt: string;
}

export interface DaySummary {
  date: string;
  waterMl: number;
  coachNote?: string;
  coachUpdatedAt?: string;
  health?: DailyHealthMetrics;
  updatedAt: string;
}

export interface MealItem {
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MealEntry {
  id: string;
  name: string;
  slot: MealSlot;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  items?: MealItem[];
  source: MealSource;
  createdAt: string;
}

export interface FavoriteFood {
  id: string;
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  createdAt: string;
}

export interface ExpenseEntry {
  id: string;
  monthKey: string;
  date: string;
  merchant: string;
  category: ExpenseCategory;
  amount: number;
  currency: Currency;
  notes?: string;
  source: ExpenseSource;
  sourceMessageId?: string;
  createdAt: string;
}

export const DEFAULT_PROFILE: UserProfile = {
  caloriesGoal: 2100,
  proteinGoalG: 150,
  carbsGoalG: 220,
  fatGoalG: 70,
  waterGoalMl: 2500,
  defaultCurrency: 'PEN',
  monthlyBudgetPen: 2500,
  monthlyBudgetUsd: 500,
  penaltyAmountPen: 25,
  penaltyDestination: 'Interbank Alcancía',
  updatedAt: new Date(0).toISOString(),
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: false,
  mealReminders: true,
  waterReminders: true,
  leadMinutesBeforeCoach: 60,
  updatedAt: new Date(0).toISOString(),
};

export const MEAL_SLOTS: { id: MealSlot; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snack' },
];

export const EXPENSE_CATEGORIES: { id: ExpenseCategory; label: string }[] = [
  { id: 'food', label: 'Food & Dining' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'transport', label: 'Transport' },
  { id: 'bills', label: 'Bills & Subscriptions' },
  { id: 'health', label: 'Health' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'other', label: 'Other' },
];
