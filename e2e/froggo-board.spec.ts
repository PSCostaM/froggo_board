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

function runScript(scriptPath: string, args: string[]): string {
  return execFileSync('pnpm', ['exec', 'tsx', scriptPath, ...args], {
    env: {
      ...process.env,
      FIRESTORE_EMULATOR_HOST: FIRESTORE_EMULATOR,
      FIREBASE_PROJECT_ID: PROJECT_ID,
    },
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

  // Simulate 6:30 AM Gmail expense scan running twice with the same message ID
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
