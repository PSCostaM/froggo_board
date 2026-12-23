import { readFileSync } from 'node:fs';
import {
  getAdminDb,
  getLocalDateKey,
  parseArgs,
  sanitizeText,
} from './firebase-admin.ts';

const VALID_SLOTS = new Set(['breakfast', 'lunch', 'dinner', 'snack']);
const VALID_SOURCES = new Set(['manual', 'antigravity-chat', 'automation']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface RawItem {
  name?: unknown;
  calories?: unknown;
  proteinG?: unknown;
  carbsG?: unknown;
  fatG?: unknown;
}

interface CleanItem {
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

function printHelp() {
  console.log(`Usage: pnpm exec tsx scripts/log-meal.ts [options]

Options:
  --name <string>         Meal title (1-120 chars; auto-generated when --items-json is used)
  --slot <slot>           breakfast | lunch | dinner | snack (default: lunch)
  --calories <number>     Calories in kcal (0-5000, single-item mode)
  --protein <number>      Protein in grams (0-500, default: 0)
  --carbs <number>        Carbs in grams (0-500, default: 0)
  --fat <number>          Fat in grams (0-500, default: 0)
  --items-json <json>     JSON array of plates: [{"name":"Eggs","calories":160,"proteinG":12,"carbsG":2,"fatG":11}]
  --items-file <path>     Path to a JSON file containing an array of plates
  --date <YYYY-MM-DD>     Target date (default: today)
  --source <source>       antigravity-chat | automation | manual (default: antigravity-chat)
  --coach-note <string>   Optional 3-hour coach recommendation saved to days/{date}
  --help                  Show this message`);
}

function parseAndValidateItems(rawJson: string): CleanItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON provided to --items-json / --items-file.');
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 20) {
    throw new Error('Items must be a non-empty JSON array of 1 to 20 plates.');
  }

  return parsed.map((entry, idx) => {
    const item = entry as RawItem;
    const name =
      typeof item.name === 'string' ? sanitizeText(item.name, 120) : '';
    const calories = Number(item.calories);
    const proteinG = Number(item.proteinG ?? 0);
    const carbsG = Number(item.carbsG ?? 0);
    const fatG = Number(item.fatG ?? 0);

    if (!name) throw new Error(`Plate #${idx + 1} requires a non-empty name.`);
    if (!Number.isFinite(calories) || calories < 0 || calories > 5000) {
      throw new Error(`Plate #${idx + 1} calories must be between 0 and 5000.`);
    }
    for (const [label, val] of [
      ['proteinG', proteinG],
      ['carbsG', carbsG],
      ['fatG', fatG],
    ] as const) {
      if (!Number.isFinite(val) || val < 0 || val > 500) {
        throw new Error(`Plate #${idx + 1} ${label} must be between 0 and 500.`);
      }
    }

    return {
      name,
      calories: Math.round(calories),
      proteinG: Math.round(proteinG),
      carbsG: Math.round(carbsG),
      fatG: Math.round(fatG),
    };
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const dateKey =
    typeof args.date === 'string' ? args.date : getLocalDateKey();
  if (!DATE_RE.test(dateKey)) {
    throw new Error(`Invalid --date "${dateKey}". Use YYYY-MM-DD.`);
  }

  const db = getAdminDb();
  const nowIso = new Date().toISOString();
  const result: Record<string, unknown> = { date: dateKey };

  if (typeof args['coach-note'] === 'string') {
    const coachNote = sanitizeText(args['coach-note'], 500);
    if (!coachNote) {
      throw new Error('--coach-note cannot be empty.');
    }
    const dayRef = db.doc(`days/${dateKey}`);
    const existing = await dayRef.get();
    const currentWater =
      existing.exists && typeof existing.data()?.waterMl === 'number'
        ? existing.data()!.waterMl
        : 0;
    await dayRef.set(
      {
        date: dateKey,
        waterMl: currentWater,
        coachNote,
        coachUpdatedAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    result.coachNoteSaved = true;
  }

  const hasBatchItems =
    typeof args['items-json'] === 'string' ||
    typeof args['items-file'] === 'string';

  if (hasBatchItems || typeof args.name === 'string') {
    const slot = typeof args.slot === 'string' ? args.slot : 'lunch';
    const source =
      typeof args.source === 'string' ? args.source : 'antigravity-chat';

    if (!VALID_SLOTS.has(slot)) throw new Error(`Invalid --slot "${slot}".`);
    if (!VALID_SOURCES.has(source))
      throw new Error(`Invalid --source "${source}".`);

    if (hasBatchItems) {
      const rawJson =
        typeof args['items-file'] === 'string'
          ? readFileSync(args['items-file'], 'utf-8')
          : (args['items-json'] as string);
      const items = parseAndValidateItems(rawJson);

      const totals = items.reduce(
        (acc, item) => ({
          calories: acc.calories + item.calories,
          proteinG: acc.proteinG + item.proteinG,
          carbsG: acc.carbsG + item.carbsG,
          fatG: acc.fatG + item.fatG,
        }),
        { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
      );

      if (totals.calories > 5000) {
        throw new Error('Combined meal calories cannot exceed 5000.');
      }
      if (totals.proteinG > 500 || totals.carbsG > 500 || totals.fatG > 500) {
        throw new Error('Combined macro grams cannot exceed 500.');
      }

      const name =
        typeof args.name === 'string' && sanitizeText(args.name, 120)
          ? sanitizeText(args.name, 120)
          : sanitizeText(items.map((i) => i.name).join(' + '), 120);

      const docRef = await db.collection(`days/${dateKey}/meals`).add({
        name,
        slot,
        calories: totals.calories,
        proteinG: totals.proteinG,
        carbsG: totals.carbsG,
        fatG: totals.fatG,
        items,
        source,
        createdAt: nowIso,
      });

      result.mealId = docRef.id;
      result.itemsCount = items.length;
      result.meal = { name, slot, ...totals };
    } else {
      const name = sanitizeText(args.name as string, 120);
      const calories = Number(args.calories);
      const proteinG = Number(args.protein ?? 0);
      const carbsG = Number(args.carbs ?? 0);
      const fatG = Number(args.fat ?? 0);

      if (!name) throw new Error('--name is required.');
      if (!Number.isFinite(calories) || calories < 0 || calories > 5000) {
        throw new Error('--calories must be a number between 0 and 5000.');
      }
      for (const [label, val] of [
        ['protein', proteinG],
        ['carbs', carbsG],
        ['fat', fatG],
      ] as const) {
        if (!Number.isFinite(val) || val < 0 || val > 500) {
          throw new Error(`--${label} must be a number between 0 and 500.`);
        }
      }

      const docRef = await db.collection(`days/${dateKey}/meals`).add({
        name,
        slot,
        calories: Math.round(calories),
        proteinG: Math.round(proteinG),
        carbsG: Math.round(carbsG),
        fatG: Math.round(fatG),
        source,
        createdAt: nowIso,
      });
      result.mealId = docRef.id;
      result.meal = { name, slot, calories: Math.round(calories) };
    }
  }

  if (!result.mealId && !result.coachNoteSaved) {
    throw new Error(
      'Provide --items-json, --name (with --calories), or --coach-note.'
    );
  }

  console.log(JSON.stringify(result));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
