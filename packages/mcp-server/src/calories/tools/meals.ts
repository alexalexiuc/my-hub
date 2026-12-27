import { HandledError } from '../../shared/errors';
import { logMeals, getMeals, deleteMeal, updateMeal } from '@my-hub/shared/services';
import { z } from 'zod';
import { MAX_MEAL_LIMIT, DEFAULT_MEAL_LIMIT } from '../constants';
import { toolResponse } from '../../shared/toolsUtils';
import { isoDateTimeSchema, yyyyMmDdSchema } from '../../shared/schemas';
import { ToolHandler } from '../../shared/types';
import { omitNullish, omitUndefined, localDateString, localHour, defaultMealTypeForHour } from '@my-hub/shared/utils';
import { resolveMealEntries, rowToMealEntry } from '../models/meals';
import { buildDayRemaining } from '../models/remaining';
import { MealEntry } from '../types';
import { CalorieInputLimits, MealSources, MealTypes } from '@my-hub/shared/constants';

const { mealKcal, mealMacroG, descriptionLength, notesLength } = CalorieInputLimits;
const mealKcalSchema = z.number().int().positive().max(mealKcal);
const gramsSchema = z.number().nonnegative().max(mealMacroG);
/** The Hub's limits (`meals.schemas.ts`): an empty or 20,000-character description fills its "Log again" chips. */
const descriptionSchema = z.string().trim().min(1).max(descriptionLength);
const notesSchema = z.string().max(notesLength);

export const MealItemSchema = z.object({
  name: descriptionSchema.describe('Name of the food item, e.g. "grilled chicken breast"'),
  calories: mealKcalSchema.describe('Estimated calories for this item'),
  proteinG: gramsSchema.optional().describe('Estimated protein in grams'),
  carbsG: gramsSchema.optional().describe('Estimated carbs in grams'),
  fatG: gramsSchema.optional().describe('Estimated fat in grams'),
});

export const LogMealSchema = z.object({
  description: descriptionSchema.describe(
    'What was eaten — describe the meal as seen in the photo or as told by the user, e.g. "grilled chicken breast with rice and salad". If multiple foods are present, include them in a single call using the items array instead of making multiple calls.',
  ),
  items: z
    .array(MealItemSchema)
    .optional()
    .describe(
      'Individual food items that make up the meal. When the meal consists of multiple distinct foods (e.g. burger + fries + drink), list each one here so they are tracked separately. If provided, each item is logged as its own entry with its own numbers, and the top-level calories and macros are optional.',
    ),
  calories: mealKcalSchema
    .optional()
    .describe(
      'Total estimated calorie content of the meal. Required without items. If analyzing a photo, estimate based on visible portion sizes and typical nutritional values. With items it can be left out; if given, it must match the sum of the item calories (within 5 kcal) or the call is refused.',
    ),
  mealType: z
    .enum(MealTypes)
    .optional()
    .describe(
      'Type of meal: "breakfast" | "lunch" | "dinner" | "snack". If not specified, infer from the time of day or context.',
    ),
  date: yyyyMmDdSchema.optional().describe('Date of the meal (YYYY-MM-DD). Defaults to today.'),
  proteinG: gramsSchema.optional().describe('Estimated protein content in grams'),
  carbsG: gramsSchema.optional().describe('Estimated carbohydrate content in grams'),
  fatG: gramsSchema.optional().describe('Estimated fat content in grams'),
  notes: notesSchema.optional().describe('Any additional notes, e.g. "restaurant portion, may be larger than typical"'),
  eatenAt: isoDateTimeSchema
    .optional()
    .describe(
      'When the meal was eaten, as an ISO 8601 datetime with offset, e.g. "2026-12-19T13:30:00+02:00". Pass it when logging a meal after the fact. Sets the date (no need to pass date as well) and orders the day\'s meals. Defaults to now.',
    ),
});

export const UpdateMealSchema = z.object({
  mealId: z.string().describe('The mealId of the entry to correct (from calories_log_meal or calories_get_meals)'),
  description: descriptionSchema.optional().describe('New description'),
  calories: mealKcalSchema.optional().describe('New calorie count'),
  proteinG: gramsSchema.nullable().optional().describe('New protein in grams; null clears it'),
  carbsG: gramsSchema.nullable().optional().describe('New carbohydrates in grams; null clears it'),
  fatG: gramsSchema.nullable().optional().describe('New fat in grams; null clears it'),
  mealType: z.enum(MealTypes).optional().describe('New meal type'),
  notes: notesSchema.nullable().optional().describe('New notes; null clears them'),
  eatenAt: isoDateTimeSchema
    .optional()
    .describe(
      "When it was actually eaten (ISO 8601 datetime with offset). Moves the entry to the date this falls on in the user's timezone.",
    ),
});

