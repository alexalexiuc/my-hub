import { HandledError } from '../../shared/errors';
import {
  getCalorieProfile,
  getMealsForDate,
  getLatestMeasurementsPerType,
  logMeal,
  getMeals,
  deleteMeal,
  getDayTargets,
} from '@my-hub/shared/services';
import { z } from 'zod';
import { MAX_MEAL_LIMIT, DEFAULT_MEAL_LIMIT } from '../constants';
import { rowToProfile, profileToTargets } from '../models/profile';
import { toolResponse } from '../../shared/toolsUtils';
import { yyyyMmDdSchema } from '../../shared/schemas';
import { ToolHandler } from '../../shared/types';
import { omitNullish, latestWeightKg, localDateString, localHour } from '@my-hub/shared/utils';
import { rowToMealEntry } from '../models/meals';
import { toDayTargetFields } from '../models/targets';
import { MealEntry } from '../types';
import { CalorieInputLimits, MealTypes } from '@my-hub/shared/constants';

export const MealItemSchema = z.object({
  name: z.string().describe('Name of the food item, e.g. "grilled chicken breast"'),
  calories: z.number().int().positive().max(CalorieInputLimits.mealKcal).describe('Estimated calories for this item'),
  proteinG: z.number().nonnegative().optional().describe('Estimated protein in grams'),
  carbsG: z.number().nonnegative().optional().describe('Estimated carbs in grams'),
  fatG: z.number().nonnegative().optional().describe('Estimated fat in grams'),
});

export const LogMealSchema = z.object({
  description: z
    .string()
    .describe(
      'What was eaten — describe the meal as seen in the photo or as told by the user, e.g. "grilled chicken breast with rice and salad". If multiple foods are present, include them in a single call using the items array instead of making multiple calls.',
    ),
  items: z
    .array(MealItemSchema)
    .optional()
    .describe(
      'Individual food items that make up the meal. When the meal consists of multiple distinct foods (e.g. burger + fries + drink), list each one here so they are tracked separately. If provided, each item is logged as its own entry.',
    ),
  calories: z
    .number()
    .int()
    .positive()
    .max(CalorieInputLimits.mealKcal)
    .describe(
      'Total estimated calorie content of the meal. If analyzing a photo, estimate based on visible portion sizes and typical nutritional values. When items are provided this should equal the sum of all item calories.',
    ),
  mealType: z
    .enum(MealTypes)
    .optional()
    .describe(
      'Type of meal: "breakfast" | "lunch" | "dinner" | "snack". If not specified, infer from the time of day or context.',
    ),
  date: yyyyMmDdSchema.optional().describe('Date of the meal (YYYY-MM-DD). Defaults to today.'),
  proteinG: z.number().nonnegative().optional().describe('Estimated protein content in grams'),
  carbsG: z.number().nonnegative().optional().describe('Estimated carbohydrate content in grams'),
  fatG: z.number().nonnegative().optional().describe('Estimated fat content in grams'),
  notes: z.string().optional().describe('Any additional notes, e.g. "restaurant portion, may be larger than typical"'),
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
});

export const DeleteMealSchema = z.object({
  mealId: z.string().describe('The mealId of the entry to delete'),
});

