import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Check,
  Droplets,
  Dumbbell,
  Flame,
  Footprints,
  Heart,
  Image as ImageIcon,
  Loader2,
  Lock,
  Minus,
  Moon,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import {
  getMealSuggestions,
  inferCurrentSlot,
  inferUpcomingMealSlot,
  MEAL_COACH_SCHEDULE_LABEL,
} from '../lib/coach';
import {
  formatCurrency,
  formatDisplayDate,
  formatShortWeekday,
} from '../lib/date';
import type { GoalStreakSummary } from '../lib/commitment';
import { formatSleepDuration } from '../lib/trends';
import { analyzeMealPhoto, analyzeMealText } from '../lib/vision';
import {
  MEAL_SLOTS,
  type DaySummary,
  type FavoriteFood,
  type MealEntry,
  type MealItem,
  type MealSlot,
  type PenaltyEntry,
  type UserProfile,
} from '../types/models';
import type { AddMealInput } from '../lib/repository';

interface CaloriesViewProps {
  dateKey: string;
  profile: UserProfile;
  summary: DaySummary;
  meals: MealEntry[];
  favorites: FavoriteFood[];
  streak: GoalStreakSummary;
  todayPenalty?: PenaltyEntry;
  onAddMeal: (input: AddMealInput) => Promise<void>;
  onDeleteMeal: (mealId: string) => Promise<void>;
  onAddFavorite: (item: MealItem) => Promise<void>;
  onDeleteFavorite: (favoriteId: string) => Promise<void>;
  onUpdateWater: (nextMl: number) => Promise<void>;
  onSettleTodayPenalty: () => Promise<void>;
}

interface PlateDraft {
  id: string;
  name: string;
  portion: number;
  baseCalories: number;
  baseProteinG: number;
  baseCarbsG: number;
  baseFatG: number;
  calories: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
}

const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

function createEmptyPlate(): PlateDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    portion: 1,
    baseCalories: 0,
    baseProteinG: 0,
    baseCarbsG: 0,
    baseFatG: 0,
    calories: '',
    proteinG: '',
    carbsG: '',
    fatG: '',
  };
}

function createPlateFromItem(item: MealItem): PlateDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: item.name,
    portion: 1,
    baseCalories: item.calories,
    baseProteinG: item.proteinG,
    baseCarbsG: item.carbsG,
    baseFatG: item.fatG,
    calories: String(item.calories),
    proteinG: String(item.proteinG),
    carbsG: String(item.carbsG),
    fatG: String(item.fatG),
  };
}

function formatPortionLabel(portion: number): string {
  return Number.isInteger(portion) ? `${portion}x` : `${portion.toFixed(1)}x`;
}

