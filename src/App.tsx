import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  Flame,
  LogOut,
  Settings,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import {
  AUTH_DOMAIN,
  auth,
  consumeRedirectSignIn,
  isIosStandalonePwa,
  isSameOriginAuthHost,
  OWNER_EMAIL,
  signInOwner,
  signInOwnerWithRedirect,
  signOutOwner,
  USE_EMULATORS,
} from './lib/firebase';
import {
  getCurrentMonthKey,
  getRecentDateKeys,
  getTodayDateKey,
} from './lib/date';
import {
  addExpense,
  addFavoriteFood,
  addMeal,
  deleteExpense,
  deleteFavoriteFood,
  deleteMeal,
  deletePushDevice,
  saveNotificationSettings,
  saveProfile,
  setDayWater,
  subscribeDateRangeExpenses,
  subscribeDaySummary,
  subscribeFavorites,
  subscribeMonthExpenses,
  subscribeNotificationSettings,
  subscribeProfile,
  subscribePushDevices,
  subscribeRecentNutrition,
  subscribeTodayMeals,
  upsertPushDevice,
} from './lib/repository';
import type { DailyNutritionSnapshot } from './lib/trends';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PROFILE,
  type DaySummary,
  type ExpenseEntry,
  type FavoriteFood,
  type MealEntry,
  type NotificationSettings,
  type PushDevice,
  type UserProfile,
} from './types/models';
import { CaloriesView } from './components/CaloriesView';
import { ExpensesView } from './components/ExpensesView';
import { GoalsModal } from './components/GoalsModal';
import { RemindersModal } from './components/RemindersModal';
import { TrendsView } from './components/TrendsView';