export const logMealTool: ToolHandler<typeof LogMealSchema.shape> = async (input, context) => {
  const { userId, timezone } = context;

  const profileRow = await getCalorieProfile(userId);

  const date = input.date ?? localDateString(timezone);

  let { mealType } = input;
  if (!mealType) {
    const hour = localHour(timezone);
    if (hour < 10) mealType = MealTypes.Breakfast;
    else if (hour < 14) mealType = MealTypes.Lunch;
    else if (hour < 19) mealType = MealTypes.Dinner;
    else mealType = MealTypes.Snack;
  }

  // Determine items to log: individual items if provided, otherwise the whole meal as one entry
  const itemsToLog =
    input.items && input.items.length > 0
      ? input.items.map(item => ({
          description: item.name,
          kcal: item.calories,
          protein: item.proteinG ?? null,
          carbs: item.carbsG ?? null,
          fat: item.fatG ?? null,
        }))
      : [
          {
            description: input.description,
            kcal: input.calories,
            protein: input.proteinG ?? null,
            carbs: input.carbsG ?? null,
            fat: input.fatG ?? null,
          },
        ];

  const rows = await Promise.all(
    itemsToLog.map(item =>
      logMeal(
        {
          mealId: crypto.randomUUID(),
          userId,
          date,
          mealType,
          description: item.description,
          kcal: item.kcal,
          protein: item.protein,
          carbs: item.carbs,
          fat: item.fat,
          notes: input.notes ?? null,
        },
        { timezone },
      ),
    ),
  );

  // Fetch remaining calories for the day (includes the meals just logged)
  const [dayRows, latestMeasurements] = await Promise.all([
    getMealsForDate(userId, date),
    getLatestMeasurementsPerType(userId),
  ]);
  const weightKg = latestWeightKg(latestMeasurements);
  // A meal back-filled onto a finished day counts against the range that day had.
  const dayRange = await getDayTargets(userId, date, { profile: profileRow, weightKg });

  const profile = profileRow ? rowToProfile(profileRow) : {};
  const targets = profileToTargets(profile, weightKg ?? undefined);
  const day = toDayTargetFields(dayRange);
  const caloriesConsumed = dayRows.reduce((s, r) => s + (r.kcal ?? 0), 0);
  const remainingCalories = day.dayTarget !== null ? day.dayTarget - caloriesConsumed : null;

  const proteinConsumed = dayRows.reduce((s, r) => s + (r.protein ?? 0), 0);
  const carbsConsumed = dayRows.reduce((s, r) => s + (r.carbs ?? 0), 0);
  const fatConsumed = dayRows.reduce((s, r) => s + (r.fat ?? 0), 0);

  const goalProtein = profileRow?.goalProtein ?? null;
  const goalCarbs = profileRow?.goalCarbs ?? null;
  const goalFat = profileRow?.goalFat ?? null;

  const remaining = {
    caloriesConsumed,
    goalCalories: targets.goalCalories,
    minCalories: targets.minCalories,
    maxCalories: targets.maxCalories,
    ...day,
    remainingCalories,
    overBudget: remainingCalories !== null ? remainingCalories < 0 : null,
    macros: {
      proteinG: proteinConsumed,
      carbsG: carbsConsumed,
      fatG: fatConsumed,
      goalProteinG: goalProtein,
      goalCarbsG: goalCarbs,
      goalFatG: goalFat,
      remainingProteinG: goalProtein !== null ? goalProtein - proteinConsumed : null,
      remainingCarbsG: goalCarbs !== null ? goalCarbs - carbsConsumed : null,
      remainingFatG: goalFat !== null ? goalFat - fatConsumed : null,
      overProtein: goalProtein !== null ? proteinConsumed > goalProtein : null,
      overCarbs: goalCarbs !== null ? carbsConsumed > goalCarbs : null,
      overFat: goalFat !== null ? fatConsumed > goalFat : null,
    },
  };

  return toolResponse({
    meals: rows.map(row => ({
      mealId: row.mealId,
      date,
      mealType,
      description: row.description,
      calories: row.kcal,
      proteinG: row.protein ?? null,
      carbsG: row.carbs ?? null,
      fatG: row.fat ?? null,
    })),
    remaining,
  });
};

export const getMealsTool: ToolHandler<typeof GetMealsSchema.shape> = async (input, context) => {
  const { userId } = context;
  const limit = input.limit ?? DEFAULT_MEAL_LIMIT;
  const offset = input.offset ?? 0;

  const allRows = await getMeals(userId, omitNullish({ date: input.date, mealType: input.mealType }));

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