function formatCoachUpdatedTime(iso?: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function CaloriesView({
  dateKey,
  profile,
  summary,
  meals,
  favorites,
  streak,
  todayPenalty,
  onAddMeal,
  onDeleteMeal,
  onAddFavorite,
  onDeleteFavorite,
  onUpdateWater,
  onSettleTodayPenalty,
}: CaloriesViewProps) {
  const [showModal, setShowModal] = useState(false);
  const [settlingPenalty, setSettlingPenalty] = useState(false);
  const [mealTitle, setMealTitle] = useState('');
  const [slot, setSlot] = useState<MealSlot>(inferCurrentSlot());
  const [plates, setPlates] = useState<PlateDraft[]>([createEmptyPlate()]);
  const [mealTextPrompt, setMealTextPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [analyzingText, setAnalyzingText] = useState(false);
  const [photoStatus, setPhotoStatus] = useState('Analyzing plates with Gemini...');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoPreviewFailed, setPhotoPreviewFailed] = useState(false);
  const [photoFileName, setPhotoFileName] = useState<string | null>(null);
  const [mealSource, setMealSource] = useState<'manual' | 'automation'>('manual');
  const [formError, setFormError] = useState<string | null>(null);
  const [favSavedIds, setFavSavedIds] = useState<Record<string, boolean>>({});
  const [selectedCoachSlot, setSelectedCoachSlot] = useState<MealSlot | null>(
    null
  );
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const libraryInputRef = useRef<HTMLInputElement | null>(null);

  const isAnalyzing = analyzingPhoto || analyzingText;

  const totals = useMemo(
    () =>
      meals.reduce(
        (acc, meal) => ({
          calories: acc.calories + meal.calories,
          proteinG: acc.proteinG + meal.proteinG,
          carbsG: acc.carbsG + meal.carbsG,
          fatG: acc.fatG + meal.fatG,
        }),
        { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
      ),
    [meals]
  );

  const draftTotals = useMemo(
    () =>
      plates.reduce(
        (acc, p) => ({
          calories: acc.calories + (Number(p.calories) || 0),
          proteinG: acc.proteinG + (Number(p.proteinG) || 0),
          carbsG: acc.carbsG + (Number(p.carbsG) || 0),
          fatG: acc.fatG + (Number(p.fatG) || 0),
        }),
        { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
      ),
    [plates]
  );

  const upcomingCoachSlot = useMemo(
    () => inferUpcomingMealSlot(meals.map((m) => m.slot)),
    [meals]
  );
  const activeCoachSlot = selectedCoachSlot ?? upcomingCoachSlot;
  const coachUpdatedLabel = formatCoachUpdatedTime(summary.coachUpdatedAt);

  const suggestions = useMemo(
    () => getMealSuggestions(totals, profile, activeCoachSlot),
    [totals, profile, activeCoachSlot]
  );

  const caloriePct = Math.min(
    100,
    (totals.calories / Math.max(1, profile.caloriesGoal)) * 100
  );
  const remainingCalories = profile.caloriesGoal - totals.calories;
  const overBudget = remainingCalories < 0;

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (caloriePct / 100) * circumference;

  const waterPct = Math.min(
    100,
    (summary.waterMl / Math.max(1, profile.waterGoalMl)) * 100
  );

  const showCommitmentAlert =
    (overBudget && profile.penaltyAmountPen > 0) || Boolean(todayPenalty);
  const isPenaltySettled = todayPenalty?.status === 'settled';
  const penaltyAmount = todayPenalty?.amount ?? profile.penaltyAmountPen;
  const penaltyDestination =
    todayPenalty?.destination ?? profile.penaltyDestination;
  const penaltyOverCalories = overBudget
    ? Math.abs(remainingCalories)
    : (todayPenalty?.overCalories ?? 0);

  async function handleSettleTodayPenalty() {
    if (settlingPenalty || isPenaltySettled) return;
    setSettlingPenalty(true);
    try {
      await onSettleTodayPenalty();
    } finally {
      setSettlingPenalty(false);
    }
  }

  const streakHint =
    streak.todayStatus === 'completed'
      ? 'Calories & water goals met today'
      : streak.todayStatus === 'missed'
        ? 'Over calories today · reset to 0'
        : !streak.todayHasMeals && !streak.todayWaterOk
          ? `Log a meal + ${streak.waterRemainingMl} ml water left`
          : !streak.todayWaterOk
            ? `${streak.waterRemainingMl} ml water left to extend`
            : `Water met · log a meal under ${profile.caloriesGoal} kcal`;

  function resetModalState() {
    setSlot(inferCurrentSlot());
    setMealTitle('');
    setMealTextPrompt('');
    setPlates([createEmptyPlate()]);
    setFormError(null);
    setFavSavedIds({});
    setMealSource('manual');
    setAnalyzingPhoto(false);
    setAnalyzingText(false);
    setPhotoPreviewFailed(false);
    setPhotoFileName(null);
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
      setPhotoPreviewUrl(null);
    }
  }

  function openModal() {
    resetModalState();
    setShowModal(true);
  }

  function openPhotoModal() {
    resetModalState();
    setShowModal(true);
    setTimeout(() => {
      cameraInputRef.current?.click();
    }, 50);
  }

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setPhotoPreviewUrl(nextUrl);
    setPhotoPreviewFailed(false);
    setPhotoFileName(file.name);
    setFormError(null);
    setAnalyzingPhoto(true);

    try {
      const result = await analyzeMealPhoto(file, slot, {
        onPreviewReady: (convertedBlob) => {
          const convertedUrl = URL.createObjectURL(convertedBlob);
          setPhotoPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return convertedUrl;
          });
          setPhotoPreviewFailed(false);
        },
        onStatus: (statusMsg) => setPhotoStatus(statusMsg),
      });
      if (result.title) {
        setMealTitle(result.title);
      }
      setPlates(result.items.map(createPlateFromItem));
      setMealSource('automation');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to analyze meal photo.'
      );
    } finally {
      setAnalyzingPhoto(false);
    }
  }

  async function handleAnalyzeText() {
    if (!mealTextPrompt.trim()) {
      setFormError('Type what you ate (e.g. "2 breads, 2 eggs, and 1 coffee").');
      return;
    }
    setFormError(null);
    setAnalyzingText(true);
    try {
      const result = await analyzeMealText(mealTextPrompt, slot);
      if (result.title && !mealTitle.trim()) {
        setMealTitle(result.title);
      }
      setPlates(result.items.map(createPlateFromItem));
      setMealSource('automation');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to analyze meal text.'
      );
    } finally {
      setAnalyzingText(false);
    }
  }

  function updatePlateField(
    idx: number,
    field: 'name' | 'calories' | 'proteinG' | 'carbsG' | 'fatG',
    value: string
  ) {
    setPlates((prev) =>
      prev.map((plate, i) => {
        if (i !== idx) return plate;
        if (field === 'name') return { ...plate, name: value };
        const numeric = Number(value) || 0;
        const safePortion = plate.portion > 0 ? plate.portion : 1;
        const baseVal = numeric / safePortion;
        const baseField =
          field === 'calories'
            ? 'baseCalories'
            : field === 'proteinG'
              ? 'baseProteinG'
              : field === 'carbsG'
                ? 'baseCarbsG'
                : 'baseFatG';
        return {
          ...plate,
          [field]: value,
          [baseField]: baseVal,
        };
      })
    );
  }

  function adjustPlatePortion(idx: number, direction: 'inc' | 'dec') {
    setPlates((prev) =>
      prev.map((plate, i) => {
        if (i !== idx) return plate;
        let nextPortion = plate.portion;
        if (direction === 'inc') {
          nextPortion = plate.portion < 1 ? 1 : Math.min(20, plate.portion + 1);
        } else {
          nextPortion = plate.portion > 1 ? plate.portion - 1 : 0.5;
        }
        if (nextPortion === plate.portion) return plate;

        const baseCal =
          plate.baseCalories || (Number(plate.calories) || 0) / plate.portion;
        const basePro =
          plate.baseProteinG || (Number(plate.proteinG) || 0) / plate.portion;
        const baseCarbs =
          plate.baseCarbsG || (Number(plate.carbsG) || 0) / plate.portion;
        const baseFat =
          plate.baseFatG || (Number(plate.fatG) || 0) / plate.portion;

        return {
          ...plate,
          portion: nextPortion,
          baseCalories: baseCal,
          baseProteinG: basePro,
          baseCarbsG: baseCarbs,
          baseFatG: baseFat,
          calories: String(Math.round(baseCal * nextPortion)),
          proteinG: String(Math.round(basePro * nextPortion)),
          carbsG: String(Math.round(baseCarbs * nextPortion)),
          fatG: String(Math.round(baseFat * nextPortion)),
        };
      })
    );
  }

  function addPlateRow() {
    if (plates.length >= 20) return;
    setPlates((prev) => [...prev, createEmptyPlate()]);
  }

  function removePlateRow(idx: number) {
    if (plates.length <= 1) return;
    setPlates((prev) => prev.filter((_, i) => i !== idx));
  }

  function applyFavorite(fav: FavoriteFood) {
    const nextRow = createPlateFromItem({
      name: fav.name,
      calories: fav.calories,
      proteinG: fav.proteinG,
      carbsG: fav.carbsG,
      fatG: fav.fatG,
    });

    setPlates((prev) => {
      if (
        prev.length === 1 &&
        !prev[0].name.trim() &&
        !prev[0].calories.trim()
      ) {
        return [nextRow];
      }
      if (prev.length >= 20) return prev;
      return [...prev, nextRow];
    });
  }

  async function handleSavePlateFavorite(idx: number) {
    setFormError(null);
    const p = plates[idx];
    const name = p.name.trim();
    const calories = Number(p.calories);
    if (!name) {
      setFormError('Enter a plate name before saving to favorites.');
      return;
    }
    if (!Number.isFinite(calories) || calories < 0 || calories > 5000) {
      setFormError('Enter valid calories (0–5000) before saving to favorites.');
      return;
    }
    try {
      await onAddFavorite({
        name,
        calories,
        proteinG: Number(p.proteinG || 0),
        carbsG: Number(p.carbsG || 0),
        fatG: Number(p.fatG || 0),
      });
      setFavSavedIds((prev) => ({ ...prev, [p.id]: true }));
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save favorite.'
      );
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const parsedItems: MealItem[] = [];
    for (let i = 0; i < plates.length; i += 1) {
      const row = plates[i];
      const rawName = row.name.trim();
      const cal = Number(row.calories);
      const pro = Number(row.proteinG || 0);
      const carb = Number(row.carbsG || 0);
      const fat = Number(row.fatG || 0);

      if (!rawName) {
        setFormError(`Enter a name for plate #${i + 1}.`);
        return;
      }
      if (!Number.isFinite(cal) || cal < 0 || cal > 5000) {
        setFormError(
          `Calories for plate #${i + 1} must be between 0 and 5000.`
        );
        return;
      }
      const portionTag =
        row.portion !== 1 ? ` (${formatPortionLabel(row.portion)})` : '';
      const finalName = `${rawName}${portionTag}`.slice(0, 120);

      parsedItems.push({
        name: finalName,
        calories: cal,
        proteinG: Number.isFinite(pro) ? pro : 0,
        carbsG: Number.isFinite(carb) ? carb : 0,
        fatG: Number.isFinite(fat) ? fat : 0,
      });
    }

    const combined = parsedItems.reduce(
      (acc, item) => ({
        calories: acc.calories + item.calories,
        proteinG: acc.proteinG + item.proteinG,
        carbsG: acc.carbsG + item.carbsG,
        fatG: acc.fatG + item.fatG,
      }),
      { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
    );

    if (combined.calories > 5000) {
      setFormError('Combined meal calories cannot exceed 5000.');
      return;
    }

    setSubmitting(true);
    try {
      const resolvedName =
        mealTitle.trim() ||
        (parsedItems.length === 1 ? parsedItems[0].name : undefined);
      await onAddMeal({
        name: resolvedName,
        slot,
        calories: combined.calories,
        proteinG: combined.proteinG,
        carbsG: combined.carbsG,
        fatG: combined.fatG,
        items: parsedItems.length > 1 ? parsedItems : undefined,
        source: mealSource,
      });
      setShowModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to log meal.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header strip */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider text-neutral-400">
            Today
          </p>
          <h2 className="text-lg font-semibold text-neutral-100">
            {formatDisplayDate(dateKey)}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openPhotoModal}
            data-testid="open-photo-meal"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-sm font-semibold text-emerald-300 active:scale-[0.98] hover:bg-emerald-500/25 transition"
          >
            <Camera className="h-4 w-4" />
            Photo
          </button>
          <button
            type="button"
            onClick={openModal}
            data-testid="open-add-meal"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-neutral-950 shadow-sm active:scale-[0.98] hover:bg-emerald-400 transition"
          >
            <Plus className="h-4 w-4" />
            Log Meal
          </button>
        </div>
      </div>

      {/* Goal Streak & Pledge */}
      <section
        data-testid="streak-card"
        className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame
              className={`h-4 w-4 ${
                streak.todayStatus === 'missed'
                  ? 'text-rose-400'
                  : 'text-emerald-400'
              }`}
            />
            <h3 className="text-sm font-semibold text-neutral-100">
              Goal Streak &amp; Pledge
            </h3>
          </div>
          <span
            data-testid="streak-status-badge"
            className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
              streak.todayStatus === 'completed'
                ? 'bg-emerald-500/15 text-emerald-300'
                : streak.todayStatus === 'missed'
                  ? 'bg-rose-500/15 text-rose-300'
                  : 'bg-neutral-800 text-neutral-300'
            }`}
          >
            {streak.todayStatus === 'completed'
              ? 'Today Done'
              : streak.todayStatus === 'missed'
                ? 'Streak Reset'
                : 'In Progress'}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <p
            data-testid="streak-count"
            className="text-xl font-bold tabular-nums text-neutral-50"
          >
            {streak.currentStreak}-Day Streak
          </p>
          <p className="text-[11px] text-neutral-400 text-right">
            {streakHint}
          </p>
        </div>

        <div
          data-testid="streak-dots"
          className="grid grid-cols-7 gap-1.5 pt-0.5"
        >
          {streak.days.map((day) => {
            const label = formatShortWeekday(day.dateKey).slice(0, 1);
            return (
              <div
                key={day.dateKey}
                data-testid={`streak-day-${day.dateKey}`}
                data-state={day.state}
                className="flex flex-col items-center gap-1.5"
              >
                <span
                  className={`text-[10px] font-medium ${
                    day.isToday ? 'text-emerald-400' : 'text-neutral-400'
                  }`}
                >
                  {label}
                </span>
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                    day.state === 'hit'
                      ? 'bg-emerald-500 text-neutral-950'
                      : day.state === 'missed_calories'
                        ? 'border border-rose-500/50 bg-rose-500/15 text-rose-300'
                        : day.state === 'in_progress'
                          ? 'border-2 border-emerald-400/80 bg-emerald-500/10'
                          : 'border border-neutral-800 bg-neutral-950 text-neutral-600'
                  }`}
                >
                  {day.state === 'hit' ? (
                    <Check className="h-3.5 w-3.5 stroke-[3]" />
                  ) : day.state === 'missed_calories' ? (
                    <X className="h-3.5 w-3.5 stroke-[2.5]" />
                  ) : day.state === 'in_progress' ? (
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {profile.penaltyAmountPen > 0 && (
          <div
            data-testid="streak-pledge"
            className="flex items-center gap-1.5 border-t border-neutral-800/80 pt-2.5 text-xs text-neutral-300"
          >
            <Lock className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
            <span className="tabular-nums">
              Stake: {formatCurrency(profile.penaltyAmountPen, 'PEN')} &rarr;{' '}
              {profile.penaltyDestination}
            </span>
          </div>
        )}
      </section>

      {/* Calorie Ring & Macros */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4">
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <div className="relative flex items-center justify-center shrink-0">
            <svg width="144" height="144" className="-rotate-90">
              <circle
                cx="72"
                cy="72"
                r={radius}
                fill="none"
                stroke="#262626"
                strokeWidth="12"
              />
              <circle
                cx="72"
                cy="72"
                r={radius}
                fill="none"
                stroke={overBudget ? '#fb7185' : '#10b981'}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="ring-progress"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span
                data-testid="calories-consumed"
                className="text-2xl font-bold tabular-nums text-neutral-50"
              >
                {totals.calories}
              </span>
              <span className="text-[11px] text-neutral-400">
                of {profile.caloriesGoal} kcal
              </span>
              <span
                data-testid="calories-remaining"
                className={`mt-0.5 text-[11px] font-medium ${
                  overBudget ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {overBudget
                  ? `${Math.abs(remainingCalories)} over`
                  : `${remainingCalories} left`}
              </span>
            </div>
          </div>

          <div className="w-full space-y-3">
            <MacroBar
              label="Protein"
              value={totals.proteinG}
              goal={profile.proteinGoalG}
              colorClass="bg-emerald-400"
              testId="macro-protein"
            />
            <MacroBar
              label="Carbs"
              value={totals.carbsG}
              goal={profile.carbsGoalG}
              colorClass="bg-amber-400"
              testId="macro-carbs"
            />
            <MacroBar
              label="Fat"
              value={totals.fatG}
              goal={profile.fatGoalG}
              colorClass="bg-sky-400"
              testId="macro-fat"
            />
          </div>
        </div>
      </section>

      {/* Commitment Penalty Trigger */}
      {showCommitmentAlert && (
        <section
          data-testid="commitment-alert"
          className={`rounded-2xl border p-4 space-y-3 ${
            isPenaltySettled
              ? 'border-emerald-500/35 bg-emerald-500/10'
              : 'border-rose-500/45 bg-neutral-900/95'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                isPenaltySettled
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {isPenaltySettled
                ? 'Commitment Settled'
                : 'Commitment Triggered'}
            </span>
            <span className="text-[11px] font-medium tabular-nums text-neutral-400">
              +{penaltyOverCalories} kcal over
            </span>
          </div>

          <div className="space-y-1">
            <h3 className="text-base font-bold text-neutral-50">
              {isPenaltySettled
                ? `${formatCurrency(penaltyAmount, 'PEN')} Moved to ${penaltyDestination}`
                : `Move ${formatCurrency(penaltyAmount, 'PEN')} to ${penaltyDestination}`}
            </h3>
            <p className="text-xs leading-relaxed text-neutral-300">
              {isPenaltySettled
                ? `Reallocated from your monthly PEN budget to ${penaltyDestination}.`
                : `You went ${penaltyOverCalories} kcal over today's limit. Reallocate ${formatCurrency(penaltyAmount, 'PEN')} from your monthly budget to ${penaltyDestination}.`}
            </p>
          </div>

          {overBudget && (
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              Streak reset to 0 &mdash; hit under {profile.caloriesGoal} kcal and{' '}
              {profile.waterGoalMl} ml water tomorrow to start a new run.
            </div>
          )}

          {isPenaltySettled ? (
            <div
              data-testid="penalty-settled-badge"
              className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 py-2.5 text-xs font-semibold text-emerald-300"
            >
              <Check className="h-4 w-4" />
              Settled &middot; {formatCurrency(penaltyAmount, 'PEN')} locked from
              monthly PEN budget
            </div>
          ) : (
            <button
              type="button"
              disabled={settlingPenalty}
              onClick={handleSettleTodayPenalty}
              data-testid="confirm-penalty-transfer"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-60 transition"
            >
              <Check className="h-4 w-4 stroke-[2.5]" />
              {settlingPenalty
                ? 'Confirming...'
                : `I Transferred ${formatCurrency(penaltyAmount, 'PEN')} to ${penaltyDestination}`}
            </button>
          )}
        </section>
      )}

      {/* Hydration */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Droplets className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-neutral-100">
              Hydration
            </h3>
          </div>
          <span
            data-testid="water-total"
            className="text-xs font-medium tabular-nums text-cyan-300"
          >
            {summary.waterMl} / {profile.waterGoalMl} ml
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-800">
          <div
            className="bar-fill h-full rounded-full bg-cyan-400"
            style={{ width: `${waterPct}%` }}
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateWater(summary.waterMl + 250)}
            data-testid="water-add-250"
            className="flex-1 rounded-xl border border-cyan-500/30 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition"
          >
            +250 ml
          </button>
          <button
            type="button"
            onClick={() => onUpdateWater(summary.waterMl + 500)}
            data-testid="water-add-500"
            className="flex-1 rounded-xl border border-cyan-500/30 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition"
          >
            +500 ml
          </button>
          <button
            type="button"
            onClick={() => onUpdateWater(Math.max(0, summary.waterMl - 250))}
            disabled={summary.waterMl === 0}
            className="rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs font-medium text-neutral-400 hover:text-neutral-200 disabled:opacity-40 transition"
          >
            -250
          </button>
        </div>
      </section>

      {/* Activity & Recovery (Fitbit Air / Google Health) */}
      {summary.health && (
        <section
          data-testid="health-card"
          className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-neutral-100">
                Activity &amp; Recovery
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              {typeof summary.health.caloriesBurned === 'number' &&
                summary.health.caloriesBurned > 0 && (
                  <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-[10px] font-medium tabular-nums text-neutral-300">
                    Net{' '}
                    {totals.calories - summary.health.caloriesBurned > 0
                      ? `+${totals.calories - summary.health.caloriesBurned}`
                      : totals.calories - summary.health.caloriesBurned}{' '}
                    kcal
                  </span>
                )}
              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                Fitbit Air
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-2.5 space-y-0.5">
              <p className="flex items-center gap-1 text-[10px] text-neutral-400">
                <Footprints className="h-3 w-3 text-emerald-400" />
                Steps
              </p>
              <p
                data-testid="health-steps"
                className="text-sm font-bold tabular-nums text-neutral-100"
              >
                {typeof summary.health.steps === 'number'
                  ? summary.health.steps.toLocaleString('en-US')
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-2.5 space-y-0.5">
              <p className="flex items-center gap-1 text-[10px] text-neutral-400">
                <Flame className="h-3 w-3 text-amber-400" />
                Burned
              </p>
              <p
                data-testid="health-calories-burned"
                className="text-sm font-bold tabular-nums text-neutral-100"
              >
                {typeof summary.health.caloriesBurned === 'number'
                  ? `${summary.health.caloriesBurned.toLocaleString('en-US')} kcal`
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-2.5 space-y-0.5">
              <p className="flex items-center gap-1 text-[10px] text-neutral-400">
                <Zap className="h-3 w-3 text-yellow-400" />
                Zone Min
              </p>
              <p
                data-testid="health-active-minutes"
                className="text-sm font-bold tabular-nums text-neutral-100"
              >
                {typeof summary.health.activeZoneMinutes === 'number'
                  ? `${summary.health.activeZoneMinutes} min`
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-2.5 space-y-0.5">
              <p className="flex items-center gap-1 text-[10px] text-neutral-400">
                <Moon className="h-3 w-3 text-indigo-400" />
                Sleep
              </p>
              <p
                data-testid="health-sleep"
                className="text-sm font-bold tabular-nums text-neutral-100"
              >
                {typeof summary.health.sleepMinutes === 'number'
                  ? formatSleepDuration(summary.health.sleepMinutes)
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-2.5 space-y-0.5">
              <p className="flex items-center gap-1 text-[10px] text-neutral-400">
                <Heart className="h-3 w-3 text-rose-400" />
                Resting HR
              </p>
              <p
                data-testid="health-rhr"
                className="text-sm font-bold tabular-nums text-neutral-100"
              >
                {typeof summary.health.restingHeartRateBpm === 'number'
                  ? `${summary.health.restingHeartRateBpm} bpm`
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-2.5 space-y-0.5">
              <p className="flex items-center gap-1 text-[10px] text-neutral-400">
                <Activity className="h-3 w-3 text-cyan-400" />
                HRV
              </p>
              <p
                data-testid="health-hrv"
                className="text-sm font-bold tabular-nums text-neutral-100"
              >
                {typeof summary.health.hrvMs === 'number'
                  ? `${summary.health.hrvMs} ms`
                  : '—'}
              </p>
            </div>
          </div>

          {summary.health.workouts && summary.health.workouts.length > 0 && (
            <div
              data-testid="health-workouts"
              className="flex flex-wrap items-center gap-1.5 pt-0.5"
            >
              {summary.health.workouts.map((w, idx) => (
                <span
                  key={`${w.name}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-[11px] text-neutral-200 tabular-nums"
                >
                  <Dumbbell className="h-3 w-3 text-emerald-400" />
                  <span className="font-medium">{w.name}</span>
                  <span className="text-neutral-400">· {w.durationMin}m</span>
                  {typeof w.caloriesKcal === 'number' && w.caloriesKcal > 0 && (
                    <span className="text-neutral-400">
                      · {w.caloriesKcal} kcal
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Meal Coach */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-neutral-100">
              Meal Coach
            </h3>
          </div>
          <span
            data-testid="coach-schedule"
            className="text-[11px] text-neutral-400"
          >
            {MEAL_COACH_SCHEDULE_LABEL}
          </span>
        </div>

        {summary.coachNote && (
          <div
            data-testid="coach-note"
            className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-100 leading-relaxed"
          >
            <p>{summary.coachNote}</p>
            {coachUpdatedLabel && (
              <p
                data-testid="coach-updated-at"
                className="mt-1.5 text-[10px] text-emerald-300/75"
              >
                Updated {coachUpdatedLabel}
              </p>
            )}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span
              data-testid="coach-upcoming-label"
              className="font-medium text-neutral-300"
            >
              {selectedCoachSlot && selectedCoachSlot !== upcomingCoachSlot
                ? `Previewing ${SLOT_LABELS[activeCoachSlot]}`
                : `Up next: ${SLOT_LABELS[upcomingCoachSlot]}`}
            </span>
            <span className="text-neutral-500">Pick meal to plan ahead</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {MEAL_SLOTS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  setSelectedCoachSlot(
                    item.id === upcomingCoachSlot ? null : item.id
                  )
                }
                data-testid={`coach-slot-${item.id}`}
                className={`rounded-xl py-1.5 text-[11px] font-medium transition ${
                  activeCoachSlot === item.id
                    ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300'
                    : 'border border-neutral-800 bg-neutral-950/70 text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div data-testid="coach-suggestions" className="space-y-2">
          {suggestions.map((item) => (
            <div
              key={item.name}
              className="flex items-center justify-between gap-3 rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-neutral-100">
                  {item.name}
                </p>
                <p className="text-[11px] text-neutral-400">
                  {item.calories} kcal · P {item.proteinG}g · C {item.carbsG}g ·
                  F {item.fatG}g
                </p>
                <p className="mt-0.5 text-[11px] text-emerald-400/90">
                  {item.reason}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onAddMeal({
                    name: item.name,
                    slot: item.slot,
                    calories: item.calories,
                    proteinG: item.proteinG,
                    carbsG: item.carbsG,
                    fatG: item.fatG,
                    source: 'manual',
                  })
                }
                className="shrink-0 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition"
              >
                Quick Log
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Logged Meals List */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Utensils className="h-4 w-4 text-neutral-400" />
            <h3 className="text-sm font-semibold text-neutral-100">
              Today&apos;s Meals ({meals.length})
            </h3>
          </div>
        </div>

        {meals.length === 0 ? (
          <p className="py-6 text-center text-xs text-neutral-400">
            No meals logged today. Tap Photo or Log Meal to snap a meal or type
            what you ate.
          </p>
        ) : (
          <ul
            data-testid="meals-list"
            className="divide-y divide-neutral-800/80"
          >
            {meals.map((meal) => (
              <li
                key={meal.id}
                className="py-3 first:pt-1 last:pb-1 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-neutral-100">
                        {meal.name}
                      </span>
                      <span className="shrink-0 rounded-md bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-neutral-300">
                        {SLOT_LABELS[meal.slot]}
                      </span>
                      {meal.items && meal.items.length > 0 && (
                        <span className="shrink-0 rounded-md bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-neutral-400">
                          {meal.items.length} plates
                        </span>
                      )}
                      {meal.source !== 'manual' && (
                        <span className="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          AI
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-400 tabular-nums">
                      <Flame className="mr-1 inline h-3 w-3 text-emerald-400" />
                      {meal.calories} kcal · P {meal.proteinG}g · C{' '}
                      {meal.carbsG}g · F {meal.fatG}g
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${meal.name}`}
                    onClick={() => onDeleteMeal(meal.id)}
                    className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-800 hover:text-rose-400 transition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {meal.items && meal.items.length > 0 && (
                  <ul className="ml-2 space-y-1 border-l-2 border-neutral-800 pl-3">
                    {meal.items.map((item, idx) => (
                      <li
                        key={`${meal.id}-item-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs text-neutral-300"
                      >
                        <span className="truncate">{item.name}</span>
                        <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">
                          {item.calories} kcal · P {item.proteinG}g
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Multi-Plate Add Meal Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Log meal"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-neutral-800 bg-neutral-900 p-5 space-y-4 safe-bottom"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-100">
                Log Meal ({plates.length}{' '}
                {plates.length === 1 ? 'plate' : 'plates'})
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {formError}
              </p>
            )}

            {/* Slot selector */}
            <div>
              <label className="mb-1 block text-xs text-neutral-400">
                Meal Slot
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {MEAL_SLOTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSlot(item.id)}
                    data-testid={`slot-${item.id}`}
                    className={`rounded-xl py-2 text-xs font-medium transition ${
                      slot === item.id
                        ? 'bg-emerald-500 text-neutral-950'
                        : 'border border-neutral-800 bg-neutral-950 text-neutral-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* AI Photo + Text Auto-Fill Card */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950/80 p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-neutral-300">
                  Auto-Fill Plates with AI
                </span>
                <span className="text-[10px] text-emerald-400">
                  Gemini Flash
                </span>
              </div>

              {/* Photo capture buttons */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*,.heic,.heif"
                capture="environment"
                onChange={handlePhotoSelected}
                data-testid="meal-photo-camera-input"
                className="hidden"
              />
              <input
                ref={libraryInputRef}
                type="file"
                accept="image/*,.heic,.heif"
                onChange={handlePhotoSelected}
                data-testid="meal-photo-library-input"
                className="hidden"
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Take Photo
                </button>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => libraryInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-800 bg-neutral-900 py-2 text-xs font-semibold text-neutral-200 hover:bg-neutral-800 disabled:opacity-50 transition"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  Photo Library
                </button>
              </div>

              {photoPreviewUrl && (
                <div className="relative overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900">
                  {!photoPreviewFailed ? (
                    <img
                      src={photoPreviewUrl}
                      alt="Meal preview"
                      data-testid="meal-photo-preview"
                      onError={() => setPhotoPreviewFailed(true)}
                      className="h-36 w-full object-cover"
                    />
                  ) : (
                    <div
                      data-testid="meal-photo-preview"
                      className="flex h-24 flex-col items-center justify-center gap-1 px-3 text-center text-xs text-neutral-300"
                    >
                      <ImageIcon className="h-5 w-5 text-emerald-400" />
                      <span className="truncate max-w-full font-medium">
                        {photoFileName || 'HEIC photo selected'}
                      </span>
                    </div>
                  )}
                  {analyzingPhoto && (
                    <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/65 text-xs font-medium text-emerald-300">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {photoStatus}
                    </div>
                  )}
                </div>
              )}

              {/* Or describe by typing */}
              <div className="space-y-2 border-t border-neutral-800/80 pt-2.5">
                <label className="block text-[11px] text-neutral-400">
                  Or type what you ate (generates all plates automatically)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={600}
                    value={mealTextPrompt}
                    onChange={(e) => setMealTextPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAnalyzeText();
                      }
                    }}
                    placeholder="2 breads, 2 eggs, and 1 coffee"
                    data-testid="meal-text-ai-input"
                    className="min-w-0 flex-1 rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={handleAnalyzeText}
                    data-testid="analyze-meal-text"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50 transition"
                  >
                    {analyzingText ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {analyzingText ? 'Analyzing' : 'Generate'}
                  </button>
                </div>
              </div>
            </div>

            {/* Optional meal title */}
            <div>
              <label className="mb-1 block text-xs text-neutral-400">
                Meal Title (optional)
              </label>
              <input
                type="text"
                maxLength={120}
                value={mealTitle}
                onChange={(e) => setMealTitle(e.target.value)}
                placeholder="Auto-named from plates if left blank"
                data-testid="meal-title-input"
                className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {/* Favorite Foods Quick-Tap Strip */}
            {favorites.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-neutral-400">
                  Favorite Foods (tap to add plate)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {favorites.map((fav) => (
                    <div
                      key={fav.id}
                      className="inline-flex items-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200"
                    >
                      <button
                        type="button"
                        onClick={() => applyFavorite(fav)}
                        className="px-2.5 py-1.5 font-medium hover:text-white transition"
                      >
                        + {fav.name} ({fav.calories} kcal)
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove favorite ${fav.name}`}
                        onClick={() => onDeleteFavorite(fav.id)}
                        className="pr-2 pl-0.5 py-1.5 text-emerald-400/70 hover:text-rose-400 transition"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Plate Rows with Portion Multiplier */}
            <div className="space-y-3">
              {plates.map((plate, idx) => (
                <div
                  key={plate.id}
                  className="rounded-2xl border border-neutral-800 bg-neutral-950/80 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      Plate {idx + 1}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {/* Portion Stepper */}
                      <div className="inline-flex items-center rounded-lg border border-neutral-800 bg-neutral-900">
                        <button
                          type="button"
                          aria-label={`Decrease portion for plate ${idx + 1}`}
                          onClick={() => adjustPlatePortion(idx, 'dec')}
                          disabled={plate.portion <= 0.5}
                          data-testid={`plate-portion-dec-${idx}`}
                          className="p-1 text-neutral-400 hover:text-neutral-100 disabled:opacity-30 transition"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span
                          data-testid={`plate-portion-val-${idx}`}
                          className="min-w-[2.1rem] text-center text-[11px] font-semibold tabular-nums text-emerald-300"
                        >
                          {formatPortionLabel(plate.portion)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase portion for plate ${idx + 1}`}
                          onClick={() => adjustPlatePortion(idx, 'inc')}
                          disabled={plate.portion >= 20}
                          data-testid={`plate-portion-inc-${idx}`}
                          className="p-1 text-neutral-400 hover:text-emerald-300 disabled:opacity-30 transition"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSavePlateFavorite(idx)}
                        data-testid={`save-favorite-${idx}`}
                        title="Save plate to Favorite Foods"
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                          favSavedIds[plate.id]
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-neutral-400 hover:bg-neutral-800 hover:text-amber-300'
                        }`}
                      >
                        <Star className="h-3 w-3" />
                        {favSavedIds[plate.id] ? 'Saved' : 'Favorite'}
                      </button>

                      {plates.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove plate ${idx + 1}`}
                          onClick={() => removePlateRow(idx)}
                          className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-800 hover:text-rose-400 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={plate.name}
                    onChange={(e) =>
                      updatePlateField(idx, 'name', e.target.value)
                    }
                    placeholder="Plate or food name (e.g. Grilled chicken)"
                    data-testid={`plate-name-${idx}`}
                    className="w-full rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:border-emerald-500 focus:outline-none"
                  />

                  <div className="grid grid-cols-4 gap-2">
                    <div>
                      <label className="mb-0.5 block text-[10px] text-neutral-400">
                        kcal
                      </label>
                      <input
                        type="number"
                        required
                        min={0}
                        max={5000}
                        value={plate.calories}
                        onChange={(e) =>
                          updatePlateField(idx, 'calories', e.target.value)
                        }
                        placeholder="300"
                        data-testid={`plate-calories-${idx}`}
                        className="w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] text-neutral-400">
                        Protein (g)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={plate.proteinG}
                        onChange={(e) =>
                          updatePlateField(idx, 'proteinG', e.target.value)
                        }
                        placeholder="30"
                        data-testid={`plate-protein-${idx}`}
                        className="w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] text-neutral-400">
                        Carbs (g)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={plate.carbsG}
                        onChange={(e) =>
                          updatePlateField(idx, 'carbsG', e.target.value)
                        }
                        placeholder="25"
                        data-testid={`plate-carbs-${idx}`}
                        className="w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] text-neutral-400">
                        Fat (g)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={plate.fatG}
                        onChange={(e) =>
                          updatePlateField(idx, 'fatG', e.target.value)
                        }
                        placeholder="10"
                        data-testid={`plate-fat-${idx}`}
                        className="w-full rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-xs text-neutral-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addPlateRow}
                disabled={plates.length >= 20}
                data-testid="add-plate-row"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-neutral-700 py-2.5 text-xs font-semibold text-neutral-300 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-40 transition"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Another Plate
              </button>
            </div>

            {/* Live Combined Total */}
            <div className="flex items-center justify-between rounded-xl border border-neutral-800 bg-neutral-950 px-3.5 py-2.5 text-xs">
              <span className="text-neutral-400">Combined Total</span>
              <div className="text-right tabular-nums">
                <span
                  data-testid="modal-combined-calories"
                  className="font-bold text-emerald-400"
                >
                  {Math.round(draftTotals.calories)} kcal
                </span>
                <span className="ml-2 text-neutral-400">
                  P {Math.round(draftTotals.proteinG)}g · C{' '}
                  {Math.round(draftTotals.carbsG)}g · F{' '}
                  {Math.round(draftTotals.fatG)}g
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || isAnalyzing}
              data-testid="submit-meal"
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50 transition"
            >
              {submitting ? 'Saving...' : 'Save Meal'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function MacroBar({
  label,
  value,
  goal,
  colorClass,
  testId,
}: {
  label: string;
  value: number;
  goal: number;
  colorClass: string;
  testId: string;
}) {
  const pct = Math.min(100, (value / Math.max(1, goal)) * 100);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-neutral-300">{label}</span>
        <span data-testid={testId} className="tabular-nums text-neutral-400">
          <strong className="text-neutral-100">{value}g</strong> / {goal}g
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-800">
        <div
          className={`bar-fill h-full rounded-full ${colorClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
