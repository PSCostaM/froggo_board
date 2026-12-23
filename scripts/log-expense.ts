import {
  getAdminDb,
  getLocalDateKey,
  parseArgs,
  sanitizeText,
} from './firebase-admin.ts';

const VALID_CURRENCIES = new Set(['PEN', 'USD']);
const VALID_CATEGORIES = new Set([
  'food',
  'transport',
  'groceries',
  'bills',
  'health',
  'shopping',
  'other',
]);
const VALID_SOURCES = new Set(['manual', 'gmail-auto']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function printHelp() {
  console.log(`Usage: pnpm exec tsx scripts/log-expense.ts [options]

Options:
  --merchant <string>     Merchant or payee name (1-120 chars, required)
  --amount <number>       Positive amount (0.01 - 1000000, required)
  --currency <PEN|USD>    Currency code (required)
  --category <category>   food | groceries | transport | bills | health | shopping | other (default: other)
  --date <YYYY-MM-DD>     Transaction date (default: today)
  --notes <string>        Optional note (max 240 chars)
  --source <source>       gmail-auto | manual (default: gmail-auto)
  --message-id <string>   Gmail message ID for idempotent deduplication
  --help                  Show this message`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const merchant =
    typeof args.merchant === 'string' ? sanitizeText(args.merchant, 120) : '';
  const amount = Number(args.amount);
  const currency =
    typeof args.currency === 'string' ? args.currency.toUpperCase() : '';
  const category =
    typeof args.category === 'string' ? args.category.toLowerCase() : 'other';
  const date = typeof args.date === 'string' ? args.date : getLocalDateKey();
  const source =
    typeof args.source === 'string' ? args.source : 'gmail-auto';
  const notes =
    typeof args.notes === 'string' ? sanitizeText(args.notes, 240) : undefined;
  const messageId =
    typeof args['message-id'] === 'string'
      ? args['message-id'].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100)
      : undefined;

  if (!merchant) throw new Error('--merchant is required.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
    throw new Error('--amount must be between 0.01 and 1000000.');
  }
  if (!VALID_CURRENCIES.has(currency)) {
    throw new Error('--currency must be PEN or USD.');
  }
  if (!VALID_CATEGORIES.has(category)) {
    throw new Error(`Invalid --category "${category}".`);
  }
  if (!DATE_RE.test(date)) {
    throw new Error(`Invalid --date "${date}". Use YYYY-MM-DD.`);
  }
  if (!VALID_SOURCES.has(source)) {
    throw new Error(`Invalid --source "${source}".`);
  }

  const db = getAdminDb();
  const payload = {
    monthKey: date.slice(0, 7),
    date,
    merchant,
    category,
    amount: Math.round(amount * 100) / 100,
    currency,
    ...(notes ? { notes } : {}),
    source,
    ...(messageId ? { sourceMessageId: messageId } : {}),
    createdAt: new Date().toISOString(),
  };

  if (messageId) {
    const docId = `gmail_${messageId}`;
    const ref = db.collection('expenses').doc(docId);
    const snap = await ref.get();
    if (snap.exists) {
      console.log(
        JSON.stringify({ status: 'duplicate_skipped', expenseId: docId })
      );
      return;
    }
    await ref.set(payload);
    console.log(JSON.stringify({ status: 'created', expenseId: docId }));
    return;
  }

  const ref = await db.collection('expenses').add(payload);
  console.log(JSON.stringify({ status: 'created', expenseId: ref.id }));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
