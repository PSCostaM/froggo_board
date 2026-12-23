import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  Schema,
  type Part,
} from 'firebase/ai';
import { app, USE_EMULATORS } from './firebase';
import type { MealItem, MealSlot } from '../types/models';

export interface AnalyzedMealResult {
  title?: string;
  items: MealItem[];
}

const IMAGE_EXT_MIME: Record<string, string> = {
  heic: 'image/heic',
  heif: 'image/heif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

const MEAL_ANALYSIS_SCHEMA = Schema.object({
  properties: {
    title: Schema.string({
      description: 'Short overall meal title (max 80 characters)',
    }),
    items: Schema.array({
      description: 'Individual plates or distinct food items in the meal',
      items: Schema.object({
        properties: {
          name: Schema.string({
            description: 'Concise food item name with portion (e.g. "2 Slices of Bread")',
          }),
          calories: Schema.integer({
            description: 'Estimated calories in kcal (0-5000)',
          }),
          proteinG: Schema.integer({
            description: 'Estimated protein in grams (0-500)',
          }),
          carbsG: Schema.integer({
            description: 'Estimated carbohydrates in grams (0-500)',
          }),
          fatG: Schema.integer({
            description: 'Estimated fat in grams (0-500)',
          }),
        },
        required: ['name', 'calories', 'proteinG', 'carbsG', 'fatG'],
      }),
    }),
  },
  required: ['items'],
});

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx === -1 ? '' : name.slice(idx + 1).toLowerCase();
}

export function isHeicFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  return (
    ext === 'heic' ||
    ext === 'heif' ||
    file.type === 'image/heic' ||
    file.type === 'image/heif'
  );
}

export function resolveImageMimeType(file: File): string {
  if (file.type && file.type.startsWith('image/')) {
    return file.type;
  }
  const ext = getFileExtension(file.name);
  return IMAGE_EXT_MIME[ext] || '';
}

export function isSupportedMealImage(file: File): boolean {
  return Boolean(resolveImageMimeType(file));
}

function readBlobAsBase64(
  blob: Blob,
  fallbackMime: string
): Promise<{ data: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Could not read photo file.'));
        return;
      }
      resolve({
        data: result.slice(commaIdx + 1),
        mimeType: blob.type || fallbackMime || 'image/jpeg',
      });
    };
    reader.onerror = () => reject(new Error('Failed to read photo file.'));
    reader.readAsDataURL(blob);
  });
}

async function compressBlobToJpeg(
  blob: Blob,
  maxDimension = 1024,
  quality = 0.8
): Promise<{ blob: Blob; data: string; mimeType: string } | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );

    return {
      blob: jpegBlob ?? blob,
      data: base64,
      mimeType: 'image/jpeg',
    };
  } catch {
    return null;
  }
}

async function prepareImageForVision(
  file: File,
  onPreviewReady?: (blob: Blob) => void
): Promise<{ data: string; mimeType: string }> {
  const nativeCompressed = await compressBlobToJpeg(file);
  if (nativeCompressed) {
    onPreviewReady?.(nativeCompressed.blob);
    return {
      data: nativeCompressed.data,
      mimeType: nativeCompressed.mimeType,
    };
  }

  const maxBytes = 15 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(
      'Photo is larger than 15 MB. Try a smaller image or take it from iPhone Safari.'
    );
  }
  return readBlobAsBase64(file, resolveImageMimeType(file) || 'image/jpeg');
}

function clampItem(raw: Partial<MealItem>): MealItem | null {
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!name) return null;
  const clamp = (val: unknown, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(max, Math.round(n)));
  };
  return {
    name,
    calories: clamp(raw.calories, 5000),
    proteinG: clamp(raw.proteinG, 500),
    carbsG: clamp(raw.carbsG, 500),
    fatG: clamp(raw.fatG, 500),
  };
}

