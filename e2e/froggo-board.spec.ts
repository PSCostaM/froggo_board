import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const FIRESTORE_EMULATOR = '127.0.0.1:8080';
const PROJECT_ID = 'demo-froggo-board';

async function clearFirestoreEmulator() {
  const res = await fetch(
    `http://${FIRESTORE_EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' }
  );
  if (!res.ok) {
    throw new Error(
      `Failed to clear Firestore emulator: ${res.status} ${res.statusText}`
    );
  }
}

function runScript(
  scriptPath: string,
  args: string[],
  extraEnv: Record<string, string | undefined> = {}
): string {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FIRESTORE_EMULATOR_HOST: FIRESTORE_EMULATOR,
    FIREBASE_PROJECT_ID: PROJECT_ID,
    ...extraEnv,
  };
  for (const [key, value] of Object.entries(extraEnv)) {
    if (value === undefined) delete env[key];
  }
  return execFileSync('./node_modules/.bin/tsx', [scriptPath, ...args], {
    env,
    encoding: 'utf-8',
  }).trim();
}

test.beforeEach(async () => {
  await clearFirestoreEmulator();
});

test('logs meals, tracks hydration, persists across reload, and deletes meal', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('sign-in-button')).toBeVisible();
  await page.getByTestId('sign-in-button').click();

  await expect(page.getByTestId('calories-consumed')).toHaveText('0');
  await expect(page.getByTestId('calories-remaining')).toHaveText('2100 left');

  // Log a meal manually
  await page.getByTestId('open-add-meal').click();
  await page.getByTestId('plate-name-0').fill('Ceviche & Sweet Potato');
  await page.getByTestId('plate-calories-0').fill('540');
  await page.getByTestId('plate-protein-0').fill('45');
  await page.getByTestId('plate-carbs-0').fill('52');
  await page.getByTestId('plate-fat-0').fill('12');
  await page.getByTestId('submit-meal').click();

  await expect(page.getByTestId('calories-consumed')).toHaveText('540');
  await expect(page.getByTestId('macro-protein')).toContainText('45g');
  await expect(page.getByTestId('meals-list')).toContainText(
    'Ceviche & Sweet Potato'
  );

  // Track hydration
  await page.getByTestId('water-add-250').click();
  await page.getByTestId('water-add-500').click();
  await expect(page.getByTestId('water-total')).toHaveText('750 / 2500 ml');

  // Verify Firestore persistence across full page reload
  await page.reload();
  await expect(page.getByTestId('calories-consumed')).toHaveText('540');
  await expect(page.getByTestId('water-total')).toHaveText('750 / 2500 ml');

  // Delete meal and confirm totals decrement
  await page.getByRole('button', { name: 'Delete Ceviche & Sweet Potato' }).click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');
});

test('tracks multi-currency PEN and USD monthly expenses separately', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await page.getByTestId('tab-expenses').click();

  // Add PEN expense
  await page.getByTestId('open-add-expense').click();
  await page.getByTestId('expense-merchant-input').fill('Wong Supermarket');
  await page.getByTestId('expense-amount-input').fill('125.50');
  await page.getByTestId('currency-pen').click();
  await page.getByTestId('expense-category-select').selectOption('groceries');
  await page.getByTestId('submit-expense').click();

  // Add USD expense
  await page.getByTestId('open-add-expense').click();
  await page.getByTestId('expense-merchant-input').fill('GitHub Copilot');
  await page.getByTestId('expense-amount-input').fill('10');
  await page.getByTestId('currency-usd').click();
  await page.getByTestId('expense-category-select').selectOption('bills');
  await page.getByTestId('submit-expense').click();

  await expect(page.getByTestId('expenses-total-pen')).toHaveText('S/125.50');
  await expect(page.getByTestId('expenses-total-usd')).toHaveText('$10.00');

  // Verify currency filters
  await page.getByTestId('filter-pen').click();
  await expect(page.getByTestId('expenses-list')).toContainText('Wong Supermarket');
  await expect(page.getByTestId('expenses-list')).not.toContainText('GitHub Copilot');

  await page.getByTestId('filter-usd').click();
  await expect(page.getByTestId('expenses-list')).toContainText('GitHub Copilot');
  await expect(page.getByTestId('expenses-list')).not.toContainText('Wong Supermarket');

  await page.getByTestId('filter-all').click();
  await page.getByRole('button', { name: 'Delete GitHub Copilot' }).click();
  await expect(page.getByTestId('expenses-total-usd')).toHaveText('$0.00');
});

test('updates daily goals and monthly budgets with Firestore persistence', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();

  await page.getByTestId('open-goals').click();
  await page.getByTestId('goal-calories-input').fill('2400');
  await page.getByTestId('goal-budget-pen-input').fill('3000');
  await page.getByTestId('save-goals').click();

  await expect(page.getByText('of 2400 kcal')).toBeVisible();

  await page.reload();
  await expect(page.getByText('of 2400 kcal')).toBeVisible();

  await page.getByTestId('tab-expenses').click();
  await expect(page.getByText('Budget S/3000.00')).toBeVisible();
});

test('syncs CLI automation writes in real time and deduplicates Gmail expenses', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  // Simulate Antigravity meal photo analysis + 3-hour coach note via CLI script
  const mealOut = runScript('scripts/log-meal.ts', [
    '--name',
    'Pollo a la Brasa (1/4) & Salad',
    '--slot',
    'lunch',
    '--calories',
    '680',
    '--protein',
    '54',
    '--carbs',
    '30',
    '--fat',
    '36',
    '--coach-note',
    'Great protein hit at lunch. Aim for a lighter high-protein dinner under 650 kcal.',
  ]);
  expect(JSON.parse(mealOut).coachNoteSaved).toBe(true);

  // Confirm live real-time UI sync without page reload
  await expect(page.getByTestId('calories-consumed')).toHaveText('680');
  await expect(page.getByTestId('meals-list')).toContainText(
    'Pollo a la Brasa (1/4) & Salad'
  );
  await expect(page.getByTestId('coach-note')).toContainText(
    'Aim for a lighter high-protein dinner'
  );

  // Simulate 6:00 AM Gmail expense scan running twice with the same message ID
  const firstRun = JSON.parse(
    runScript('scripts/log-expense.ts', [
      '--merchant',
      'BCP Yape - Cafeteria',
      '--amount',
      '42.90',
      '--currency',
      'PEN',
      '--category',
      'food',
      '--message-id',
      'msg_bcp_001',
    ])
  );
  const secondRun = JSON.parse(
    runScript('scripts/log-expense.ts', [
      '--merchant',
      'BCP Yape - Cafeteria',
      '--amount',
      '42.90',
      '--currency',
      'PEN',
      '--category',
      'food',
      '--message-id',
      'msg_bcp_001',
    ])
  );
  expect(firstRun.status).toBe('created');
  expect(secondRun.status).toBe('duplicate_skipped');

  await page.getByTestId('tab-expenses').click();
  await expect(page.getByTestId('expenses-total-pen')).toHaveText('S/42.90');
  await expect(page.getByTestId('expenses-list')).toContainText('Gmail');

  // Verify daily-summary CLI script returns accurate totals for automations
  const summary = JSON.parse(runScript('scripts/daily-summary.ts', []));
  expect(summary.consumed.calories).toBe(680);
  expect(summary.monthlyExpenses.PEN).toBe(42.9);
  expect(summary.monthlyExpenses.count).toBe(1);
});

test('logs multi-plate meals, saves and reuses Favorite Foods, and syncs batch CLI plates', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  // Open Log Meal and enter 2 plates, saving Plate 1 as a Favorite Food
  await page.getByTestId('open-add-meal').click();
  await page.getByTestId('plate-name-0').fill('2 Scrambled Eggs');
  await page.getByTestId('plate-calories-0').fill('160');
  await page.getByTestId('plate-protein-0').fill('12');
  await page.getByTestId('plate-carbs-0').fill('2');
  await page.getByTestId('plate-fat-0').fill('11');
  await page.getByTestId('save-favorite-0').click();

  await page.getByTestId('add-plate-row').click();
  await page.getByTestId('plate-name-1').fill('Avocado Toast');
  await page.getByTestId('plate-calories-1').fill('290');
  await page.getByTestId('plate-protein-1').fill('8');
  await page.getByTestId('plate-carbs-1').fill('28');
  await page.getByTestId('plate-fat-1').fill('16');

  // Verify live combined total inside modal
  await expect(page.getByTestId('modal-combined-calories')).toHaveText('450 kcal');
  await page.getByTestId('submit-meal').click();

  // Verify itemized meal appears and persists across reload
  await expect(page.getByTestId('calories-consumed')).toHaveText('450');
  await expect(page.getByTestId('meals-list')).toContainText('2 Scrambled Eggs');
  await expect(page.getByTestId('meals-list')).toContainText('Avocado Toast');

  await page.reload();
  await expect(page.getByTestId('calories-consumed')).toHaveText('450');
  await expect(page.getByTestId('meals-list')).toContainText('Avocado Toast');

  // Reuse saved Favorite Food in one tap
  await page.getByTestId('open-add-meal').click();
  await page.getByRole('button', { name: '+ 2 Scrambled Eggs (160 kcal)' }).click();
  await expect(page.getByTestId('modal-combined-calories')).toHaveText('160 kcal');
  await page.getByTestId('submit-meal').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('610');

  // Log a multi-plate meal via CLI --items-json and verify live UI update
  const batchItems = JSON.stringify([
    { name: 'Grilled Chicken 200g', calories: 330, proteinG: 62, carbsG: 0, fatG: 7 },
    { name: 'Steamed Rice 1 cup', calories: 205, proteinG: 4, carbsG: 45, fatG: 0 },
    { name: 'Avocado Salad', calories: 165, proteinG: 2, carbsG: 9, fatG: 14 },
  ]);
  const batchOut = JSON.parse(
    runScript('scripts/log-meal.ts', [
      '--slot',
      'lunch',
      '--items-json',
      batchItems,
    ])
  );
  expect(batchOut.meal.calories).toBe(700);
  expect(batchOut.itemsCount).toBe(3);

  await expect(page.getByTestId('calories-consumed')).toHaveText('1310');
  await expect(page.getByTestId('meals-list')).toContainText('Grilled Chicken 200g');
  await expect(page.getByTestId('meals-list')).toContainText('Steamed Rice 1 cup');
  await expect(page.getByTestId('meals-list')).toContainText('Avocado Salad');
});

test('captures meal photo in PWA, auto-fills multi-plate estimates, and saves to Firestore', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  await page.getByTestId('open-add-meal').click();

  // Minimal valid 1x1 PNG buffer simulating an iPhone camera capture
  const pngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  await page.getByTestId('meal-photo-camera-input').setInputFiles({
    name: 'lunch-photo.png',
    mimeType: 'image/png',
    buffer: pngBuffer,
  });

  await expect(page.getByTestId('meal-photo-preview')).toBeVisible();
  await expect(page.getByTestId('modal-combined-calories')).toHaveText('560 kcal');
  await expect(page.getByTestId('plate-name-0')).toHaveValue(
    'Grilled Chicken Breast (180g)'
  );
  await expect(page.getByTestId('plate-name-1')).toHaveValue(
    'Steamed Rice & Avocado'
  );

  await page.getByTestId('submit-meal').click();

  await expect(page.getByTestId('calories-consumed')).toHaveText('560');
  await expect(page.getByTestId('meals-list')).toContainText('Photo Meal Estimate');
  await expect(page.getByTestId('meals-list')).toContainText('AI');

  await page.reload();
  await expect(page.getByTestId('calories-consumed')).toHaveText('560');
  await expect(page.getByTestId('meals-list')).toContainText('Steamed Rice & Avocado');
});

test('accepts iPhone .heic photo files even when browser reports empty MIME type', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  await page.getByTestId('open-add-meal').click();

  // Simulate desktop Chrome providing an empty MIME type for an iPhone .heic file
  await page.getByTestId('meal-photo-library-input').setInputFiles({
    name: 'IMG_4821.HEIC',
    mimeType: '',
    buffer: Buffer.from('000000186674797068656963000000006d69663168656963', 'hex'),
  });

  await expect(page.getByTestId('meal-photo-preview')).toBeVisible();
  await expect(page.getByTestId('meal-title-input')).toHaveValue(
    'iPhone HEIC Meal Estimate'
  );
  await expect(page.getByTestId('modal-combined-calories')).toHaveText('560 kcal');
  await page.getByTestId('submit-meal').click();

  await expect(page.getByTestId('calories-consumed')).toHaveText('560');
  await expect(page.getByTestId('meals-list')).toContainText(
    'iPhone HEIC Meal Estimate'
  );
});

test('generates plates from typed meal text, scales portions (1x -> 2x), and saves to Firestore', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  await page.getByTestId('open-add-meal').click();
  await page.getByTestId('slot-breakfast').click();

  // Type full breakfast description and generate plates via AI
  await page
    .getByTestId('meal-text-ai-input')
    .fill('2 breads, 2 eggs, and 1 coffee');
  await page.getByTestId('analyze-meal-text').click();

  // 180 + 150 + 15 = 345 kcal initially
  await expect(page.getByTestId('plate-name-0')).toHaveValue('2 breads');
  await expect(page.getByTestId('plate-name-1')).toHaveValue('2 eggs');
  await expect(page.getByTestId('plate-name-2')).toHaveValue('1 coffee');
  await expect(page.getByTestId('modal-combined-calories')).toHaveText('345 kcal');

  // Increment Plate 1 (bread) from 1x -> 2x (180 -> 360 kcal, total 525 kcal)
  await page.getByTestId('plate-portion-inc-0').click();
  await expect(page.getByTestId('plate-portion-val-0')).toHaveText('2x');
  await expect(page.getByTestId('plate-calories-0')).toHaveValue('360');
  await expect(page.getByTestId('plate-protein-0')).toHaveValue('12');
  await expect(page.getByTestId('plate-carbs-0')).toHaveValue('68');
  await expect(page.getByTestId('modal-combined-calories')).toHaveText('525 kcal');

  await page.getByTestId('submit-meal').click();

  await expect(page.getByTestId('calories-consumed')).toHaveText('525');
  await expect(page.getByTestId('meals-list')).toContainText('2 breads (2x)');
  await expect(page.getByTestId('meals-list')).toContainText('AI');

  await page.reload();
  await expect(page.getByTestId('calories-consumed')).toHaveText('525');
  await expect(page.getByTestId('meals-list')).toContainText('2 breads (2x)');
});

function formatLocalDateOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

test('displays 7-day nutrition and spending trends with day inspection and monthly pace', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  // Empty state on Trends tab
  await page.getByTestId('tab-trends').click();
  await expect(page.getByTestId('trends-avg-calories')).toHaveText('0 kcal');
  await expect(page.getByTestId('trends-avg-protein')).toHaveText('0g');
  await expect(page.getByTestId('trends-logged-days')).toContainText('0/7 days');
  await expect(page.getByTestId('trends-spend-7d-pen')).toHaveText('S/0.00');
  await expect(page.getByTestId('trends-spend-7d-usd')).toHaveText('$0.00');

  const today = formatLocalDateOffset(0);
  const oneDayAgo = formatLocalDateOffset(1);
  const threeDaysAgo = formatLocalDateOffset(3);
  const fiveDaysAgo = formatLocalDateOffset(5);
  const tenDaysAgo = formatLocalDateOffset(10);

  // Seed meals across 3 days within the 7-day window + 1 meal outside window (10 days ago)
  runScript('scripts/log-meal.ts', [
    '--name',
    'Today Lunch',
    '--slot',
    'lunch',
    '--calories',
    '1800',
    '--protein',
    '140',
    '--carbs',
    '170',
    '--fat',
    '60',
    '--date',
    today,
  ]);
  runScript('scripts/log-meal.ts', [
    '--name',
    'Yesterday Bowl',
    '--slot',
    'dinner',
    '--calories',
    '2100',
    '--protein',
    '160',
    '--carbs',
    '200',
    '--fat',
    '65',
    '--date',
    oneDayAgo,
  ]);
  runScript('scripts/log-meal.ts', [
    '--name',
    'Three Days Ago Plate',
    '--slot',
    'lunch',
    '--calories',
    '2400',
    '--protein',
    '180',
    '--carbs',
    '240',
    '--fat',
    '75',
    '--date',
    threeDaysAgo,
  ]);
  runScript('scripts/log-meal.ts', [
    '--name',
    'Old Meal Outside Window',
    '--slot',
    'lunch',
    '--calories',
    '3000',
    '--protein',
    '200',
    '--carbs',
    '300',
    '--fat',
    '90',
    '--date',
    tenDaysAgo,
  ]);

  // Seed PEN and USD expenses inside 7-day window + 1 outside window (10 days ago)
  runScript('scripts/log-expense.ts', [
    '--merchant',
    'Wong Groceries',
    '--amount',
    '120',
    '--currency',
    'PEN',
    '--category',
    'groceries',
    '--date',
    today,
    '--source',
    'manual',
  ]);
  runScript('scripts/log-expense.ts', [
    '--merchant',
    'Cafe Lima',
    '--amount',
    '45.50',
    '--currency',
    'PEN',
    '--category',
    'food',
    '--date',
    fiveDaysAgo,
    '--source',
    'manual',
  ]);
  runScript('scripts/log-expense.ts', [
    '--merchant',
    'Cloud Sub',
    '--amount',
    '25',
    '--currency',
    'USD',
    '--category',
    'bills',
    '--date',
    oneDayAgo,
    '--source',
    'manual',
  ]);
  runScript('scripts/log-expense.ts', [
    '--merchant',
    'Old Expense Outside 7d',
    '--amount',
    '500',
    '--currency',
    'PEN',
    '--category',
    'shopping',
    '--date',
    tenDaysAgo,
    '--source',
    'manual',
  ]);

  // Log water for today via Calories tab to confirm hydration trend updates live
  await page.getByTestId('tab-calories').click();
  await page.getByTestId('water-add-500').click();
  await expect(page.getByTestId('water-total')).toHaveText('500 / 2500 ml');

  // Switch back to Trends and verify live 7-day aggregations
  await page.getByTestId('tab-trends').click();

  // (1800 + 2100 + 2400) / 3 = 2100 kcal; (140 + 160 + 180) / 3 = 160g
  await expect(page.getByTestId('trends-avg-calories')).toHaveText('2100 kcal');
  await expect(page.getByTestId('trends-avg-protein')).toHaveText('160g');
  await expect(page.getByTestId('trends-logged-days')).toContainText('3/7 days');

  // Inspect a specific past day bar (3 days ago: 2400 kcal, 180g protein)
  await page.getByTestId(`trends-nutrition-day-${threeDaysAgo}`).click();
  await expect(page.getByTestId('trends-nutrition-selected')).toContainText(
    '2400 kcal'
  );
  await expect(page.getByTestId('trends-nutrition-selected')).toContainText(
    'P 180g'
  );

  // Switch nutrition chart metric to Water and inspect today (500 ml)
  await page.getByTestId('trends-metric-water').click();
  await page.getByTestId(`trends-nutrition-day-${today}`).click();
  await expect(page.getByTestId('trends-nutrition-selected')).toContainText(
    '500 ml'
  );

  // 7-day spending totals exclude the 10-days-ago expense
  await expect(page.getByTestId('trends-spend-7d-pen')).toHaveText('S/165.50');
  await expect(page.getByTestId('trends-spend-7d-usd')).toHaveText('$25.00');

  // Top categories and currency toggle on 7-day spending chart
  await expect(page.getByTestId('trends-top-categories')).toContainText(
    'Groceries'
  );
  await expect(page.getByTestId('trends-top-categories')).toContainText(
    'S/120.00'
  );

  await page.getByTestId('trends-spend-currency-usd').click();
  await expect(page.getByTestId('trends-top-categories')).toContainText(
    'Bills & Subscriptions'
  );
  await expect(page.getByTestId('trends-top-categories')).toContainText(
    '$25.00'
  );

  // Monthly pace section renders projected spend
  await expect(page.getByTestId('trends-pace-pen')).toBeVisible();
  await expect(page.getByTestId('trends-pace-usd')).toBeVisible();
});

test('configures push reminders, registers device, and evaluates smart pre-coach CLI reminders', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  // Open Reminders modal and confirm aligned pre-Meal Coach schedule is visible
  await page.getByTestId('open-reminders').click();
  await expect(page.getByTestId('reminders-schedule')).toContainText('9:00 AM');
  await expect(page.getByTestId('reminders-schedule')).toContainText('11:00 AM');
  await expect(page.getByTestId('reminders-schedule')).toContainText('3:00 PM');
  await expect(page.getByTestId('reminders-schedule')).toContainText('5:00 PM');
  await expect(page.getByTestId('reminders-schedule')).toContainText('8:00 PM');

  // Register this device for push notifications (emulator mode)
  await page.getByTestId('enable-push-button').click();
  await expect(page.getByTestId('push-status-badge')).toContainText('Subscribed');
  await expect(page.getByTestId('registered-devices-list')).toContainText(
    'This device'
  );
  await expect(page.getByTestId('toggle-reminders-enabled')).toHaveAttribute(
    'aria-checked',
    'true'
  );

  // Verify persistence across reload
  await page.reload();
  await page.getByTestId('open-reminders').click();
  await expect(page.getByTestId('push-status-badge')).toContainText('Subscribed');
  await expect(page.getByTestId('toggle-reminders-enabled')).toHaveAttribute(
    'aria-checked',
    'true'
  );

  // Morning hydration nudge (9:00 AM): water is 0 ml -> triggers water-only reminder
  const morningDue = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'morning', '--dry-run'])
  );
  expect(morningDue.status).toBe('dry_run');
  expect(morningDue.reasons).toEqual(['water']);
  expect(morningDue.deviceCount).toBe(1);

  // Breakfast check (11:00 AM, 1 hr before 12:00 PM Lunch Coach): neither breakfast nor water logged
  const breakfastDue = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'breakfast', '--dry-run'])
  );
  expect(breakfastDue.status).toBe('dry_run');
  expect(breakfastDue.reasons).toEqual(['meal', 'water']);
  expect(breakfastDue.notification.body).toContain('12:00 PM');

  // Log breakfast + 1000 ml water -> both morning and breakfast checks skip as on-track
  runScript('scripts/log-meal.ts', [
    '--name',
    'Oats & Eggs',
    '--slot',
    'breakfast',
    '--calories',
    '420',
    '--protein',
    '28',
    '--carbs',
    '46',
    '--fat',
    '12',
  ]);
  await page.getByTestId('close-reminders').click();
  await page.getByTestId('water-add-500').click();
  await page.getByTestId('water-add-500').click();
  await expect(page.getByTestId('water-total')).toHaveText('1000 / 2500 ml');

  const morningOnTrack = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'morning', '--dry-run'])
  );
  expect(morningOnTrack.status).toBe('skipped_on_track');

  const breakfastOnTrack = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'breakfast', '--dry-run'])
  );
  expect(breakfastOnTrack.status).toBe('skipped_on_track');

  // Lunch check (5:00 PM, 1 hr before 6:00 PM Dinner Coach): lunch missing + water (1000 ml < 1875 ml target)
  const lunchDue = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'lunch', '--dry-run'])
  );
  expect(lunchDue.status).toBe('dry_run');
  expect(lunchDue.reasons).toEqual(['meal', 'water']);
  expect(lunchDue.notification.body).toContain('6:00 PM');

  // Evening dinner check (8:00 PM): evening wrap-up does not reference stale 9:00 PM coach
  const dinnerDue = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'dinner', '--dry-run'])
  );
  expect(dinnerDue.status).toBe('dry_run');
  expect(dinnerDue.reasons).toEqual(['meal', 'water']);
  expect(dinnerDue.notification.body).toContain('Evening check-in');

  // Toggle meal reminders OFF -> lunch check should only remind about water
  await page.getByTestId('open-reminders').click();
  await page.getByTestId('toggle-meal-reminders').click();
  await expect(page.getByTestId('toggle-meal-reminders')).toHaveAttribute(
    'aria-checked',
    'false'
  );

  const lunchWaterOnly = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'lunch', '--dry-run'])
  );
  expect(lunchWaterOnly.status).toBe('dry_run');
  expect(lunchWaterOnly.reasons).toEqual(['water']);

  // Toggle master reminders OFF -> CLI skips as disabled
  await page.getByTestId('toggle-reminders-enabled').click();
  await expect(page.getByTestId('toggle-reminders-enabled')).toHaveAttribute(
    'aria-checked',
    'false'
  );

  const disabledOut = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'lunch', '--dry-run'])
  );
  expect(disabledOut.status).toBe('skipped_disabled');

  // Disable push on this device -> removes device from Firestore
  await page.getByTestId('disable-push-button').click();
  await expect(page.getByTestId('push-status-badge')).toContainText(
    'Not subscribed'
  );
});

test('syncs Fitbit Air activity, sleep, resting HR, and HRV into Calories, Trends, and daily summary', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  const today = formatLocalDateOffset(0);
  const yesterday = formatLocalDateOffset(1);
  const twoDaysAgo = formatLocalDateOffset(2);

  // Sync 3 days of Fitbit Air rollups via sync-health CLI using fixture payload
  const fixture = JSON.stringify([
    {
      date: today,
      steps: 8450,
      caloriesBurned: 2380,
      activeCalories: 640,
      activeZoneMinutes: 42,
      sleepMinutes: 450,
      restingHeartRateBpm: 58,
      hrvMs: 64,
      workouts: [
        { name: 'Strength Training', durationMin: 45, caloriesKcal: 320 },
      ],
    },
    {
      date: yesterday,
      steps: 10200,
      caloriesBurned: 2620,
      activeCalories: 810,
      activeZoneMinutes: 58,
      sleepMinutes: 420,
      restingHeartRateBpm: 60,
      hrvMs: 56,
      workouts: [{ name: 'Run', durationMin: 35, caloriesKcal: 410 }],
    },
    {
      date: twoDaysAgo,
      steps: 6850,
      caloriesBurned: 2200,
      activeCalories: 490,
      activeZoneMinutes: 20,
      sleepMinutes: 480,
      restingHeartRateBpm: 56,
      hrvMs: 68,
      workouts: [],
    },
  ]);

  const syncOut = JSON.parse(
    runScript('scripts/sync-health.ts', ['--fixture-json', fixture])
  );
  expect(syncOut.status).toBe('synced');
  expect(syncOut.daysSynced).toBe(3);

  // Real-time update on Calories tab without reload
  await expect(page.getByTestId('health-card')).toBeVisible();
  await expect(page.getByTestId('health-steps')).toContainText('8,450');
  await expect(page.getByTestId('health-calories-burned')).toContainText(
    '2,380'
  );
  await expect(page.getByTestId('health-active-minutes')).toContainText('42');
  await expect(page.getByTestId('health-sleep')).toContainText('7h 30m');
  await expect(page.getByTestId('health-rhr')).toContainText('58 bpm');
  await expect(page.getByTestId('health-hrv')).toContainText('64 ms');
  await expect(page.getByTestId('health-workouts')).toContainText(
    'Strength Training'
  );

  // Ensure logging water still preserves synced health data across reload
  await page.getByTestId('water-add-250').click();
  await expect(page.getByTestId('water-total')).toHaveText('250 / 2500 ml');
  await page.reload();
  await expect(page.getByTestId('health-rhr')).toContainText('58 bpm');
  await expect(page.getByTestId('health-hrv')).toContainText('64 ms');

  // Verify daily-summary CLI exposes Fitbit Air health data for Meal Coach
  const summary = JSON.parse(runScript('scripts/daily-summary.ts', []));
  expect(summary.health.steps).toBe(8450);
  expect(summary.health.caloriesBurned).toBe(2380);
  expect(summary.health.sleepMinutes).toBe(450);
  expect(summary.health.restingHeartRateBpm).toBe(58);
  expect(summary.health.hrvMs).toBe(64);
  expect(summary.health.workouts).toHaveLength(1);

  // Switch to Trends tab and verify 7-day Activity & Recovery averages
  // Avg steps: (8450 + 10200 + 6850) / 3 = 8500
  // Avg burned: (2380 + 2620 + 2200) / 3 = 2400
  // Avg sleep: (450 + 420 + 480) / 3 = 450m = 7h 30m
  // Avg RHR: (58 + 60 + 56) / 3 = 58 bpm; Avg HRV: (64 + 56 + 68) / 3 = 63 ms
  await page.getByTestId('tab-trends').click();
  await expect(page.getByTestId('trends-health-section')).toBeVisible();
  await expect(page.getByTestId('trends-avg-steps')).toContainText('8,500');
  await expect(page.getByTestId('trends-avg-burned')).toContainText('2,400');
  await expect(page.getByTestId('trends-avg-sleep')).toContainText('7h 30m');
  await expect(page.getByTestId('trends-avg-rhr')).toContainText('58 bpm');
  await expect(page.getByTestId('trends-avg-hrv')).toContainText('63 ms');

  // Switch chart metric to HRV and inspect yesterday (56 ms, 60 bpm)
  await page.getByTestId('trends-health-metric-hrv').click();
  await page.getByTestId(`trends-health-day-${yesterday}`).click();
  await expect(page.getByTestId('trends-health-selected')).toContainText(
    '56 ms'
  );
  await expect(page.getByTestId('trends-health-selected')).toContainText(
    '60 bpm'
  );
});

test('shows pre-meal coach schedule (7:00 AM, 12:00 PM, 6:00 PM), switches meal previews, and reports loggedSlots', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('sign-in-button').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('0');

  // Confirm updated pre-meal schedule header
  await expect(page.getByTestId('coach-schedule')).toHaveText(
    '7:00 AM · 12:00 PM · 6:00 PM'
  );
  await expect(page.getByTestId('coach-upcoming-label')).toBeVisible();

  // Switch between Breakfast, Lunch, and Dinner suggestions before each meal
  await page.getByTestId('coach-slot-breakfast').click();
  await expect(page.getByTestId('coach-suggestions')).toContainText(
    'Egg White & Spinach Omelette + Toast'
  );

  await page.getByTestId('coach-slot-lunch').click();
  await expect(page.getByTestId('coach-suggestions')).toContainText(
    'Grilled Chicken & Quinoa Bowl'
  );

  await page.getByTestId('coach-slot-dinner').click();
  await expect(page.getByTestId('coach-suggestions')).toContainText(
    'Salmon, Avocado & Brown Rice'
  );

  // Quick Log a dinner suggestion and verify it saves into the Dinner slot
  await page
    .getByTestId('coach-suggestions')
    .getByRole('button', { name: 'Quick Log' })
    .first()
    .click();

  await expect(page.getByTestId('meals-list')).toContainText('Dinner');

  // Save a coach note via CLI and confirm updated timestamp renders in UI
  runScript('scripts/log-meal.ts', [
    '--coach-note',
    'Pre-dinner check: aim for 550 kcal and 45g protein tonight.',
  ]);
  await expect(page.getByTestId('coach-note')).toContainText(
    'Pre-dinner check: aim for 550 kcal'
  );
  await expect(page.getByTestId('coach-updated-at')).toContainText('Updated');

  // Verify daily-summary CLI includes loggedSlots, meals list, and localTime
  const summary = JSON.parse(runScript('scripts/daily-summary.ts', []));
  expect(summary.loggedSlots).toContain('dinner');
  expect(summary.meals).toHaveLength(1);
  expect(summary.meals[0].slot).toBe('dinner');
  expect(summary.localTime).toMatch(/^\d{2}:\d{2}$/);
});

test('supports FROGGO_TIMEZONE on UTC hosts and validates cloud automation env vars', async () => {
  // Run daily-summary on a simulated UTC cloud container targeting two distant timezones
  const limaSummary = JSON.parse(
    runScript('scripts/daily-summary.ts', [], {
      TZ: 'UTC',
      FROGGO_TIMEZONE: 'America/Lima',
    })
  );
  const tokyoSummary = JSON.parse(
    runScript('scripts/daily-summary.ts', [], {
      TZ: 'UTC',
      FROGGO_TIMEZONE: 'Asia/Tokyo',
    })
  );

  expect(limaSummary.localTime).toMatch(/^\d{2}:\d{2}$/);
  expect(tokyoSummary.localTime).toMatch(/^\d{2}:\d{2}$/);
  // Lima (UTC-5) and Tokyo (UTC+9) are 14 hours apart, so localTime must differ
  expect(limaSummary.localTime).not.toBe(tokyoSummary.localTime);

  const expectedLimaDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  expect(limaSummary.date).toBe(expectedLimaDate);

  // Verify sync-health civil date shifting has no UTC-vs-Lima off-by-one error
  const syncDryRun = JSON.parse(
    runScript(
      'scripts/sync-health.ts',
      [
        '--days',
        '3',
        '--date',
        '2026-03-01',
        '--dry-run',
        '--fixture-json',
        JSON.stringify([{ date: '2026-03-01', steps: 5000 }]),
      ],
      {
        TZ: 'UTC',
        FROGGO_TIMEZONE: 'America/Lima',
      }
    )
  );
  expect(syncDryRun.range).toEqual({
    startDate: '2026-02-27',
    endDate: '2026-03-01',
  });

  // Verify send-reminder uses FROGGO_TIMEZONE date even when host TZ is UTC
  const reminderOut = JSON.parse(
    runScript('scripts/send-reminder.ts', ['--slot', 'auto', '--dry-run'], {
      TZ: 'UTC',
      FROGGO_TIMEZONE: 'America/Lima',
    })
  );
  expect(reminderOut.date).toBe(expectedLimaDate);

  // Verify doctor --cloud validates base64-encoded service account, OAuth client, refresh token, and timezone
  const fakeSaB64 = Buffer.from(
    JSON.stringify({
      project_id: 'cloud-test-project',
      client_email: 'bot@cloud-test-project.iam.gserviceaccount.com',
      private_key:
        '-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n',
    }),
    'utf-8'
  ).toString('base64');
  const fakeOauthB64 = Buffer.from(
    JSON.stringify({
      installed: {
        client_id: '12345.apps.googleusercontent.com',
        client_secret: 'fake-secret',
      },
    }),
    'utf-8'
  ).toString('base64');

  const cloudDoctor = JSON.parse(
    runScript('scripts/doctor.ts', ['--cloud', '--json'], {
      FIRESTORE_EMULATOR_HOST: undefined,
      FIREBASE_PROJECT_ID: undefined,
      TZ: 'America/Lima',
      FROGGO_TIMEZONE: undefined,
      FIREBASE_SERVICE_ACCOUNT_JSON: fakeSaB64,
      GOOGLE_HEALTH_OAUTH_CLIENT_JSON: fakeOauthB64,
      GOOGLE_HEALTH_REFRESH_TOKEN: '1//0g-fake-refresh-token',
    })
  );
  expect(cloudDoctor.ok).toBe(true);
  expect(cloudDoctor.mode).toBe('cloud');
  expect(
    cloudDoctor.checks.every((c: { status: string }) => c.status === 'PASS')
  ).toBe(true);
});

async function seedDayWater(dateKey: string, waterMl: number) {
  const res = await fetch(
    `http://${FIRESTORE_EMULATOR}/v1/projects/${PROJECT_ID}/databases/(default)/documents/days/${dateKey}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer owner',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          date: { stringValue: dateKey },
          waterMl: { integerValue: String(waterMl) },
          updatedAt: { stringValue: new Date().toISOString() },
        },
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to seed day water: ${res.status} ${res.statusText}`);
  }
}

test('tracks strict calorie+water goal streak and triggers Interbank penalty vault reallocation', async ({
  page,
}) => {
  const today = formatLocalDateOffset(0);
  const yesterday = formatLocalDateOffset(1);
  const twoDaysAgo = formatLocalDateOffset(2);

  // Seed 2 consecutive completed prior days (meals <= 2100 kcal AND water >= 2500 ml, no protein needed)
  await seedDayWater(yesterday, 2500);
  runScript('scripts/log-meal.ts', [
    '--name',
    'Yesterday Meals',
    '--slot',
    'lunch',
    '--calories',
    '1900',
    '--protein',
    '40',
    '--date',
    yesterday,
  ]);
  await seedDayWater(twoDaysAgo, 2600);
  runScript('scripts/log-meal.ts', [
    '--name',
    'Two Days Ago Meals',
    '--slot',
    'lunch',
    '--calories',
    '2050',
    '--protein',
    '30',
    '--date',
    twoDaysAgo,
  ]);

  await page.goto('/');
  await page.getByTestId('sign-in-button').click();

  // Carried 2-day streak is shown while today is in progress
  await expect(page.getByTestId('streak-count')).toHaveText('2-Day Streak');
  await expect(page.getByTestId('streak-status-badge')).toHaveText('In Progress');
  await expect(page.getByTestId('streak-pledge')).toContainText('S/25.00');
  await expect(page.getByTestId('streak-pledge')).toContainText(
    'Interbank Alcancía'
  );
  await expect(page.getByTestId('commitment-alert')).toHaveCount(0);

  // Log meal under goal (low protein still counts since streak is calories + water only)
  await page.getByTestId('open-add-meal').click();
  await page.getByTestId('plate-name-0').fill('Light Lunch Bowl');
  await page.getByTestId('plate-calories-0').fill('1500');
  await page.getByTestId('plate-protein-0').fill('25');
  await page.getByTestId('submit-meal').click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('1500');

  // Water goal not met yet -> streak remains 2
  await expect(page.getByTestId('streak-count')).toHaveText('2-Day Streak');

  // Hit 2500 ml water goal -> streak extends to 3 and persists across reload
  for (let i = 0; i < 5; i += 1) {
    await page.getByTestId('water-add-500').click();
  }
  await expect(page.getByTestId('water-total')).toHaveText('2500 / 2500 ml');
  await expect(page.getByTestId('streak-count')).toHaveText('3-Day Streak');
  await expect(page.getByTestId('streak-status-badge')).toHaveText('Today Done');

  await page.reload();
  await expect(page.getByTestId('streak-count')).toHaveText('3-Day Streak');

  // Exceed calories (1500 + 900 = 2400 > 2100) -> strict reset to 0 + pending Interbank penalty
  await page.getByTestId('open-add-meal').click();
  await page.getByTestId('plate-name-0').fill('Late Burger & Fries');
  await page.getByTestId('plate-calories-0').fill('900');
  await page.getByTestId('submit-meal').click();

  await expect(page.getByTestId('calories-consumed')).toHaveText('2400');
  await expect(page.getByTestId('streak-count')).toHaveText('0-Day Streak');
  await expect(page.getByTestId('streak-status-badge')).toHaveText('Streak Reset');
  await expect(page.getByTestId('commitment-alert')).toBeVisible();
  await expect(page.getByTestId('commitment-alert')).toContainText(
    'Move S/25.00 to Interbank Alcancía'
  );
  await expect(page.getByTestId('commitment-alert')).toContainText('+300 kcal');

  // Expenses tab reflects pending penalty in Interbank Vault and reduces effective PEN budget
  await page.getByTestId('tab-expenses').click();
  await expect(page.getByTestId('expenses-total-pen')).toHaveText('S/0.00');
  await expect(page.getByTestId('pen-effective-budget')).toHaveText(
    'Effective budget S/2475.00'
  );
  await expect(page.getByTestId('penalty-vault-total')).toHaveText('S/25.00');
  await expect(page.getByTestId(`vault-confirm-${today}`)).toBeVisible();

  // Deleting excess meal while penalty is still pending clears the pending penalty
  await page.getByTestId('tab-calories').click();
  await page.getByRole('button', { name: 'Delete Late Burger & Fries' }).click();
  await expect(page.getByTestId('calories-consumed')).toHaveText('1500');
  await expect(page.getByTestId('commitment-alert')).toHaveCount(0);
  await expect(page.getByTestId('streak-count')).toHaveText('3-Day Streak');

  await page.getByTestId('tab-expenses').click();
  await expect(page.getByTestId('penalty-vault-total')).toHaveText('S/0.00');
  await expect(page.getByTestId('pen-effective-budget')).toHaveText(
    'Budget S/2500.00'
  );

  // Exceed calories again and confirm transfer in Interbank -> settles and persists
  await page.getByTestId('tab-calories').click();
  await page.getByTestId('open-add-meal').click();
  await page.getByTestId('plate-name-0').fill('Pizza Night');
  await page.getByTestId('plate-calories-0').fill('850');
  await page.getByTestId('submit-meal').click();

  await expect(page.getByTestId('commitment-alert')).toBeVisible();
  await page.getByTestId('confirm-penalty-transfer').click();
  await expect(page.getByTestId('penalty-settled-badge')).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('penalty-settled-badge')).toBeVisible();

  await page.getByTestId('tab-expenses').click();
  await expect(page.getByTestId('penalty-vault-total')).toHaveText('S/25.00');
  await expect(page.getByTestId(`vault-settled-${today}`)).toBeVisible();
  await expect(page.getByTestId('pen-effective-budget')).toHaveText(
    'Effective budget S/2475.00'
  );
  await expect(page.getByTestId('expenses-total-pen')).toHaveText('S/0.00');

  // Configure penalty amount and destination in Goals modal
  await page.getByTestId('open-goals').click();
  await page.getByTestId('goal-penalty-amount-input').fill('40');
  await page.getByTestId('goal-penalty-destination-input').fill('Interbank Savings');
  await page.getByTestId('save-goals').click();
  await expect(page.getByTestId('save-goals')).toHaveCount(0);

  await page.reload();
  await page.getByTestId('tab-calories').click();
  await expect(page.getByTestId('streak-pledge')).toContainText('S/40.00');
  await expect(page.getByTestId('streak-pledge')).toContainText(
    'Interbank Savings'
  );
});
