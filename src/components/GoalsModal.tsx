import { useState } from 'react';
import { X } from 'lucide-react';
import type { Currency, UserProfile } from '../types/models';

interface GoalsModalProps {
  profile: UserProfile;
  onClose: () => void;
  onSave: (next: Omit<UserProfile, 'updatedAt'>) => Promise<void>;
}

export function GoalsModal({ profile, onClose, onSave }: GoalsModalProps) {
  const [caloriesGoal, setCaloriesGoal] = useState(String(profile.caloriesGoal));
  const [proteinGoalG, setProteinGoalG] = useState(String(profile.proteinGoalG));
  const [carbsGoalG, setCarbsGoalG] = useState(String(profile.carbsGoalG));
  const [fatGoalG, setFatGoalG] = useState(String(profile.fatGoalG));
  const [waterGoalMl, setWaterGoalMl] = useState(String(profile.waterGoalMl));
  const [defaultCurrency, setDefaultCurrency] = useState<Currency>(
    profile.defaultCurrency
  );
  const [monthlyBudgetPen, setMonthlyBudgetPen] = useState(
    String(profile.monthlyBudgetPen)
  );
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState(
    String(profile.monthlyBudgetUsd)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onSave({
        caloriesGoal: Number(caloriesGoal),
        proteinGoalG: Number(proteinGoalG),
        carbsGoalG: Number(carbsGoalG),
        fatGoalG: Number(fatGoalG),
        waterGoalMl: Number(waterGoalMl),
        defaultCurrency,
        monthlyBudgetPen: Number(monthlyBudgetPen),
        monthlyBudgetUsd: Number(monthlyBudgetUsd),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save goals.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Daily goals and budgets"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-neutral-800 bg-neutral-900 p-5 space-y-4 safe-bottom"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-neutral-100">
            Daily Goals &amp; Budgets
          </h3>
          <button
            type="button"
            onClick={onClose}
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

        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="Calories (kcal)"
            value={caloriesGoal}
            onChange={setCaloriesGoal}
            min={500}
            max={10000}
            testId="goal-calories-input"
          />
          <NumberField
            label="Water (ml)"
            value={waterGoalMl}
            onChange={setWaterGoalMl}
            min={500}
            max={10000}
            testId="goal-water-input"
          />
          <NumberField
            label="Protein (g)"
            value={proteinGoalG}
            onChange={setProteinGoalG}
            min={10}
            max={500}
            testId="goal-protein-input"
          />
          <NumberField
            label="Carbs (g)"
            value={carbsGoalG}
            onChange={setCarbsGoalG}
            min={0}
            max={1000}
            testId="goal-carbs-input"
          />
          <NumberField
            label="Fat (g)"
            value={fatGoalG}
            onChange={setFatGoalG}
            min={0}
            max={500}
            testId="goal-fat-input"
          />
          <div>
            <label className="mb-1 block text-xs text-neutral-400">
              Default Currency
            </label>
            <select
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value as Currency)}
              className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="PEN">PEN (S/)</option>
              <option value="USD">USD ($)</option>
            </select>
          </div>
          <NumberField
            label="Monthly Budget (PEN)"
            value={monthlyBudgetPen}
            onChange={setMonthlyBudgetPen}
            min={0}
            max={1000000}
            testId="goal-budget-pen-input"
          />
          <NumberField
            label="Monthly Budget (USD)"
            value={monthlyBudgetUsd}
            onChange={setMonthlyBudgetUsd}
            min={0}
            max={1000000}
            testId="goal-budget-usd-input"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          data-testid="save-goals"
          className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50 transition"
        >
          {saving ? 'Saving...' : 'Save Goals'}
        </button>
      </form>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  testId,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  min: number;
  max: number;
  testId: string;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs text-neutral-400">{label}</label>
      <input
        type="number"
        required
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
      />
    </div>
  );
}
