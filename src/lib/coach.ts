import type { MealSlot, UserProfile } from '../types/models';

export interface MacroTotals {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MealSuggestion {
  name: string;
  slot: MealSlot;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  reason: string;
}

const SUGGESTION_BANK: Omit<MealSuggestion, 'slot' | 'reason'>[] = [
  {
    name: 'Grilled Chicken & Quinoa Bowl',
    calories: 520,
    proteinG: 46,
    carbsG: 48,
    fatG: 14,
  },
  {
    name: 'Greek Yogurt, Berries & Chia',
    calories: 280,
    proteinG: 24,
    carbsG: 28,
    fatG: 7,
  },
  {
    name: 'Salmon, Avocado & Brown Rice',
    calories: 610,
    proteinG: 40,
    carbsG: 50,
    fatG: 24,
  },
  {
    name: 'Egg White & Spinach Omelette + Toast',
    calories: 340,
    proteinG: 32,
    carbsG: 30,
    fatG: 8,
  },
  {
    name: 'Tuna Avocado Wrap',
    calories: 410,
    proteinG: 36,
    carbsG: 32,
    fatG: 14,
  },
  {
    name: 'Whey Shake & Banana',
    calories: 250,
    proteinG: 28,
    carbsG: 30,
    fatG: 3,
  },
];

export function inferCurrentSlot(hour: number = new Date().getHours()): MealSlot {
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}

export function getMealSuggestions(
  totals: MacroTotals,
  profile: UserProfile
): MealSuggestion[] {
  const remainingCalories = Math.max(0, profile.caloriesGoal - totals.calories);
  const remainingProtein = Math.max(0, profile.proteinGoalG - totals.proteinG);
  const slot = inferCurrentSlot();

  return SUGGESTION_BANK.map((item) => {
    const fitsBudget = item.calories <= remainingCalories + 120;
    const proteinRatio = item.proteinG / Math.max(1, item.calories / 100);
    const score =
      (fitsBudget ? 100 : -50) +
      (remainingProtein > 35 ? proteinRatio * 10 : 0) -
      Math.abs(item.calories - Math.min(remainingCalories, 500)) * 0.08;

    const reason =
      remainingCalories < 200
        ? 'Light option near daily calorie target'
        : remainingProtein >= 40
          ? `High protein (${item.proteinG}g) to close your ${Math.round(remainingProtein)}g gap`
          : `Fits your ${Math.round(remainingCalories)} kcal remaining budget`;

    return { ...item, slot, reason, score };
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score: _score, ...rest }) => rest);
}
