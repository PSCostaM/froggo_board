import type { MealSlot, UserProfile } from '../types/models';

export const MEAL_COACH_SCHEDULE_LABEL = '7:30 AM · 12:00 PM · 5:30 PM';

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

interface BankItem extends Omit<MealSuggestion, 'slot' | 'reason'> {
  slots: MealSlot[];
}

const SUGGESTION_BANK: BankItem[] = [
  // Breakfast
  {
    name: 'Egg White & Spinach Omelette + Toast',
    calories: 340,
    proteinG: 32,
    carbsG: 30,
    fatG: 8,
    slots: ['breakfast'],
  },
  {
    name: 'Protein Oats, Banana & Peanut Butter',
    calories: 430,
    proteinG: 30,
    carbsG: 52,
    fatG: 12,
    slots: ['breakfast'],
  },
  {
    name: 'Greek Yogurt, Berries & Chia',
    calories: 280,
    proteinG: 24,
    carbsG: 28,
    fatG: 7,
    slots: ['breakfast', 'snack'],
  },
  // Lunch
  {
    name: 'Grilled Chicken & Quinoa Bowl',
    calories: 520,
    proteinG: 46,
    carbsG: 48,
    fatG: 14,
    slots: ['lunch'],
  },
  {
    name: 'Peruvian Ceviche & Sweet Potato',
    calories: 460,
    proteinG: 42,
    carbsG: 46,
    fatG: 10,
    slots: ['lunch'],
  },
  {
    name: 'Tuna Avocado Wrap',
    calories: 410,
    proteinG: 36,
    carbsG: 32,
    fatG: 14,
    slots: ['lunch'],
  },
  // Dinner
  {
    name: 'Salmon, Avocado & Brown Rice',
    calories: 610,
    proteinG: 40,
    carbsG: 50,
    fatG: 24,
    slots: ['dinner'],
  },
  {
    name: 'Baked White Fish, Veggies & Quinoa',
    calories: 470,
    proteinG: 42,
    carbsG: 40,
    fatG: 13,
    slots: ['dinner'],
  },
  {
    name: 'Grilled Chicken Salad & Olive Oil',
    calories: 420,
    proteinG: 45,
    carbsG: 18,
    fatG: 18,
    slots: ['dinner'],
  },
  // Snack
  {
    name: 'Whey Shake & Banana',
    calories: 250,
    proteinG: 28,
    carbsG: 30,
    fatG: 3,
    slots: ['snack'],
  },
  {
    name: 'Cottage Cheese, Berries & Almonds',
    calories: 260,
    proteinG: 25,
    carbsG: 16,
    fatG: 10,
    slots: ['snack'],
  },
];

export function inferCurrentSlot(
  hour: number = new Date().getHours()
): MealSlot {
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 22) return 'dinner';
  return 'snack';
}

export function inferUpcomingMealSlot(
  loggedSlots: MealSlot[] = [],
  now: Date = new Date()
): MealSlot {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const logged = new Set(loggedSlots);

  if (minutes < 10 * 60 + 30) {
    if (!logged.has('breakfast')) return 'breakfast';
    if (!logged.has('lunch')) return 'lunch';
    return 'snack';
  }
  if (minutes < 15 * 60 + 30) {
    if (!logged.has('lunch')) return 'lunch';
    if (!logged.has('dinner')) return 'dinner';
    return 'snack';
  }
  if (minutes < 21 * 60 + 30) {
    if (!logged.has('dinner')) return 'dinner';
    return 'snack';
  }
  return 'snack';
}

export function getMealSuggestions(
  totals: MacroTotals,
  profile: UserProfile,
  targetSlot?: MealSlot
): MealSuggestion[] {
  const remainingCalories = Math.max(0, profile.caloriesGoal - totals.calories);
  const remainingProtein = Math.max(0, profile.proteinGoalG - totals.proteinG);
  const slot = targetSlot ?? inferCurrentSlot();

  const matching = SUGGESTION_BANK.filter((item) => item.slots.includes(slot));
  const pool = matching.length > 0 ? matching : SUGGESTION_BANK;

  return pool
    .map(({ slots: _slots, ...item }) => {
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