async function runStructuredMealAnalysis(
  parts: (string | Part)[]
): Promise<AnalyzedMealResult> {
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  let lastError: unknown;

  for (const modelName of candidateModels) {
    try {
      const model = getGenerativeModel(
        ai,
        {
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: MEAL_ANALYSIS_SCHEMA,
            temperature: 0.2,
          },
        },
        { timeout: 25000 }
      );

      const response = await model.generateContent(parts);
      const parsed = JSON.parse(response.response.text()) as {
        title?: unknown;
        items?: Partial<MealItem>[];
      };

      const items = (Array.isArray(parsed.items) ? parsed.items : [])
        .map(clampItem)
        .filter((item): item is MealItem => item !== null)
        .slice(0, 20);

      if (items.length === 0) {
        throw new Error(
          'No food items were detected. Try describing each plate more clearly.'
        );
      }

      const title =
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim().slice(0, 120)
          : undefined;

      return { title, items };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryableModel =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('quota') ||
        msg.includes('404') ||
        msg.includes('not found');
      if (!isRetryableModel) {
        break;
      }
    }
  }

  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  const code = (lastError as { code?: string } | undefined)?.code;
  if (code === 'api-not-enabled' || msg.includes('SERVICE_DISABLED')) {
    throw new Error(
      'Enable Firebase AI Logic (Gemini Developer API) in Firebase Console → Build → AI Logic.'
    );
  }
  if (msg.includes('App Check')) {
    throw new Error(
      'Firebase App Check blocked this request. Check that App Check is registered and no ad blocker is blocking Google reCAPTCHA.'
    );
  }
  if (
    msg.toLowerCase().includes('abort') ||
    msg.toLowerCase().includes('timeout')
  ) {
    throw new Error('Gemini analysis timed out after 25s. Please try again.');
  }
  throw new Error(msg || 'Failed to analyze meal.');
}

export async function analyzeMealPhoto(
  file: File,
  slot: MealSlot,
  options?: {
    onPreviewReady?: (blob: Blob) => void;
    onStatus?: (message: string) => void;
  }
): Promise<AnalyzedMealResult> {
  if (!isSupportedMealImage(file)) {
    throw new Error('Please choose a JPEG, PNG, WebP, or HEIC image file.');
  }

  if (USE_EMULATORS) {
    await readBlobAsBase64(file, resolveImageMimeType(file));
    return {
      title: isHeicFile(file) ? 'iPhone HEIC Meal Estimate' : 'Photo Meal Estimate',
      items: [
        {
          name: 'Grilled Chicken Breast (180g)',
          calories: 295,
          proteinG: 55,
          carbsG: 0,
          fatG: 6,
        },
        {
          name: 'Steamed Rice & Avocado',
          calories: 265,
          proteinG: 5,
          carbsG: 42,
          fatG: 9,
        },
      ],
    };
  }

  options?.onStatus?.('Preparing photo...');
  const imagePart = await prepareImageForVision(file, options?.onPreviewReady);

  options?.onStatus?.('Analyzing plates with Gemini...');
  const prompt = [
    `Analyze this ${slot} meal photo for a calorie and macro tracker.`,
    'Identify each distinct plate, side dish, or drink visible in the image.',
    'Estimate realistic portion sizes, calories (kcal), protein (g), carbs (g), and fat (g) for each item.',
    'Return valid JSON matching the schema with concise, clear item names.',
  ].join(' ');

  return runStructuredMealAnalysis([
    prompt,
    {
      inlineData: {
        data: imagePart.data,
        mimeType: imagePart.mimeType,
      },
    },
  ]);
}

export async function analyzeMealText(
  description: string,
  slot: MealSlot
): Promise<AnalyzedMealResult> {
  const cleanText = description.trim().slice(0, 600);
  if (!cleanText) {
    throw new Error('Type what you ate before analyzing.');
  }

  // Deterministic local stub in Firebase Emulator mode so E2E runs offline without API calls.
  if (USE_EMULATORS) {
    const rawParts = cleanText
      .split(/,|(?:\band\b)|(?:\by\b)|\n/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const items: MealItem[] = rawParts.map((part) => {
      const lower = part.toLowerCase();
      if (lower.includes('bread') || lower.includes('pan')) {
        return { name: part, calories: 180, proteinG: 6, carbsG: 34, fatG: 2 };
      }
      if (lower.includes('egg') || lower.includes('huevo')) {
        return { name: part, calories: 150, proteinG: 12, carbsG: 1, fatG: 10 };
      }
      if (lower.includes('coffee') || lower.includes('cafe') || lower.includes('café')) {
        return { name: part, calories: 15, proteinG: 1, carbsG: 2, fatG: 0 };
      }
      return { name: part, calories: 200, proteinG: 10, carbsG: 22, fatG: 8 };
    });
    return {
      title: `${slot[0].toUpperCase()}${slot.slice(1)} (AI)`,
      items,
    };
  }

  const prompt = [
    `The user logged the following ${slot} meal description (may be in English or Spanish):`,
    `"${cleanText}"`,
    'Split the description into each distinct plate, food item, or drink mentioned.',
    'For each item, estimate realistic calories (kcal), protein (g), carbs (g), and fat (g) matching the quantity the user stated.',
    'Return valid JSON matching the schema with concise, clear item names.',
  ].join(' ');

  return runStructuredMealAnalysis([prompt]);
}
