import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Droplets,
  Flame,
  Heart,
  Moon,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  formatCurrency,
  formatDisplayDate,
  formatDisplayMonth,
  formatShortMonthDay,
  formatShortWeekday,
} from '../lib/date';
import {
  computeHealthTrends,
  computeMonthlyPace,
  computeNutritionTrends,
  computeSpendingTrends,
  formatSleepDuration,
  type CurrencyPace,
  type DailyNutritionSnapshot,
} from '../lib/trends';
import {
  type Currency,
  type ExpenseCategory,
  type ExpenseEntry,
  type UserProfile,
} from '../types/models';

type NutritionMetric = 'calories' | 'protein' | 'water';
type HealthMetric = 'steps' | 'burned' | 'sleep' | 'hrv' | 'rhr';

interface TrendsViewProps {
  todayKey: string;
  monthKey: string;
  dateKeys: string[];
  profile: UserProfile;
  nutritionSnapshots: Record<string, DailyNutritionSnapshot>;
  recentExpenses: ExpenseEntry[];
  monthExpenses: ExpenseEntry[];
  monthLockedPen?: number;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  food: 'Food & Dining',
  groceries: 'Groceries',
  transport: 'Transport',
  bills: 'Bills & Subscriptions',
  health: 'Health',
  shopping: 'Shopping',
  other: 'Other',
};

