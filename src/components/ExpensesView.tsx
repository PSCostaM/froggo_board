import { useMemo, useState } from 'react';
import { Check, Landmark, Mail, Plus, Receipt, Trash2, X } from 'lucide-react';
import {
  formatCurrency,
  formatDisplayMonth,
  formatShortMonthDay,
} from '../lib/date';
import { computeMonthlyPenaltySummary } from '../lib/commitment';
import {
  EXPENSE_CATEGORIES,
  type Currency,
  type ExpenseCategory,
  type ExpenseEntry,
  type PenaltyEntry,
  type UserProfile,
} from '../types/models';
import type { AddExpenseInput } from '../lib/repository';

interface ExpensesViewProps {
  monthKey: string;
  todayKey: string;
  profile: UserProfile;
  expenses: ExpenseEntry[];
  penalties: PenaltyEntry[];
  onAddExpense: (input: AddExpenseInput) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onSettlePenalty: (penalty: PenaltyEntry) => Promise<void>;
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

export function ExpensesView({
  monthKey,
  todayKey,
  profile,
  expenses,
  penalties,
  onAddExpense,
  onDeleteExpense,
  onSettlePenalty,
}: ExpensesViewProps) {
  const [filterCurrency, setFilterCurrency] = useState<'ALL' | Currency>('ALL');
  const [settlingDate, setSettlingDate] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>(profile.defaultCurrency);
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [date, setDate] = useState(todayKey);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const totals = useMemo(() => {
    let pen = 0;
    let usd = 0;
    for (const item of expenses) {
      if (item.currency === 'PEN') pen += item.amount;
      if (item.currency === 'USD') usd += item.amount;
    }
    return {
      pen: Math.round(pen * 100) / 100,
      usd: Math.round(usd * 100) / 100,
    };
  }, [expenses]);

  const filtered = useMemo(() => {
    if (filterCurrency === 'ALL') return expenses;
    return expenses.filter((e) => e.currency === filterCurrency);
  }, [expenses, filterCurrency]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { category: ExpenseCategory; currency: Currency; total: number }>();
    for (const item of filtered) {
      const key = `${item.category}-${item.currency}`;
      const existing = map.get(key);
      if (existing) {
        existing.total = Math.round((existing.total + item.amount) * 100) / 100;
      } else {
        map.set(key, {
          category: item.category,
          currency: item.currency,
          total: item.amount,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filtered]);

  const penaltySummary = useMemo(
    () => computeMonthlyPenaltySummary(penalties, profile.monthlyBudgetPen),
    [penalties, profile.monthlyBudgetPen]
  );

  async function handleConfirmPenalty(penalty: PenaltyEntry) {
    if (settlingDate) return;
    setSettlingDate(penalty.date);
    try {
      await onSettlePenalty(penalty);
    } finally {
      setSettlingDate(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsedAmount = Number(amount);
    if (!merchant.trim()) {
      setFormError('Enter a merchant name.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Amount must be greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      await onAddExpense({
        merchant: merchant.trim(),
        amount: parsedAmount,
        currency,
        category,
        date,
        notes: notes.trim() || undefined,
      });
      setMerchant('');
      setAmount('');
      setNotes('');
      setShowModal(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save expense.'
      );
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
            Monthly Expenses
          </p>
          <h2 className="text-lg font-semibold text-neutral-100">
            {formatDisplayMonth(monthKey)}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setCurrency(profile.defaultCurrency);
            setDate(todayKey);
            setShowModal(true);
          }}
          data-testid="open-add-expense"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-neutral-950 shadow-sm active:scale-[0.98] hover:bg-emerald-400 transition"
        >
          <Plus className="h-4 w-4" />
          Add Expense
        </button>
      </div>

      {/* Separate PEN and USD Summary Cards */}
      <section className="grid grid-cols-2 gap-3">
        <BudgetCard
          label="PEN Spent"
          total={totals.pen}
          budget={profile.monthlyBudgetPen}
          lockedAmount={penaltySummary.totalLockedPen}
          currency="PEN"
          testId="expenses-total-pen"
        />
        <BudgetCard
          label="USD Spent"
          total={totals.usd}
          budget={profile.monthlyBudgetUsd}
          currency="USD"
          testId="expenses-total-usd"
        />
      </section>

      {/* Interbank Penalty Vault */}
      {(profile.penaltyAmountPen > 0 || penalties.length > 0) && (
        <section
          data-testid="penalty-vault"
          className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-neutral-100">
                Interbank Penalty Vault
              </h3>
            </div>
            {penaltySummary.pendingCount > 0 && (
              <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                {penaltySummary.pendingCount} pending
              </span>
            )}
          </div>

          <div className="space-y-0.5">
            <p
              data-testid="penalty-vault-total"
              className="text-2xl font-bold tabular-nums text-neutral-50"
            >
              {formatCurrency(penaltySummary.totalLockedPen, 'PEN')}
            </p>
            <p className="text-xs text-neutral-400">
              {penalties.length === 0
                ? `No penalties this month · Stake ${formatCurrency(profile.penaltyAmountPen, 'PEN')} → ${profile.penaltyDestination}`
                : `Reallocated this month (${penalties.length} ${
                    penalties.length === 1 ? 'transfer' : 'transfers'
                  })`}
            </p>
          </div>

          {penalties.length > 0 && (
            <ul data-testid="penalty-vault-list" className="space-y-2">
              {penalties.map((penalty) => {
                const isSettled = penalty.status === 'settled';
                return (
                  <li
                    key={penalty.date}
                    data-testid={`vault-row-${penalty.date}`}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                      isSettled
                        ? 'border-neutral-800/80 bg-neutral-950/70'
                        : 'border-amber-500/35 bg-amber-500/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`font-semibold ${
                          isSettled ? 'text-neutral-200' : 'text-amber-200'
                        }`}
                      >
                        {isSettled ? 'Settled' : 'Pending'} &middot;{' '}
                        {formatShortMonthDay(penalty.date)}{' '}
                        <span className="font-normal text-neutral-400 tabular-nums">
                          (+{penalty.overCalories} kcal)
                        </span>
                      </p>
                      <p className="truncate text-[11px] text-neutral-400">
                        {penalty.destination}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-semibold tabular-nums text-neutral-100">
                        {formatCurrency(penalty.amount, 'PEN')}
                      </span>
                      {isSettled ? (
                        <span
                          data-testid={`vault-settled-${penalty.date}`}
                          aria-label="Settled"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={settlingDate === penalty.date}
                          onClick={() => handleConfirmPenalty(penalty)}
                          data-testid={`vault-confirm-${penalty.date}`}
                          className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-60 transition"
                        >
                          {settlingDate === penalty.date ? '...' : 'Confirm'}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Currency Filter Pills */}
      <div className="flex items-center gap-2">
        {(['ALL', 'PEN', 'USD'] as const).map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setFilterCurrency(code)}
            data-testid={`filter-${code.toLowerCase()}`}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              filterCurrency === code
                ? 'bg-emerald-500 text-neutral-950'
                : 'border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
            }`}
          >
            {code === 'ALL' ? 'All Currencies' : code}
          </button>
        ))}
      </div>

      {/* Category Breakdown */}
      {categoryBreakdown.length > 0 && (
        <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
            By Category
          </h3>
          <div className="space-y-2">
            {categoryBreakdown.map((row) => (
              <div
                key={`${row.category}-${row.currency}`}
                className="flex items-center justify-between text-xs"
              >
                <span className="text-neutral-300">
                  {CATEGORY_LABELS[row.category]}
                </span>
                <span className="font-semibold tabular-nums text-neutral-100">
                  {formatCurrency(row.total, row.currency)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Expense Ledger */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-neutral-400" />
            <h3 className="text-sm font-semibold text-neutral-100">
              Transactions ({filtered.length})
            </h3>
          </div>
          <span className="text-[11px] text-neutral-400">
            Synced daily at 6:00 AM
          </span>
        </div>

        {filtered.length === 0 ? (
          <p className="py-6 text-center text-xs text-neutral-400">
            No expenses recorded for this month yet.
          </p>
        ) : (
          <ul
            data-testid="expenses-list"
            className="divide-y divide-neutral-800/80"
          >
            {filtered.map((expense) => (
              <li
                key={expense.id}
                className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-neutral-100">
                      {expense.merchant}
                    </span>
                    {expense.source === 'gmail-auto' && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                        <Mail className="h-2.5 w-2.5" />
                        Gmail
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-neutral-400">
                    {CATEGORY_LABELS[expense.category]} · {expense.date}
                    {expense.notes ? ` · ${expense.notes}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold tabular-nums text-neutral-100">
                    {formatCurrency(expense.amount, expense.currency)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete ${expense.merchant}`}
                    onClick={() => onDeleteExpense(expense.id)}
                    className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-800 hover:text-rose-400 transition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Add Expense Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Add expense"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-neutral-800 bg-neutral-900 p-5 space-y-4 safe-bottom"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-100">
                Add Expense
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

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-neutral-400">
                  Merchant
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder="Wong Supermarket"
                  data-testid="expense-merchant-input"
                  className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2.5 text-sm text-neutral-100 placeholder:text-neutral-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-neutral-400">
                    Amount
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="45.50"
                    data-testid="expense-amount-input"
                    className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2.5 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-neutral-400">
                    Currency
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['PEN', 'USD'] as const).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setCurrency(code)}
                        data-testid={`currency-${code.toLowerCase()}`}
                        className={`rounded-xl py-2.5 text-xs font-semibold transition ${
                          currency === code
                            ? 'bg-emerald-500 text-neutral-950'
                            : 'border border-neutral-800 bg-neutral-950 text-neutral-300'
                        }`}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-neutral-400">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as ExpenseCategory)
                    }
                    data-testid="expense-category-select"
                    className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2.5 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-neutral-400">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    data-testid="expense-date-input"
                    className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2.5 text-sm text-neutral-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-neutral-400">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Yape / Visa"
                  className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2.5 text-sm text-neutral-100 placeholder:text-neutral-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              data-testid="submit-expense"
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50 transition"
            >
              {submitting ? 'Saving...' : 'Save Expense'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function BudgetCard({
  label,
  total,
  budget,
  lockedAmount = 0,
  currency,
  testId,
}: {
  label: string;
  total: number;
  budget: number;
  lockedAmount?: number;
  currency: Currency;
  testId: string;
}) {
  const effectiveBudget =
    lockedAmount > 0 ? Math.max(0, budget - lockedAmount) : budget;
  const pct =
    effectiveBudget > 0
      ? Math.min(100, (total / effectiveBudget) * 100)
      : budget > 0 && total > 0
        ? 100
        : 0;
  const over = budget > 0 && total > effectiveBudget;
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/90 p-3.5 space-y-2">
      <p className="text-xs font-medium text-neutral-400">{label}</p>
      <p
        data-testid={testId}
        className="text-xl font-bold tabular-nums text-neutral-50"
      >
        {formatCurrency(total, currency)}
      </p>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
        <div
          className={`bar-fill h-full rounded-full ${
            over ? 'bg-rose-400' : 'bg-emerald-400'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="space-y-0.5">
        <p
          data-testid={
            currency === 'PEN' ? 'pen-effective-budget' : undefined
          }
          className="text-[11px] text-neutral-400 tabular-nums"
        >
          {budget > 0
            ? lockedAmount > 0
              ? `Effective budget ${formatCurrency(effectiveBudget, currency)}`
              : `Budget ${formatCurrency(budget, currency)}`
            : 'No budget set'}
        </p>
        {lockedAmount > 0 && (
          <p className="text-[10px] font-medium text-amber-300/90 tabular-nums">
            -{formatCurrency(lockedAmount, currency)} locked
          </p>
        )}
      </div>
    </div>
  );
}
