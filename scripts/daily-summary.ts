import { getAdminDb, getLocalDateKey, parseArgs } from './firebase-admin.ts';

function printHelp() {
  console.log(`Usage: pnpm exec tsx scripts/daily-summary.ts [--date YYYY-MM-DD]

Prints today's calorie/macro totals, remaining targets, water intake,
and current month's PEN and USD expense totals as JSON.`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const dateKey =
    typeof args.date === 'string' ? args.date : getLocalDateKey();
  const monthKey = dateKey.slice(0, 7);
  const db = getAdminDb();

  const [profileSnap, daySnap, mealsSnap, expensesSnap] = await Promise.all([
    db.doc('settings/profile').get(),
    db.doc(`days/${dateKey}`).get(),
    db.collection(`days/${dateKey}/meals`).get(),
    db.collection('expenses').where('monthKey', '==', monthKey).get(),
  ]);

  const profile = {
    caloriesGoal: 2100,
    proteinGoalG: 150,
    carbsGoalG: 220,
    fatGoalG: 70,
    waterGoalMl: 2500,
    ...(profileSnap.exists ? profileSnap.data() : {}),
  };

  const meals = mealsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) as Array<{
    id: string;
    name: string;
    slot: string;
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
  }>;

  const consumed = meals.reduce(
    (acc, m) => ({
      calories: acc.calories + (m.calories || 0),
      proteinG: acc.proteinG + (m.proteinG || 0),
      carbsG: acc.carbsG + (m.carbsG || 0),
      fatG: acc.fatG + (m.fatG || 0),
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );

  let penTotal = 0;
  let usdTotal = 0;
  for (const docSnap of expensesSnap.docs) {
    const data = docSnap.data();
    if (data.currency === 'PEN') penTotal += Number(data.amount || 0);
    if (data.currency === 'USD') usdTotal += Number(data.amount || 0);
  }

  const dayData = daySnap.exists ? daySnap.data() : undefined;
  const health = dayData?.health as
    | {
        steps?: number;
        caloriesBurned?: number;
        activeCalories?: number;
        activeZoneMinutes?: number;
        sleepMinutes?: number;
        restingHeartRateBpm?: number;
        hrvMs?: number;
        workouts?: Array<{
          name: string;
          durationMin: number;
          caloriesKcal?: number;
        }>;
        syncedAt?: string;
      }
    | undefined;

  const now = new Date();
  const localTime = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
  const loggedSlots = Array.from(
    new Set(meals.map((m) => m.slot).filter(Boolean))
  );

  console.log(
    JSON.stringify(
      {
        date: dateKey,
        localTime,
        monthKey,
        goals: {
          caloriesGoal: profile.caloriesGoal,
          proteinGoalG: profile.proteinGoalG,
          carbsGoalG: profile.carbsGoalG,
          fatGoalG: profile.fatGoalG,
          waterGoalMl: profile.waterGoalMl,
        },
        consumed,
        remaining: {
          calories: profile.caloriesGoal - consumed.calories,
          proteinG: profile.proteinGoalG - consumed.proteinG,
          carbsG: profile.carbsGoalG - consumed.carbsG,
          fatG: profile.fatGoalG - consumed.fatG,
        },
        waterMl: typeof dayData?.waterMl === 'number' ? Number(dayData.waterMl) : 0,
        mealsCount: meals.length,
        loggedSlots,
        meals: meals.map((m) => ({
          name: m.name,
          slot: m.slot,
          calories: m.calories,
          proteinG: m.proteinG,
          carbsG: m.carbsG,
          fatG: m.fatG,
        })),
        ...(typeof dayData?.coachNote === 'string'
          ? {
              coachNote: dayData.coachNote,
              ...(typeof dayData?.coachUpdatedAt === 'string'
                ? { coachUpdatedAt: dayData.coachUpdatedAt }
                : {}),
            }
          : {}),
        ...(health
          ? {
              health: {
                ...health,
                ...(typeof health.caloriesBurned === 'number' &&
                health.caloriesBurned > 0
                  ? { netCalories: consumed.calories - health.caloriesBurned }
                  : {}),
              },
            }
          : {}),
        monthlyExpenses: {
          PEN: Math.round(penTotal * 100) / 100,
          USD: Math.round(usdTotal * 100) / 100,
          count: expensesSnap.size,
        },
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