type Tab = 'calories' | 'expenses' | 'trends';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [redirectChecked, setRedirectChecked] = useState(USE_EMULATORS);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('calories');
  const [showGoals, setShowGoals] = useState(false);
  const [showReminders, setShowReminders] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const todayKey = getTodayDateKey();
  const monthKey = getCurrentMonthKey();
  const recentDateKeys = useMemo(
    () => getRecentDateKeys(7, todayKey),
    [todayKey]
  );

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [pushDevices, setPushDevices] = useState<PushDevice[]>([]);
  const [summary, setSummary] = useState<DaySummary>({
    date: todayKey,
    waterMl: 0,
    updatedAt: new Date(0).toISOString(),
  });
  const [meals, setMeals] = useState<MealEntry[]>([]);
  const [favorites, setFavorites] = useState<FavoriteFood[]>([]);
  const [expenses, setExpenses] = useState<ExpenseEntry[]>([]);
  const [recentNutrition, setRecentNutrition] = useState<
    Record<string, DailyNutritionSnapshot>
  >({});
  const [recentExpenses, setRecentExpenses] = useState<ExpenseEntry[]>([]);

  useEffect(() => {
    consumeRedirectSignIn()
      .catch((err) => {
        setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
      })
      .finally(() => {
        setRedirectChecked(true);
      });
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const isAuthorizedOwner =
    user !== null &&
    user.email?.toLowerCase() === OWNER_EMAIL.toLowerCase();

  useEffect(() => {
    if (!isAuthorizedOwner) return;
    setSyncError(null);

    const handleErr = (err: Error) => {
      setSyncError(err.message);
    };

    const unsubProfile = subscribeProfile(setProfile, handleErr);
    const unsubNotifications = subscribeNotificationSettings(
      setNotificationSettings,
      handleErr
    );
    const unsubPushDevices = subscribePushDevices(setPushDevices, handleErr);
    const unsubDay = subscribeDaySummary(todayKey, setSummary, handleErr);
    const unsubMeals = subscribeTodayMeals(todayKey, setMeals, handleErr);
    const unsubFavorites = subscribeFavorites(setFavorites, handleErr);
    const unsubExpenses = subscribeMonthExpenses(
      monthKey,
      setExpenses,
      handleErr
    );

    return () => {
      unsubProfile();
      unsubNotifications();
      unsubPushDevices();
      unsubDay();
      unsubMeals();
      unsubFavorites();
      unsubExpenses();
    };
  }, [isAuthorizedOwner, todayKey, monthKey]);

  useEffect(() => {
    if (!isAuthorizedOwner || activeTab !== 'trends') return;
    if (recentDateKeys.length === 0) return;

    const handleErr = (err: Error) => {
      setSyncError(err.message);
    };

    const unsubNutrition = subscribeRecentNutrition(
      recentDateKeys,
      setRecentNutrition,
      handleErr
    );
    const unsubRecentExpenses = subscribeDateRangeExpenses(
      recentDateKeys[0],
      recentDateKeys[recentDateKeys.length - 1],
      setRecentExpenses,
      handleErr
    );

    return () => {
      unsubNutrition();
      unsubRecentExpenses();
    };
  }, [isAuthorizedOwner, activeTab, recentDateKeys]);

  async function handleSignIn() {
    if (signingIn) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInOwner();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleRedirectSignIn() {
    if (signingIn) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInOwnerWithRedirect();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
      setSigningIn(false);
    }
  }

  if (!authReady || !redirectChecked) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-neutral-950 text-sm text-neutral-400">
        Loading Froggo Board...
      </div>
    );
  }

  if (!user) {
    const needsSameOriginHost =
      !USE_EMULATORS && isIosStandalonePwa() && !isSameOriginAuthHost();
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center bg-neutral-950 px-5">
        <div className="w-full max-w-sm rounded-3xl border border-neutral-800 bg-neutral-900/90 p-6 text-center space-y-5">
          <img
            src="/icon.svg"
            alt="Froggo Board"
            className="mx-auto h-16 w-16 rounded-2xl"
          />
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-neutral-50">Froggo Board</h1>
            <p className="text-xs text-neutral-400">
              Personal daily calories and monthly expenses synced via Firebase.
            </p>
          </div>
          {needsSameOriginHost && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-left text-xs text-amber-200 space-y-1">
              <p className="font-semibold">iPhone Home Screen Tip</p>
              <p className="text-[11px] text-amber-100/90">
                iOS blocks Google Sign-In across domains in Home Screen apps.
                Add Froggo from{' '}
                <strong className="underline">{AUTH_DOMAIN}</strong>{' '}
                in Safari instead.
              </p>
            </div>
          )}
          {USE_EMULATORS && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
              Local Firebase Emulator Mode ({OWNER_EMAIL})
            </div>
          )}
          {authError && (
            <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {authError}
            </p>
          )}
          <button
            type="button"
            disabled={signingIn}
            onClick={handleSignIn}
            data-testid="sign-in-button"
            className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-semibold text-neutral-950 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-60 transition"
          >
            {signingIn
              ? 'Opening Google Sign-In...'
              : USE_EMULATORS
                ? 'Sign in as Local Owner'
                : 'Sign in with Google'}
          </button>
          {!USE_EMULATORS && (
            <button
              type="button"
              disabled={signingIn}
              onClick={handleRedirectSignIn}
              className="w-full rounded-xl border border-neutral-800 bg-neutral-950 py-2.5 text-xs font-medium text-neutral-300 hover:bg-neutral-800 disabled:opacity-50 transition"
            >
              Trouble signing in? Try Redirect Sign-In
            </button>
          )}
        </div>
      </main>
    );
  }

  if (!isAuthorizedOwner) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center bg-neutral-950 px-5">
        <div className="w-full max-w-sm rounded-3xl border border-rose-500/30 bg-neutral-900 p-6 text-center space-y-4">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="text-lg font-semibold text-neutral-100">
            Access Restricted
          </h1>
          <p className="text-xs text-neutral-400">
            Signed in as <strong>{user.email}</strong>. Froggo Board is locked
            to the owner account.
          </p>
          <button
            type="button"
            onClick={() => signOutOwner()}
            className="w-full rounded-xl border border-neutral-700 bg-neutral-800 py-2.5 text-xs font-semibold text-neutral-100 hover:bg-neutral-700"
          >
            Sign Out
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-neutral-950 text-neutral-100 pb-24">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-neutral-800/80 bg-neutral-950/90 backdrop-blur-md safe-top">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 pb-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/icon.svg"
              alt="Froggo"
              className="h-8 w-8 rounded-xl"
            />
            <div>
              <h1 className="text-sm font-bold leading-tight text-neutral-50">
                Froggo Board
              </h1>
              <p className="text-[11px] text-neutral-400">
                {USE_EMULATORS ? 'Emulator Mode' : user.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowReminders(true)}
              data-testid="open-reminders"
              aria-label="Reminders and push notifications"
              className="relative rounded-xl border border-neutral-800 bg-neutral-900 p-2 text-neutral-300 hover:bg-neutral-800"
            >
              <Bell className="h-4 w-4" />
              {notificationSettings.enabled && pushDevices.length > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-400" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowGoals(true)}
              data-testid="open-goals"
              aria-label="Goals and settings"
              className="rounded-xl border border-neutral-800 bg-neutral-900 p-2 text-neutral-300 hover:bg-neutral-800"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => signOutOwner()}
              data-testid="sign-out-button"
              aria-label="Sign out"
              className="rounded-xl border border-neutral-800 bg-neutral-900 p-2 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-lg px-4 pt-4 space-y-4">
        {syncError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            Sync error: {syncError}
          </div>
        )}

        {activeTab === 'calories' ? (
          <CaloriesView
            dateKey={todayKey}
            profile={profile}
            summary={summary}
            meals={meals}
            favorites={favorites}
            onAddMeal={(input) => addMeal(todayKey, input)}
            onDeleteMeal={(id) => deleteMeal(todayKey, id)}
            onAddFavorite={(item) => addFavoriteFood(item)}
            onDeleteFavorite={(id) => deleteFavoriteFood(id)}
            onUpdateWater={(ml) => setDayWater(todayKey, ml)}
          />
        ) : activeTab === 'expenses' ? (
          <ExpensesView
            monthKey={monthKey}
            todayKey={todayKey}
            profile={profile}
            expenses={expenses}
            onAddExpense={(input) => addExpense(input)}
            onDeleteExpense={(id) => deleteExpense(id)}
          />
        ) : (
          <TrendsView
            todayKey={todayKey}
            monthKey={monthKey}
            dateKeys={recentDateKeys}
            profile={profile}
            nutritionSnapshots={recentNutrition}
            recentExpenses={recentExpenses}
            monthExpenses={expenses}
          />
        )}
      </main>

      {/* Bottom Tab Bar */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-neutral-800/80 bg-neutral-950/95 backdrop-blur-md safe-bottom"
      >
        <div className="mx-auto grid max-w-lg grid-cols-3 px-4 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab('calories')}
            data-testid="tab-calories"
            className={`flex flex-col items-center gap-1 rounded-xl py-1.5 text-xs font-semibold transition ${
              activeTab === 'calories'
                ? 'text-emerald-400'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Flame className="h-5 w-5" />
            Calories
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('expenses')}
            data-testid="tab-expenses"
            className={`flex flex-col items-center gap-1 rounded-xl py-1.5 text-xs font-semibold transition ${
              activeTab === 'expenses'
                ? 'text-emerald-400'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Wallet className="h-5 w-5" />
            Expenses
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('trends')}
            data-testid="tab-trends"
            className={`flex flex-col items-center gap-1 rounded-xl py-1.5 text-xs font-semibold transition ${
              activeTab === 'trends'
                ? 'text-emerald-400'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <BarChart3 className="h-5 w-5" />
            Trends
          </button>
        </div>
      </nav>

      {showGoals && (
        <GoalsModal
          profile={profile}
          onClose={() => setShowGoals(false)}
          onSave={(next) => saveProfile(next)}
        />
      )}

      {showReminders && (
        <RemindersModal
          settings={notificationSettings}
          devices={pushDevices}
          onClose={() => setShowReminders(false)}
          onSaveSettings={(next) => saveNotificationSettings(next)}
          onUpsertDevice={(deviceId, input) => upsertPushDevice(deviceId, input)}
          onDeleteDevice={(deviceId) => deletePushDevice(deviceId)}
        />
      )}
    </div>
  );
}
export default App;
