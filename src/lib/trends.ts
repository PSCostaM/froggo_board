import { getDayOfMonth, getDaysInMonth } from './date';
import type {
  Currency,
  ExpenseCategory,
  ExpenseEntry,
  MealEntry,
  UserProfile,
} from '../types/models';

export interface DailyNutritionSnapshot {
  dateKey: string;
  waterMl: number;
  meals: MealEntry[];
}

export interface DailyNutritionPoint {
  dateKey: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  mealCount: number;
  hitCalorieGoal: boolean;
  hitProteinGoal: boolean;
  hitWaterGoal: boolean;
}

export interface NutritionTrends {
  days: DailyNutritionPoint[];
  loggedDays: number;
  avgCalories: number;
  avgProteinG: number;
  avgCarbsG: number;
  avgFatG: number;
  avgWaterMl: number;
  calorieGoalDays: number;
  proteinGoalDays: number;
  waterGoalDays: number;
}

export interface DailySpendPoint {
  dateKey: string;
  pen: number;
  usd: number;
  penCount: number;
  usdCount: number;
}

export interface CategorySpendItem {
  category: ExpenseCategory;
  total: number;
  sharePct: number;
}

export interface SpendingTrends {
  days: DailySpendPoint[];
  totalPen: number;
  totalUsd: number;
  dailyAvgPen: number;
  dailyAvgUsd: number;
  categoriesPen: CategorySpendItem[];
  categoriesUsd: CategorySpendItem[];
}

export interface CurrencyPace {
  currency: Currency;
  spent: number;
  budget: number;
  dailyAvg: number;
  projected: number;
  elapsedDays: number;
  daysInMonth: number;
  overBudget: boolean;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeNutritionTrends(
  dateKeys: string[],
  snapshotsByDate: Record<string, DailyNutritionSnapshot>,
  profile: UserProfile
): NutritionTrends {
  const days: DailyNutritionPoint[] = dateKeys.map((dateKey) => {
    const snap = snapshotsByDate[dateKey];
    const meals = snap?.meals ?? [];
    const waterMl = snap?.waterMl ?? 0;

    const totals = meals.reduce(
      (acc, meal) => ({
        calories: acc.calories + meal.calories,
        proteinG: acc.proteinG + meal.proteinG,
        carbsG: acc.carbsG + meal.carbsG,
        fatG: acc.fatG + meal.fatG,
      }),
      { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
    );

    const mealCount = meals.length;
    return {
      dateKey,
      ...totals,
      waterMl,
      mealCount,
      hitCalorieGoal: mealCount > 0 && totals.calories <= profile.caloriesGoal,
      hitProteinGoal: mealCount > 0 && totals.proteinG >= profile.proteinGoalG,
      hitWaterGoal: waterMl >= profile.waterGoalMl,
    };
  });

  const logged = days.filter((d) => d.mealCount > 0);
  const loggedDays = logged.length;
  const waterLogged = days.filter((d) => d.waterMl > 0);

  const sumCalories = logged.reduce((sum, d) => sum + d.calories, 0);
  const sumProtein = logged.reduce((sum, d) => sum + d.proteinG, 0);
  const sumCarbs = logged.reduce((sum, d) => sum + d.carbsG, 0);
  const sumFat = logged.reduce((sum, d) => sum + d.fatG, 0);
  const sumWater = waterLogged.reduce((sum, d) => sum + d.waterMl, 0);

  return {
    days,
    loggedDays,
    avgCalories: loggedDays > 0 ? Math.round(sumCalories / loggedDays) : 0,
    avgProteinG: loggedDays > 0 ? Math.round(sumProtein / loggedDays) : 0,
    avgCarbsG: loggedDays > 0 ? Math.round(sumCarbs / loggedDays) : 0,
    avgFatG: loggedDays > 0 ? Math.round(sumFat / loggedDays) : 0,
    avgWaterMl:
      waterLogged.length > 0 ? Math.round(sumWater / waterLogged.length) : 0,
    calorieGoalDays: days.filter((d) => d.hitCalorieGoal).length,
    proteinGoalDays: days.filter((d) => d.hitProteinGoal).length,
    waterGoalDays: days.filter((d) => d.hitWaterGoal).length,
  };
}

function buildCategoryTotals(
  expenses: ExpenseEntry[],
  currency: Currency,
  currencyTotal: number
): CategorySpendItem[] {
  const map = new Map<ExpenseCategory, number>();
  for (const expense of expenses) {
    if (expense.currency !== currency) continue;
    map.set(expense.category, roundMoney((map.get(expense.category) ?? 0) + expense.amount));
  }

  return Array.from(map.entries())
    .map(([category, total]) => ({
      category,
      total,
      sharePct:
        currencyTotal > 0 ? Math.round((total / currencyTotal) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);
}

export function computeSpendingTrends(
  dateKeys: string[],
  recentExpenses: ExpenseEntry[]
): SpendingTrends {
  const allowedDates = new Set(dateKeys);
  const inWindow = recentExpenses.filter((e) => allowedDates.has(e.date));

  const dayMap = new Map<string, DailySpendPoint>();
  for (const dateKey of dateKeys) {
    dayMap.set(dateKey, {
      dateKey,
      pen: 0,
      usd: 0,
      penCount: 0,
      usdCount: 0,
    });
  }

  let totalPen = 0;
  let totalUsd = 0;

  for (const expense of inWindow) {
    const bucket = dayMap.get(expense.date);
    if (!bucket) continue;
    if (expense.currency === 'PEN') {
      bucket.pen = roundMoney(bucket.pen + expense.amount);
      bucket.penCount += 1;
      totalPen = roundMoney(totalPen + expense.amount);
    } else if (expense.currency === 'USD') {
      bucket.usd = roundMoney(bucket.usd + expense.amount);
      bucket.usdCount += 1;
      totalUsd = roundMoney(totalUsd + expense.amount);
    }
  }

  const dayCount = Math.max(1, dateKeys.length);

  return {
    days: dateKeys.map((k) => dayMap.get(k)!),
    totalPen,
    totalUsd,
    dailyAvgPen: roundMoney(totalPen / dayCount),
    dailyAvgUsd: roundMoney(totalUsd / dayCount),
    categoriesPen: buildCategoryTotals(inWindow, 'PEN', totalPen),
    categoriesUsd: buildCategoryTotals(inWindow, 'USD', totalUsd),
  };
}

export function computeMonthlyPace(
  monthKey: string,
  todayKey: string,
  monthExpenses: ExpenseEntry[],
  profile: UserProfile
): { pen: CurrencyPace; usd: CurrencyPace } {
  const daysInMonth = getDaysInMonth(monthKey);
  const elapsedDays = Math.min(daysInMonth, getDayOfMonth(todayKey));

  let spentPen = 0;
  let spentUsd = 0;
  for (const expense of monthExpenses) {
    if (expense.currency === 'PEN') spentPen = roundMoney(spentPen + expense.amount);
    if (expense.currency === 'USD') spentUsd = roundMoney(spentUsd + expense.amount);
  }

  const build = (
    currency: Currency,
    spent: number,
    budget: number
  ): CurrencyPace => {
    const dailyAvg = roundMoney(spent / Math.max(1, elapsedDays));
    const projected = roundMoney(dailyAvg * daysInMonth);
    return {
      currency,
      spent,
      budget,
      dailyAvg,
      projected,
      elapsedDays,
      daysInMonth,
      overBudget: budget > 0 && projected > budget,
    };
  };

  return {
    pen: build('PEN', spentPen, profile.monthlyBudgetPen),
    usd: build('USD', spentUsd, profile.monthlyBudgetUsd),
  };
}
