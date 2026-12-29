import {
  getAdminDb,
  getAdminMessaging,
  getLocalDateKey,
  getLocalDateParts,
  parseArgs,
} from './firebase-admin.ts';

type ReminderSlot = 'morning' | 'breakfast' | 'afternoon' | 'lunch' | 'dinner';

interface SlotConfig {
  id: ReminderSlot;
  mealSlot?: 'breakfast' | 'lunch' | 'dinner';
  mealLabel?: string;
  coachTime?: string;
  waterPaceRatio: number;
}

const SLOT_CONFIGS: Record<ReminderSlot, SlotConfig> = {
  morning: {
    id: 'morning',
    waterPaceRatio: 0.15,
  },
  breakfast: {
    id: 'breakfast',
    mealSlot: 'breakfast',
    mealLabel: 'breakfast',
    coachTime: '12:00 PM',
    waterPaceRatio: 0.35,
  },
  afternoon: {
    id: 'afternoon',
    waterPaceRatio: 0.55,
  },
  lunch: {
    id: 'lunch',
    mealSlot: 'lunch',
    mealLabel: 'lunch',
    coachTime: '5:30 PM',
    waterPaceRatio: 0.75,
  },
  dinner: {
    id: 'dinner',
    mealSlot: 'dinner',
    mealLabel: 'dinner',
    waterPaceRatio: 0.9,
  },
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STALE_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

function printHelp() {
  console.log(`Usage: pnpm exec tsx scripts/send-reminder.ts [options]

Evaluates today's Froggo Board meals, water intake, and reminder settings,
then sends a smart FCM Web Push notification to registered devices if needed.

Options:
  --slot <slot>         morning | breakfast | afternoon | lunch | dinner | auto (default: auto)
  --date <YYYY-MM-DD>   Target date (default: today local)
  --force               Send even if disabled or already on track
  --dry-run             Evaluate and print JSON without sending an FCM push
  --help                Show this message`);
}

function inferSlotFromLocalTime(now: Date = new Date()): ReminderSlot {
  const { hour, minute } = getLocalDateParts(now);
  const minutes = hour * 60 + minute;
  if (minutes < 10 * 60 + 30) return 'morning';
  if (minutes < 13 * 60 + 30) return 'breakfast';
  if (minutes < 16 * 60 + 15) return 'afternoon';
  if (minutes < 19 * 60) return 'lunch';
  return 'dinner';
}

function resolveSlot(raw: string | boolean | undefined): ReminderSlot {
  if (!raw || raw === true || raw === 'auto') {
    return inferSlotFromLocalTime();
  }
  if (raw === 'mid-morning') {
    return 'breakfast';
  }
  if (raw in SLOT_CONFIGS) {
    return raw as ReminderSlot;
  }
  throw new Error(
    `Invalid --slot "${raw}". Use morning, breakfast, afternoon, lunch, dinner, or auto.`
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const slot = resolveSlot(args.slot);
  const slotConfig = SLOT_CONFIGS[slot];
  const dateKey =
    typeof args.date === 'string' ? args.date : getLocalDateKey();
  if (!DATE_RE.test(dateKey)) {
    throw new Error(`Invalid --date "${dateKey}". Use YYYY-MM-DD.`);
  }
  const force = Boolean(args.force);
  const dryRun = Boolean(args['dry-run']);

  const db = getAdminDb();

  const [profileSnap, notifSnap, daySnap, mealsSnap, devicesSnap] =
    await Promise.all([
      db.doc('settings/profile').get(),
      db.doc('settings/notifications').get(),
      db.doc(`days/${dateKey}`).get(),
      db.collection(`days/${dateKey}/meals`).get(),
      db.collection('pushDevices').get(),
    ]);

  const waterGoalMl =
    profileSnap.exists && typeof profileSnap.data()?.waterGoalMl === 'number'
      ? Number(profileSnap.data()!.waterGoalMl)
      : 2500;

  const settings = {
    enabled: false,
    mealReminders: true,
    waterReminders: true,
    leadMinutesBeforeCoach: 30,
    ...(notifSnap.exists ? notifSnap.data() : {}),
  };

  if (!force && !settings.enabled) {
    console.log(
      JSON.stringify({
        status: 'skipped_disabled',
        slot,
        date: dateKey,
      })
    );
    return;
  }

  const waterMl =
    daySnap.exists && typeof daySnap.data()?.waterMl === 'number'
      ? Number(daySnap.data()!.waterMl)
      : 0;

  const meals = mealsSnap.docs.map((d) => d.data() as { slot?: string });
  const hasExpectedMeal = slotConfig.mealSlot
    ? meals.some((m) => m.slot === slotConfig.mealSlot)
    : true;

  const expectedWaterMl = Math.round(waterGoalMl * slotConfig.waterPaceRatio);
  const needsMeal =
    Boolean(slotConfig.mealSlot) &&
    Boolean(settings.mealReminders) &&
    !hasExpectedMeal;
  const needsWater =
    Boolean(settings.waterReminders) && waterMl < expectedWaterMl;

  const reasons: Array<'meal' | 'water' | 'forced'> = [];
  if (needsMeal) reasons.push('meal');
  if (needsWater) reasons.push('water');

  if (!force && reasons.length === 0) {
    console.log(
      JSON.stringify({
        status: 'skipped_on_track',
        slot,
        date: dateKey,
        waterMl,
        waterGoalMl,
        expectedWaterMl,
        mealsCount: meals.length,
      })
    );
    return;
  }

  if (reasons.length === 0) {
    reasons.push('forced');
  }

  let title: string;
  let body: string;
  if (needsMeal && needsWater) {
    title = `Log ${slotConfig.mealLabel} & drink water`;
    body = slotConfig.coachTime
      ? `Before your ${slotConfig.coachTime} Meal Coach: log your ${slotConfig.mealLabel} and catch up on water (${waterMl} / ${waterGoalMl} ml).`
      : `Evening check-in: log your ${slotConfig.mealLabel} and finish today's water (${waterMl} / ${waterGoalMl} ml).`;
  } else if (needsMeal) {
    title = `Log your ${slotConfig.mealLabel}`;
    body = slotConfig.coachTime
      ? `Your ${slotConfig.coachTime} Meal Coach runs soon — log what you ate so your macro targets stay accurate.`
      : `Evening check-in: log your ${slotConfig.mealLabel} so today's calorie and macro totals stay accurate.`;
  } else if (needsWater) {
    title = 'Time to drink water';
    body = `Hydration check: ${waterMl} / ${waterGoalMl} ml logged today (pace target: ${expectedWaterMl} ml). Grab a glass!`;
  } else {
    title = 'Froggo Board check-in';
    body = `You're on track today (${meals.length} meals, ${waterMl} / ${waterGoalMl} ml water).`;
  }

  const notification = {
    title,
    body,
    tag: `froggo-reminder-${slot}`,
    url: '/',
  };

  const devices = devicesSnap.docs
    .map((d) => ({
      id: d.id,
      token: String(d.data().token || ''),
      label: String(d.data().label || 'Device'),
    }))
    .filter((d) => d.token.length >= 10);

  if (dryRun) {
    console.log(
      JSON.stringify({
        status: 'dry_run',
        slot,
        date: dateKey,
        reasons,
        deviceCount: devices.length,
        waterMl,
        waterGoalMl,
        expectedWaterMl,
        mealsCount: meals.length,
        notification,
      })
    );
    return;
  }

  if (devices.length === 0) {
    console.log(
      JSON.stringify({
        status: 'skipped_no_devices',
        slot,
        date: dateKey,
        reasons,
        deviceCount: 0,
        notification,
      })
    );
    return;
  }

  const messaging = getAdminMessaging();
  const response = await messaging.sendEachForMulticast({
    tokens: devices.map((d) => d.token),
    data: {
      title: notification.title,
      body: notification.body,
      tag: notification.tag,
      url: notification.url,
      slot,
    },
    webpush: {
      headers: {
        Urgency: 'high',
        TTL: '3600',
      },
      fcmOptions: {
        link: '/',
      },
    },
  });

  const staleDeviceIds: string[] = [];
  const errors: string[] = [];
  response.responses.forEach((res, idx) => {
    if (!res.success && res.error) {
      if (STALE_TOKEN_CODES.has(res.error.code)) {
        staleDeviceIds.push(devices[idx].id);
      } else {
        errors.push(`${devices[idx].label}: ${res.error.code}`);
      }
    }
  });

  if (staleDeviceIds.length > 0) {
    await Promise.all(
      staleDeviceIds.map((id) => db.doc(`pushDevices/${id}`).delete())
    );
  }

  console.log(
    JSON.stringify({
      status: 'sent',
      slot,
      date: dateKey,
      reasons,
      sentCount: response.successCount,
      failedCount: response.failureCount,
      prunedCount: staleDeviceIds.length,
      ...(errors.length > 0 ? { errors } : {}),
      notification,
    })
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