export function TrendsView({
  todayKey,
  monthKey,
  dateKeys,
  profile,
  nutritionSnapshots,
  recentExpenses,
  monthExpenses,
  monthLockedPen = 0,
}: TrendsViewProps) {
  const [nutritionMetric, setNutritionMetric] =
    useState<NutritionMetric>('calories');
  const [selectedNutritionDate, setSelectedNutritionDate] = useState(todayKey);
  const [healthMetric, setHealthMetric] = useState<HealthMetric>('steps');
  const [selectedHealthDate, setSelectedHealthDate] = useState(todayKey);
  const [spendCurrency, setSpendCurrency] = useState<Currency>(
    profile.defaultCurrency
  );
  const [selectedSpendDate, setSelectedSpendDate] = useState(todayKey);

  useEffect(() => {
    setSpendCurrency(profile.defaultCurrency);
  }, [profile.defaultCurrency]);

  const nutrition = useMemo(
    () => computeNutritionTrends(dateKeys, nutritionSnapshots, profile),
    [dateKeys, nutritionSnapshots, profile]
  );

  const health = useMemo(
    () => computeHealthTrends(dateKeys, nutritionSnapshots),
    [dateKeys, nutritionSnapshots]
  );

  const spending = useMemo(
    () => computeSpendingTrends(dateKeys, recentExpenses),
    [dateKeys, recentExpenses]
  );

  const pace = useMemo(
    () =>
      computeMonthlyPace(monthKey, todayKey, monthExpenses, {
        ...profile,
        monthlyBudgetPen: Math.max(0, profile.monthlyBudgetPen - monthLockedPen),
      }),
    [monthKey, todayKey, monthExpenses, profile, monthLockedPen]
  );

  const selectedNutritionDay =
    nutrition.days.find((d) => d.dateKey === selectedNutritionDate) ??
    nutrition.days[nutrition.days.length - 1];

  const selectedHealthDay =
    health.days.find((d) => d.dateKey === selectedHealthDate) ??
    health.days[health.days.length - 1];

  const healthValues = health.days.map((day) =>
    healthMetric === 'steps'
      ? day.steps
      : healthMetric === 'burned'
        ? day.caloriesBurned
        : healthMetric === 'sleep'
          ? day.sleepMinutes
          : healthMetric === 'hrv'
            ? day.hrvMs
            : day.restingHeartRateBpm
  );
  const healthMax = Math.max(...healthValues, 1);

  const selectedSpendDay =
    spending.days.find((d) => d.dateKey === selectedSpendDate) ??
    spending.days[spending.days.length - 1];

  const nutritionGoal =
    nutritionMetric === 'calories'
      ? profile.caloriesGoal
      : nutritionMetric === 'protein'
        ? profile.proteinGoalG
        : profile.waterGoalMl;

  const nutritionValues = nutrition.days.map((day) =>
    nutritionMetric === 'calories'
      ? day.calories
      : nutritionMetric === 'protein'
        ? day.proteinG
        : day.waterMl
  );

  const nutritionMax = Math.max(nutritionGoal * 1.15, ...nutritionValues, 1);
  const goalLineBottomPct = Math.min(95, (nutritionGoal / nutritionMax) * 100);

  const spendValues = spending.days.map((day) =>
    spendCurrency === 'PEN' ? day.pen : day.usd
  );
  const spendMax = Math.max(...spendValues, 1);

  const activeCategories =
    spendCurrency === 'PEN' ? spending.categoriesPen : spending.categoriesUsd;

  const rangeLabel =
    dateKeys.length > 0
      ? `${formatShortMonthDay(dateKeys[0])} – ${formatShortMonthDay(
          dateKeys[dateKeys.length - 1]
        )}`
      : '';

  return (
    <div className="space-y-4">
      {/* Header strip */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider text-neutral-400">
            Last 7 Days
          </p>
          <h2 className="text-lg font-semibold text-neutral-100">
            Nutrition &amp; Spending
          </h2>
        </div>
        <span className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-300">
          {rangeLabel}
        </span>
      </div>

      {/* 7-Day Nutrition Trends */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-neutral-100">
              7-Day Nutrition
            </h3>
          </div>
          <span
            data-testid="trends-logged-days"
            className="text-[11px] font-medium text-neutral-400"
          >
            {nutrition.loggedDays}/7 days logged
          </span>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 space-y-1">
            <p className="text-[11px] text-neutral-400">Avg Calories</p>
            <p
              data-testid="trends-avg-calories"
              className="text-lg font-bold tabular-nums text-neutral-50"
            >
              {nutrition.avgCalories} kcal
            </p>
            <p className="text-[11px] text-neutral-400">
              Goal {profile.caloriesGoal} · {nutrition.calorieGoalDays}/
              {nutrition.loggedDays} on target
            </p>
          </div>
          <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 space-y-1">
            <p className="text-[11px] text-neutral-400">Avg Protein</p>
            <p
              data-testid="trends-avg-protein"
              className="text-lg font-bold tabular-nums text-neutral-50"
            >
              {nutrition.avgProteinG}g
            </p>
            <p className="text-[11px] text-neutral-400">
              Goal {profile.proteinGoalG}g ·{' '}
              <Droplets className="inline h-3 w-3 text-cyan-400" />{' '}
              {nutrition.avgWaterMl} ml
            </p>
          </div>
        </div>

        {/* Metric Switcher */}
        <div className="flex items-center gap-2">
          {(
            [
              { id: 'calories', label: 'Calories' },
              { id: 'protein', label: 'Protein' },
              { id: 'water', label: 'Water' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setNutritionMetric(tab.id)}
              data-testid={`trends-metric-${tab.id}`}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                nutritionMetric === tab.id
                  ? 'bg-emerald-500 text-neutral-950'
                  : 'border border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* 7-Day Bar Chart */}
        <div className="relative pt-2">
          <div className="relative h-32">
            {/* Goal reference line */}
            <div
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-neutral-600/80"
              style={{ bottom: `${goalLineBottomPct}%` }}
            >
              <span className="absolute right-0 -top-4 rounded bg-neutral-900/90 px-1 text-[10px] tabular-nums text-neutral-400">
                Goal {nutritionGoal}
                {nutritionMetric === 'calories'
                  ? ''
                  : nutritionMetric === 'protein'
                    ? 'g'
                    : ' ml'}
              </span>
            </div>

            <div className="grid h-full grid-cols-7 items-end gap-1.5">
              {nutrition.days.map((day, idx) => {
                const value = nutritionValues[idx];
                const heightPct =
                  value > 0
                    ? Math.max(8, Math.min(100, (value / nutritionMax) * 100))
                    : 4;
                const isSelected = day.dateKey === selectedNutritionDay?.dateKey;

                let barColor = 'bg-neutral-800';
                if (value > 0) {
                  if (nutritionMetric === 'calories') {
                    barColor =
                      value > profile.caloriesGoal
                        ? 'bg-rose-400'
                        : 'bg-emerald-400';
                  } else if (nutritionMetric === 'protein') {
                    barColor =
                      value >= profile.proteinGoalG
                        ? 'bg-emerald-400'
                        : 'bg-amber-400';
                  } else {
                    barColor =
                      value >= profile.waterGoalMl
                        ? 'bg-cyan-400'
                        : 'bg-sky-400/75';
                  }
                }

                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    onClick={() => setSelectedNutritionDate(day.dateKey)}
                    data-testid={`trends-nutrition-day-${day.dateKey}`}
                    aria-pressed={isSelected}
                    className={`flex h-full flex-col items-center justify-end gap-1.5 rounded-xl px-1 py-1 transition ${
                      isSelected
                        ? 'bg-neutral-800/80 ring-1 ring-emerald-500/50'
                        : 'hover:bg-neutral-800/40'
                    }`}
                  >
                    <div className="flex w-full flex-1 items-end justify-center">
                      <div
                        className={`w-full max-w-[26px] rounded-t-md transition-all duration-300 ${barColor}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-medium ${
                        day.dateKey === todayKey
                          ? 'text-emerald-400'
                          : 'text-neutral-400'
                      }`}
                    >
                      {formatShortWeekday(day.dateKey)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Selected Day Nutrition Detail */}
        {selectedNutritionDay && (
          <div
            data-testid="trends-nutrition-selected"
            className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div>
              <p className="font-semibold text-neutral-100">
                {formatDisplayDate(selectedNutritionDay.dateKey)}
                {selectedNutritionDay.dateKey === todayKey ? ' (Today)' : ''}
              </p>
              <p className="text-[11px] text-neutral-400 tabular-nums">
                {selectedNutritionDay.calories} kcal · P{' '}
                {selectedNutritionDay.proteinG}g · C{' '}
                {selectedNutritionDay.carbsG}g · F {selectedNutritionDay.fatG}g
              </p>
            </div>
            <div className="text-right text-[11px] text-neutral-400 tabular-nums">
              <p className="font-medium text-cyan-300">
                {selectedNutritionDay.waterMl} ml water
              </p>
              <p>
                {selectedNutritionDay.mealCount}{' '}
                {selectedNutritionDay.mealCount === 1 ? 'meal' : 'meals'}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* 7-Day Activity & Recovery (Fitbit Air) */}
      {health.syncedDays > 0 && (
        <section
          data-testid="trends-health-section"
          className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-neutral-100">
                7-Day Activity &amp; Recovery
              </h3>
            </div>
            <span className="text-[11px] font-medium text-neutral-400">
              {health.syncedDays}/7 days synced
            </span>
          </div>

          {/* Health KPIs */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 space-y-1">
              <p className="text-[11px] text-neutral-400">Avg Steps &amp; Burn</p>
              <p
                data-testid="trends-avg-steps"
                className="text-lg font-bold tabular-nums text-neutral-50"
              >
                {health.avgSteps > 0
                  ? `${health.avgSteps.toLocaleString('en-US')} steps`
                  : '—'}
              </p>
              <p
                data-testid="trends-avg-burned"
                className="text-[11px] text-neutral-400 tabular-nums"
              >
                {health.avgBurned > 0
                  ? `${health.avgBurned.toLocaleString('en-US')} kcal/day`
                  : 'No burn data'}
              </p>
            </div>
            <div className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 space-y-1">
              <p className="text-[11px] text-neutral-400">Sleep &amp; Recovery</p>
              <p
                data-testid="trends-avg-sleep"
                className="text-lg font-bold tabular-nums text-neutral-50"
              >
                <Moon className="mr-1 inline h-4 w-4 text-indigo-400" />
                {formatSleepDuration(health.avgSleepMinutes)}
              </p>
              <p className="text-[11px] text-neutral-400 tabular-nums">
                <Heart className="mr-0.5 inline h-3 w-3 text-rose-400" />
                <span data-testid="trends-avg-rhr">
                  {health.avgRestingHr > 0 ? `${health.avgRestingHr} bpm` : '—'}
                </span>{' '}
                ·{' '}
                <span data-testid="trends-avg-hrv">
                  {health.avgHrvMs > 0 ? `${health.avgHrvMs} ms` : '—'}
                </span>
              </p>
            </div>
          </div>

          {/* Metric Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'steps', label: 'Steps' },
                { id: 'burned', label: 'Burned' },
                { id: 'sleep', label: 'Sleep' },
                { id: 'hrv', label: 'HRV' },
                { id: 'rhr', label: 'Resting HR' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHealthMetric(tab.id)}
                data-testid={`trends-health-metric-${tab.id}`}
                className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                  healthMetric === tab.id
                    ? 'bg-emerald-500 text-neutral-950'
                    : 'border border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* 7-Day Health Bar Chart */}
          <div className="grid h-28 grid-cols-7 items-end gap-1.5">
            {health.days.map((day, idx) => {
              const value = healthValues[idx];
              const heightPct =
                value > 0
                  ? Math.max(10, Math.min(100, (value / healthMax) * 100))
                  : 4;
              const isSelected = day.dateKey === selectedHealthDay?.dateKey;

              const barColor =
                value === 0
                  ? 'bg-neutral-800'
                  : healthMetric === 'sleep'
                    ? 'bg-indigo-400'
                    : healthMetric === 'hrv'
                      ? 'bg-cyan-400'
                      : healthMetric === 'rhr'
                        ? 'bg-rose-400'
                        : healthMetric === 'burned'
                          ? 'bg-amber-400'
                          : 'bg-emerald-400';

              return (
                <button
                  key={day.dateKey}
                  type="button"
                  onClick={() => setSelectedHealthDate(day.dateKey)}
                  data-testid={`trends-health-day-${day.dateKey}`}
                  aria-pressed={isSelected}
                  className={`flex h-full flex-col items-center justify-end gap-1.5 rounded-xl px-1 py-1 transition ${
                    isSelected
                      ? 'bg-neutral-800/80 ring-1 ring-emerald-500/50'
                      : 'hover:bg-neutral-800/40'
                  }`}
                >
                  <div className="flex w-full flex-1 items-end justify-center">
                    <div
                      className={`w-full max-w-[26px] rounded-t-md transition-all duration-300 ${barColor}`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-medium ${
                      day.dateKey === todayKey
                        ? 'text-emerald-400'
                        : 'text-neutral-400'
                    }`}
                  >
                    {formatShortWeekday(day.dateKey)}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedHealthDay && (
            <div
              data-testid="trends-health-selected"
              className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div>
                <p className="font-semibold text-neutral-100">
                  {formatDisplayDate(selectedHealthDay.dateKey)}
                  {selectedHealthDay.dateKey === todayKey ? ' (Today)' : ''}
                </p>
                <p className="text-[11px] text-neutral-400 tabular-nums">
                  {selectedHealthDay.steps > 0
                    ? `${selectedHealthDay.steps.toLocaleString('en-US')} steps`
                    : '— steps'}{' '}
                  ·{' '}
                  {selectedHealthDay.caloriesBurned > 0
                    ? `${selectedHealthDay.caloriesBurned.toLocaleString('en-US')} kcal burned`
                    : '— kcal'}
                </p>
              </div>
              <div className="text-right text-[11px] text-neutral-400 tabular-nums">
                <p className="font-medium text-indigo-300">
                  Sleep {formatSleepDuration(selectedHealthDay.sleepMinutes)}
                </p>
                <p>
                  RHR{' '}
                  {selectedHealthDay.restingHeartRateBpm > 0
                    ? `${selectedHealthDay.restingHeartRateBpm} bpm`
                    : '—'}{' '}
                  · HRV{' '}
                  {selectedHealthDay.hrvMs > 0
                    ? `${selectedHealthDay.hrvMs} ms`
                    : '—'}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 7-Day Spending Summary */}
      <section className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-3.5 space-y-1">
          <p className="text-xs font-medium text-neutral-400">7-Day PEN</p>
          <p
            data-testid="trends-spend-7d-pen"
            className="text-xl font-bold tabular-nums text-neutral-50"
          >
            {formatCurrency(spending.totalPen, 'PEN')}
          </p>
          <p className="text-[11px] text-neutral-400 tabular-nums">
            Avg {formatCurrency(spending.dailyAvgPen, 'PEN')}/day
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-3.5 space-y-1">
          <p className="text-xs font-medium text-neutral-400">7-Day USD</p>
          <p
            data-testid="trends-spend-7d-usd"
            className="text-xl font-bold tabular-nums text-neutral-50"
          >
            {formatCurrency(spending.totalUsd, 'USD')}
          </p>
          <p className="text-[11px] text-neutral-400 tabular-nums">
            Avg {formatCurrency(spending.dailyAvgUsd, 'USD')}/day
          </p>
        </div>
      </section>

      {/* 7-Day Spending Bar Chart & Top Categories */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-neutral-100">
              Daily Spending
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            {(['PEN', 'USD'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setSpendCurrency(code)}
                data-testid={`trends-spend-currency-${code.toLowerCase()}`}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  spendCurrency === code
                    ? 'bg-emerald-500 text-neutral-950'
                    : 'border border-neutral-800 bg-neutral-950 text-neutral-300 hover:bg-neutral-800'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        <div className="grid h-28 grid-cols-7 items-end gap-1.5">
          {spending.days.map((day, idx) => {
            const value = spendValues[idx];
            const heightPct =
              value > 0
                ? Math.max(10, Math.min(100, (value / spendMax) * 100))
                : 4;
            const isSelected = day.dateKey === selectedSpendDay?.dateKey;

            return (
              <button
                key={day.dateKey}
                type="button"
                onClick={() => setSelectedSpendDate(day.dateKey)}
                data-testid={`trends-spend-day-${day.dateKey}`}
                aria-pressed={isSelected}
                className={`flex h-full flex-col items-center justify-end gap-1.5 rounded-xl px-1 py-1 transition ${
                  isSelected
                    ? 'bg-neutral-800/80 ring-1 ring-emerald-500/50'
                    : 'hover:bg-neutral-800/40'
                }`}
              >
                <div className="flex w-full flex-1 items-end justify-center">
                  <div
                    className={`w-full max-w-[26px] rounded-t-md transition-all duration-300 ${
                      value > 0 ? 'bg-emerald-400' : 'bg-neutral-800'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span
                  className={`text-[10px] font-medium ${
                    day.dateKey === todayKey
                      ? 'text-emerald-400'
                      : 'text-neutral-400'
                  }`}
                >
                  {formatShortWeekday(day.dateKey)}
                </span>
              </button>
            );
          })}
        </div>

        {selectedSpendDay && (
          <div
            data-testid="trends-spend-selected"
            className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 flex items-center justify-between text-xs"
          >
            <span className="font-medium text-neutral-200">
              {formatDisplayDate(selectedSpendDay.dateKey)}
            </span>
            <span className="font-semibold tabular-nums text-neutral-100">
              {formatCurrency(
                spendCurrency === 'PEN'
                  ? selectedSpendDay.pen
                  : selectedSpendDay.usd,
                spendCurrency
              )}{' '}
              <span className="font-normal text-neutral-400">
                (
                {spendCurrency === 'PEN'
                  ? selectedSpendDay.penCount
                  : selectedSpendDay.usdCount}{' '}
                tx)
              </span>
            </span>
          </div>
        )}

        {/* Top Categories in Last 7 Days */}
        <div data-testid="trends-top-categories" className="space-y-2.5 pt-1">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
            Top Categories ({spendCurrency} · 7d)
          </h4>
          {activeCategories.length === 0 ? (
            <p className="text-xs text-neutral-500">
              No {spendCurrency} expenses in the last 7 days.
            </p>
          ) : (
            <div className="space-y-2">
              {activeCategories.map((item) => (
                <div key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-300">
                      {CATEGORY_LABELS[item.category]}
                    </span>
                    <span className="font-semibold tabular-nums text-neutral-100">
                      {formatCurrency(item.total, spendCurrency)}{' '}
                      <span className="font-normal text-neutral-400">
                        ({item.sharePct}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
                    <div
                      className="bar-fill h-full rounded-full bg-emerald-400"
                      style={{ width: `${item.sharePct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Monthly Spending Pace */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-neutral-100">
              Monthly Pace · {formatDisplayMonth(monthKey)}
            </h3>
          </div>
          <span className="text-[11px] text-neutral-400 tabular-nums">
            Day {pace.pen.elapsedDays}/{pace.pen.daysInMonth}
          </span>
        </div>

        <div className="space-y-3">
          <PaceRow pace={pace.pen} testId="trends-pace-pen" />
          <PaceRow pace={pace.usd} testId="trends-pace-usd" />
        </div>
      </section>
    </div>
  );
}

function PaceRow({ pace, testId }: { pace: CurrencyPace; testId: string }) {
  const pct =
    pace.budget > 0 ? Math.min(100, (pace.projected / pace.budget) * 100) : 0;

  return (
    <div
      data-testid={testId}
      className="rounded-xl border border-neutral-800/80 bg-neutral-950/70 p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-neutral-100 tabular-nums">
            {pace.currency} Pace: {formatCurrency(pace.projected, pace.currency)}
          </p>
          <p className="text-[11px] text-neutral-400 tabular-nums">
            {formatCurrency(pace.spent, pace.currency)} spent ·{' '}
            {formatCurrency(pace.dailyAvg, pace.currency)}/day
          </p>
        </div>
        {pace.budget > 0 ? (
          <span
            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
              pace.overBudget
                ? 'bg-rose-500/15 text-rose-300'
                : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {pace.overBudget ? 'Over pace' : 'On pace'}
          </span>
        ) : (
          <span className="text-[11px] text-neutral-500">No budget</span>
        )}
      </div>
      {pace.budget > 0 && (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
            <div
              className={`bar-fill h-full rounded-full ${
                pace.overBudget ? 'bg-rose-400' : 'bg-emerald-400'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-[11px] text-neutral-400 tabular-nums">
            Monthly budget {formatCurrency(pace.budget, pace.currency)}
          </p>
        </div>
      )}
    </div>
  );
}
