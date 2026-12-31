import type { PenaltyEntry, UserProfile } from '../types/models';
import type { DailyNutritionSnapshot } from './trends';

export type StreakDayState =
  | 'hit'
  | 'in_progress'
  | 'missed_calories'
  | 'missed';

export interface StreakDayPoint {
  dateKey: string;
  state: StreakDayState;
  calories: number;
  waterMl: number;
  mealCount: number;
  isToday: boolean;
}

export interface GoalStreakSummary {
  currentStreak: number;
  todayStatus: 'completed' | 'in_progress' | 'missed';
  days: StreakDayPoint[];
  todayHasMeals: boolean;
  todayCaloriesOk: boolean;
  todayWaterOk: boolean;
  waterRemainingMl: number;
  allPastDaysHit: boolean;
}

export interface MonthlyPenaltySummary {
  totalLockedPen: number;
  pendingTotalPen: number;
  settledTotalPen: number;
  pendingCount: number;
  settledCount: number;
  effectiveBudgetPen: number;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isCompletedStreakDay(
  calories: number,
  mealCount: number,
  waterMl: number,
  profile: UserProfile
): boolean {
  return (
    mealCount > 0 &&
    calories <= profile.caloriesGoal &&
    waterMl >= profile.waterGoalMl
  );
}

export function computeGoalStreak(
  recentDateKeys: string[],
  todayKey: string,
  snapshotsByDate: Record<string, DailyNutritionSnapshot>,
  profile: UserProfile,
  olderConsecutiveHits = 0
): GoalStreakSummary {
  const days: StreakDayPoint[] = recentDateKeys.map((dateKey) => {
    const snap = snapshotsByDate[dateKey];
    const meals = snap?.meals ?? [];
    const waterMl = snap?.waterMl ?? 0;
    const calories = meals.reduce((sum, m) => sum + m.calories, 0);
    const mealCount = meals.length;
    const isToday = dateKey === todayKey;

    let state: StreakDayState;
    if (isCompletedStreakDay(calories, mealCount, waterMl, profile)) {
      state = 'hit';
    } else if (calories > profile.caloriesGoal) {
      state = 'missed_calories';
    } else if (isToday) {
      state = 'in_progress';
    } else {
      state = 'missed';
    }

    return {
      dateKey,
      state,
      calories,
      waterMl,
      mealCount,
      isToday,
    };
  });

  const todayIdx = days.findIndex((d) => d.isToday);
  const pastEndIdx = todayIdx >= 0 ? todayIdx - 1 : days.length - 1;

  let pastConsecutive = 0;
  for (let i = pastEndIdx; i >= 0; i -= 1) {
    if (days[i].state === 'hit') {
      pastConsecutive += 1;
    } else {
      break;
    }
  }

  const pastWindowSize = pastEndIdx + 1;
  const allPastDaysHit = pastWindowSize > 0 && pastConsecutive === pastWindowSize;
  const carriedStreak =
    pastConsecutive + (allPastDaysHit ? Math.max(0, olderConsecutiveHits) : 0);

  const todayPoint = todayIdx >= 0 ? days[todayIdx] : undefined;
  const todayHasMeals = (todayPoint?.mealCount ?? 0) > 0;
  const todayCaloriesOk = (todayPoint?.calories ?? 0) <= profile.caloriesGoal;
  const todayWaterOk = (todayPoint?.waterMl ?? 0) >= profile.waterGoalMl;
  const waterRemainingMl = Math.max(
    0,
    profile.waterGoalMl - (todayPoint?.waterMl ?? 0)
  );

  let currentStreak: number;
  let todayStatus: 'completed' | 'in_progress' | 'missed';

  if (todayPoint?.state === 'hit') {
    currentStreak = carriedStreak + 1;
    todayStatus = 'completed';
  } else if (todayPoint?.state === 'missed_calories') {
    currentStreak = 0;
    todayStatus = 'missed';
  } else {
    currentStreak = carriedStreak;
    todayStatus = 'in_progress';
  }

  return {
    currentStreak,
    todayStatus,
    days,
    todayHasMeals,
    todayCaloriesOk,
    todayWaterOk,
    waterRemainingMl,
    allPastDaysHit,
  };
}

export function computeMonthlyPenaltySummary(
  penalties: PenaltyEntry[],
  monthlyBudgetPen: number
): MonthlyPenaltySummary {
  let pendingTotalPen = 0;
  let settledTotalPen = 0;
  let pendingCount = 0;
  let settledCount = 0;

  for (const p of penalties) {
    if (p.currency !== 'PEN') continue;
    if (p.status === 'settled') {
      settledTotalPen = roundMoney(settledTotalPen + p.amount);
      settledCount += 1;
    } else {
      pendingTotalPen = roundMoney(pendingTotalPen + p.amount);
      pendingCount += 1;
    }
  }

  const totalLockedPen = roundMoney(pendingTotalPen + settledTotalPen);
  const effectiveBudgetPen = Math.max(
    0,
    roundMoney(monthlyBudgetPen - totalLockedPen)
  );

  return {
    totalLockedPen,
    pendingTotalPen,
    settledTotalPen,
    pendingCount,
    settledCount,
    effectiveBudgetPen,
  };
}