export const GetMealsSchema = z.object({
  date: yyyyMmDdSchema.optional().describe('Filter to a specific date (YYYY-MM-DD). Omit for all entries.'),
  mealType: z.enum(MealTypes).optional().describe('Filter by meal type'),
  limit: z
    .number()
    .int()
    .positive()
    .max(MAX_MEAL_LIMIT)
    .default(DEFAULT_MEAL_LIMIT)
    .optional()
    .describe(`Max entries to return (default: ${DEFAULT_MEAL_LIMIT}, max: ${MAX_MEAL_LIMIT})`),
  offset: z.number().int().min(0).default(0).optional().describe('Pagination offset. Defaults to 0.'),
  order: z
    .enum(['asc', 'desc'])
    .optional()
    .describe(
      'Order by date, then eatenAt: "desc" newest first, "asc" oldest first. Defaults to "desc" without a date (the latest meals), and to "asc" with a date (the day from morning to evening).',
    ),
});

export const DeleteMealSchema = z.object({
  mealId: z.string().describe('The mealId of the entry to delete'),
});

/** A meal's time may run a few minutes ahead of the server clock (the client's clock skew). */
const EATEN_AT_SKEW_MS = 5 * 60_000;

/**
 * Reads `eatenAt` (ISO datetime) as a moment, and the calendar date it falls on for the user.
 *
 * @throws HandledError - When it is in the future, or disagrees with an explicit `date`.
 */
function resolveEatenAt(eatenAt: string, timezone: string | null | undefined, date?: string) {
  const at = new Date(eatenAt);
  if (at.getTime() > Date.now() + EATEN_AT_SKEW_MS) {
    throw new HandledError(`eatenAt (${eatenAt}) is in the future: a meal is logged after it is eaten.`);
  }
  const eatenOn = localDateString(timezone, at);
  if (date !== undefined && date !== eatenOn) {
    throw new HandledError(
      `eatenAt (${eatenAt}) falls on ${eatenOn} in the user's timezone, not on date ${date}. Pass one of them, or make them agree.`,
    );
  }
  return { at, date: eatenOn };
}

export const logMealTool: ToolHandler<typeof LogMealSchema.shape> = async (input, context) => {
  const { userId, timezone } = context;
  const entries = resolveMealEntries(input);
  const eaten = input.eatenAt === undefined ? null : resolveEatenAt(input.eatenAt, timezone, input.date);
  const date = eaten?.date ?? input.date ?? localDateString(timezone);
  const mealType = input.mealType ?? defaultMealTypeForHour(localHour(timezone, eaten?.at));

  // One insert; the items are stamped a millisecond apart so the day keeps them in listed order.
  const rows = await logMeals(
    { userId, date, loggedAt: eaten?.at },
    entries.map(entry => ({
      ...entry,
      mealId: crypto.randomUUID(),
      mealType,
      notes: input.notes ?? null,
      source: MealSources.mcp,
    })),
    { timezone },
  );

  return toolResponse({
    meals: rows.map(rowToMealEntry),
    remaining: await buildDayRemaining(userId, date),
  });
};

export const updateMealTool: ToolHandler<typeof UpdateMealSchema.shape> = async (input, context) => {
  const { userId, timezone } = context;
  const { mealId, eatenAt, ...fields } = input;
  const eaten = eatenAt === undefined ? null : resolveEatenAt(eatenAt, timezone);
  const patch = omitUndefined({
    description: fields.description,
    kcal: fields.calories,
    protein: fields.proteinG,
    carbs: fields.carbsG,
    fat: fields.fatG,
    mealType: fields.mealType,
    notes: fields.notes,
    loggedAt: eaten?.at,
    date: eaten?.date,
  });
  if (Object.keys(patch).length === 0) {
    throw new HandledError('Nothing to change: pass at least one field besides mealId.');
  }

  const row = await updateMeal(userId, mealId, patch, { timezone });
  if (!row) throw new HandledError(`Meal with id "${mealId}" not found.`);

  return toolResponse({
    meal: rowToMealEntry(row),
    remaining: await buildDayRemaining(userId, row.date),
  });
};

export const getMealsTool: ToolHandler<typeof GetMealsSchema.shape> = async (input, context) => {
  const { userId } = context;
  const limit = input.limit ?? DEFAULT_MEAL_LIMIT;
  const offset = input.offset ?? 0;

  // Without a date the caller wants the latest meals; a single day reads from morning to evening.
  const order = input.order ?? (input.date === undefined ? 'desc' : 'asc');

  const allRows = await getMeals(userId, omitNullish({ date: input.date, mealType: input.mealType, order }));

  // TODO: Implement count & pagination at query level to avoid fetching all rows into memory
  const totalCount = allRows.length;
  const page = allRows.slice(offset, offset + limit);
  const entries: MealEntry[] = page.map(rowToMealEntry);
  const hasMore = offset + limit < totalCount;

  return toolResponse({
    entries,
    totalCount,
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
  });
};

export const deleteMealTool: ToolHandler<typeof DeleteMealSchema.shape> = async (input, context) => {
  const { userId } = context;
  const deleted = await deleteMeal(userId, input.mealId);
  if (!deleted) {
    throw new HandledError(`Meal with id "${input.mealId}" not found.`);
  }
  return toolResponse({ deleted: true, mealId: input.mealId });
};
