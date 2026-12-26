import { z } from 'zod';
import {
  createWeeklyMenu,
  updateWeeklyMenu,
  getWeeklyMenuByWeek,
  getWeeklyMenus,
  getCalorieProfile,
  getLatestMeasurementsPerType,
  getWeekDayTargets,
  upsertMenuMeal,
  deleteWeeklyMenuMeal,
  deleteWeeklyMenu,
  replaceMenuShoppingItems,
} from '@my-hub/shared/services';
import {
  CalorieInputLimits,
  MealTypesValues,
  DaysOfWeek,
  DAY_LABELS_SHORT,
  DEFAULT_GYM_DAY_CALORIE_BONUS,
  DayTargetStatuses,
} from '@my-hub/shared/constants';
import type { DayOfWeek, MealType } from '@my-hub/shared/constants';
import { toolResponse } from '../../shared/toolsUtils';
import { yyyyMmDdSchema } from '../../shared/schemas';
import type { ToolHandler } from '../../shared/types';
import { rowToProfile, profileToTargets } from '../models/profile';
import {
  earliestTodayFor,
  localDateString,
  dayOfWeekMon0,
  firstPlannableDay,
  gymDayExtraCarbsG,
  gymDaysOfWeek,
  latestWeightKg,
  weekStartStr,
  dayTargetStatus,
  hasDuplicateMealSlot,
  logger,
  UserInputError,
} from '@my-hub/shared/utils';

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

/**
 * Meal-slot enum derived from the shared MealTypes source of truth so new members
 * (e.g. `other`) propagate automatically instead of drifting from the Hub schemas.
 */
const mealTypeSchema = z
  .enum(MealTypesValues as [MealType, ...MealType[]])
  .describe('breakfast | lunch | dinner | snack | pre_workout | post_workout | other');

const MenuMealSchema = z.object({
  dayOfWeek: z
    .enum(DaysOfWeek)
    .describe('Day of week: 0=Monday, 1=Tuesday, 2=Wednesday, 3=Thursday, 4=Friday, 5=Saturday, 6=Sunday'),
  mealType: mealTypeSchema,
  description: z
    .string()
    .max(CalorieInputLimits.descriptionLength)
    .describe('What to eat, e.g. "Grilled salmon with quinoa and broccoli"'),
  ingredients: z
    .array(z.string())
    .optional()
    .describe(
      'What goes into this dish, one entry per line with quantities, e.g. ["180g salmon fillet", "80g quinoa", ' +
        '"150g broccoli", "1 tbsp olive oil"]. Per-portion amounts for this meal only — do not aggregate across ' +
        'the week (that is what shoppingList is for). Optional, but include it whenever the dish needs cooking so ' +
        'the user can shop and cook from the menu itself.',
    ),
  kcal: z.number().int().positive().max(CalorieInputLimits.mealKcal).optional().describe('Estimated calories'),
  protein: z.number().nonnegative().max(CalorieInputLimits.mealMacroG).optional().describe('Protein in grams'),
  carbs: z.number().nonnegative().max(CalorieInputLimits.mealMacroG).optional().describe('Carbohydrates in grams'),
  fat: z.number().nonnegative().max(CalorieInputLimits.mealMacroG).optional().describe('Fat in grams'),
});

const menuIdSchema = z.string().describe('The menuId of the weekly menu. Get it from calories_get_weekly_menu.');

// The model reads these descriptions, so the plan-the-week and update-one-field tools must
// describe the same field the same way. Only the trailing "how this call treats it" differs.
const PREP_NOTES_DESC =
  'Actionable prep and batch-cooking instructions for the week. Cover: what to cook in advance, when to ' +
  'prep it, and how it maps to specific meals (cook-once, eat-twice). Be specific about quantities and ' +
  'timing. Example: "Sunday: roast 1 kg chicken breast → Mon lunch + Thu/Sun dinner. Cook 500 g rice. ' +
  'Wed: hard-boil 6 eggs. Each morning: portion overnight oats from Sunday batch." No motivational text.';

const SHOPPING_LIST_DESC =
  "The week's groceries, aggregated across all planned meals so the user can shop once: one entry per product, " +
  'e.g. [{"text": "chicken breast", "quantity": "1 kg"}, {"text": "eggs", "quantity": "6"}]. They go on the ' +
  "user's shopping list (their default shopping list, which family may share), tagged with this menu, next to " +
  'things added by hand. Something already open on that list is updated, not duplicated.';

/** Most groceries one week's list can carry in one call. */
const MAX_GROCERIES = 100;

const GroceryItemSchema = z.object({
  text: z.string().trim().min(1).max(200).describe('The product, e.g. "chicken breast", "oats".'),
  quantity: z.string().trim().max(50).optional().describe('E.g. "1 kg", "6", "2 packs".'),
  productGroup: z
    .string()
    .trim()
    .max(64)
    .optional()
    .describe(
      'Deals product group id, e.g. "meat-fish", "dairy", when known from grocery_deals_get_overview (Shopping & ' +
        'Deals connector); it orders the list by shop aisle. Omit when unsure.',
    ),
});

export const PlanWeekSchema = z.object({
  weekStart: yyyyMmDdSchema.describe(
    'The Monday of the target week in YYYY-MM-DD format. Use the upcoming Monday for "next week", or the current Monday for "this week".',
  ),
  title: z
    .string()
    .max(CalorieInputLimits.notesLength)
    .optional()
    .describe('Optional menu title, e.g. "High protein week"'),
  prepNotes: z.string().max(CalorieInputLimits.notesLength).optional().describe(`${PREP_NOTES_DESC} Optional.`),
  shoppingList: z
    .array(GroceryItemSchema)
    .max(MAX_GROCERIES)
    .optional()
    .describe(
      `${SHOPPING_LIST_DESC} Optional. Replaces this menu's earlier groceries that are not bought yet; omit to ` +
        'leave them as they are.',
    ),
  meals: z
    .array(MenuMealSchema)
    .min(1)
    .describe(
      "Planned meals for the week. For the current week, only include meals from today's day of week onwards (check planFromDayOfWeek in the tool response context). For future weeks, include all 7 days. Always include breakfast, lunch, dinner, and snack for each planned day.",
    ),
});

export const GetWeeklyMenuSchema = z.object({
  weekStart: yyyyMmDdSchema
    .optional()
    .describe('The Monday of the week to retrieve (YYYY-MM-DD). Omit to list all menus.'),
});

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * Where the groceries went, for the tool message: the list's name (the user should hear it), and what was not
 * added because it was already open or already bought. Empty when no groceries were written.
 */
export function groceriesNote(
  r: { list: string | null; added: number; alreadyOnList: string[]; alreadyBought: string[] } | null,
): string {
  if (!r?.list) return '';
  const parts = [` ${r.added} grocery item(s) went on the shopping list "${r.list}" — tell the user which list.`];
  if (r.alreadyOnList.length) parts.push(`Already on it, updated: ${r.alreadyOnList.join(', ')}.`);
  if (r.alreadyBought.length) {
    parts.push(`Already bought for this menu, not added again: ${r.alreadyBought.join(', ')}.`);
  }
  return parts.join(' ');
}

/**
 * The closing note for `calories_plan_week` when some days miss their range, naming which way —
 * a note that called every miss "exceeds" sent the model off trimming days that were short.
 * Empty when every day is in range.
 */
export function calorieWarningNote(misses: Pick<CalorieMiss, 'status'>[]): string {
  const over = misses.some(m => m.status === DayTargetStatuses.Over);
  const under = misses.some(m => m.status === DayTargetStatuses.Under);
  if (over && under) {
    return " Note: some days are above the user's calorie target and some below their minimum — consider revising.";
  }
  if (over) return " Note: some days are above the user's calorie target — consider revising.";
  if (under) return " Note: some days are below the user's minimum calories — consider revising.";
  return '';
}

/** A planned day outside its range, and the limit it crossed. */
type CalorieMiss = {
  day: number;
  kcal: number;
  status: typeof DayTargetStatuses.Over | typeof DayTargetStatuses.Under;
  limit: number;
  isGymDay: boolean;
};

export const planWeekTool: ToolHandler<typeof PlanWeekSchema.shape> = async (input, context) => {
  const { userId } = context;

  // Same rule the Hub API enforces — reject instead of letting the unique-slot
  // constraint's onConflictDoNothing silently drop meals with no feedback.
  if (hasDuplicateMealSlot(input.meals)) {
    return toolResponse({
      success: false,
      message:
        'Duplicate meal slot — each (dayOfWeek, mealType) pair may appear at most once per week. Merge the duplicates and call the tool again.',
    });
  }

  // Today in the user's timezone, as every other tool reports it.
  const todayDate = localDateString(context.timezone);
  const todayDayOfWeek = dayOfWeekMon0(todayDate);
  // The service's cutoff: from today onwards this week, all 7 days of a future week, none of a past
  // one — by its own rule, so without a timezone a day is over only once it is over everywhere.
  const planFromDayOfWeek = firstPlannableDay(input.weekStart, earliestTodayFor(context.timezone));

  // Fetch the user's calorie profile and latest weight to compute their daily targets
  const [profileRow, latestMeasurements] = await Promise.all([
    getCalorieProfile(userId),
    getLatestMeasurementsPerType(userId),
  ]);

  const profile = profileRow ? rowToProfile(profileRow) : {};
  const weightKg = latestWeightKg(latestMeasurements);
  const targets = profileToTargets(profile, weightKg);

  // The planned week's own ranges: the weekly gym days, plus any date the user changed
  // (calories_set_day), so the week is planned and judged by the days they really train.
  const weekTargets = await getWeekDayTargets(userId, input.weekStart, {
    profile: profileRow,
    weightKg,
  });
  // Used to label training vs rest days in the response.
  const gymDays = gymDaysOfWeek(weekTargets);

  // Profile values here read off `profile`, never `profileRow`: rowToProfile already resolves the bonus against its
  // default, and going around it is how the tool's warning math drifts from the profile resource.
  // The `??` below only covers the no-profile-row case, where `profile` is an empty object.
  const gymDayCalorieBonus = profile.gymDayCalorieBonus ?? DEFAULT_GYM_DAY_CALORIE_BONUS;
  // Which meals fall either side of training — drives pre_workout / post_workout placement.
  const gymTime = profile.gymTime ?? null;

  // Judge each planned day against its own range — the ranges and `dayTargetStatus` the Hub menu
  // uses too, gym-day bonus included, so a correctly planned gym day is never flagged.
  const dailyKcal: Record<number, number> = {};
  // Only the days the service writes: it ignores meals for days that have already passed.
  for (const m of input.meals.filter(meal => meal.dayOfWeek >= planFromDayOfWeek)) {
    dailyKcal[m.dayOfWeek] = (dailyKcal[m.dayOfWeek] ?? 0) + (m.kcal ?? 0);
  }
  const misses = Object.entries(dailyKcal).flatMap(([day, kcal]): CalorieMiss[] => {
    const { target, min, isGymDay } = weekTargets[Number(day)]!;
    const status = dayTargetStatus({ kcal, mealCount: 1, target, min });
    const limit = status === DayTargetStatuses.Over ? target : status === DayTargetStatuses.Under ? min : null;
    return limit === null ? [] : [{ day: Number(day), kcal, status: status as CalorieMiss['status'], limit, isGymDay }];
  });
  const warnings = misses.map(m => {
    const crossed = m.status === DayTargetStatuses.Over ? 'exceeds max' : 'is below min';
    const gymNote = m.isGymDay ? ' (gym day — bonus included)' : '';
    return `Day ${m.day}: ${m.kcal} kcal ${crossed} target of ${m.limit} kcal${gymNote}`;
  });

  // Meals, prep notes and the shopping list are written as one unit, so the whole
  // week either lands or it doesn't.
  let menu: Awaited<ReturnType<typeof createWeeklyMenu>>;
  try {
    menu = await createWeeklyMenu({
      userId,
      weekStart: input.weekStart,
      title: input.title ?? null,
      notes: input.prepNotes ?? null,
      meals: input.meals.map(m => ({
        dayOfWeek: m.dayOfWeek,
        mealType: m.mealType,
        description: m.description,
        ingredients: m.ingredients ?? null,
        kcal: m.kcal ?? null,
        protein: m.protein ?? null,
        carbs: m.carbs ?? null,
        fat: m.fat ?? null,
      })),
      shoppingList: input.shoppingList,
    });
  } catch (err) {
    // A rule the plan broke (e.g. a week that doesn't start on a Monday) goes back to the model as is.
    if (err instanceof UserInputError) throw err;
    logger.error(`[calories] planWeek failed for user ${userId}, week ${input.weekStart}:`, err);
    return toolResponse({
      success: false,
      message: `Could not save the weekly menu for ${input.weekStart}. Please try again.`,
    });
  }

  return toolResponse({
    menuId: menu.menuId,
    weekStart: menu.weekStart,
    title: menu.title,
    totalMeals: menu.meals.length,
    prepNotes: menu.notes,
    shoppingList: menu.shoppingList,
    todayDate,
    todayDayOfWeek,
    planFromDayOfWeek,
    noProfile: !profileRow,
    noTargets: !!profileRow && targets.maxCalories === null && targets.minCalories === null,
    userTargets: profileRow
      ? {
          goalType: profile.goalType ?? null,
          dailyCalories: {
            min: targets.minCalories,
            goal: targets.goalCalories,
            max: targets.maxCalories,
          },
          macros: {
            protein: profile.goalProteinG ?? null,
            carbs: profile.goalCarbsG ?? null,
            fat: profile.goalFatG ?? null,
          },
          gymDays: gymDays.length > 0 ? gymDays : null,
          gymDayCalorieBonus,
          /** The bonus goes to carbs: a gym day's carbs goal is macros.carbs plus this. */
          gymDayExtraCarbsG: gymDayExtraCarbsG(gymDayCalorieBonus),
          gymTime,
        }
      : null,
    warnings: warnings.length > 0 ? warnings : null,
    message: !profileRow
      ? `Weekly menu saved for ${menu.weekStart} as a balanced default — no calorie profile is set so meals were not tailored to specific targets. Suggest the user sets up their profile under Calories → Settings.${groceriesNote(menu.shoppingList)}`
      : `Weekly menu saved for ${menu.weekStart}. The user can view it in the hub under Calories → Weekly Menu.${groceriesNote(menu.shoppingList)}${planFromDayOfWeek > 0 && planFromDayOfWeek < 7 ? ` Only planned from ${DAY_LABELS_SHORT[planFromDayOfWeek as DayOfWeek]} onwards — meals given for days that have passed were ignored, and those days were left as they were.` : ''}${gymDays.length > 0 ? ` Gym days (${gymDays.map(d => DAY_LABELS_SHORT[d]).join(', ')}) have been taken into account — plan higher calories/carbs on those days.${gymTime ? ` Training happens in the ${gymTime}, so place the lighter pre-workout and the recovery meal accordingly.` : ' No training time is set — ask the user when they train so pre/post-workout meals can be placed.'}` : ''}${calorieWarningNote(misses)}`,
  });
};

export const getWeeklyMenuTool: ToolHandler<typeof GetWeeklyMenuSchema.shape> = async (input, context) => {
  const { userId } = context;

  // Any date of the week finds it: menus and gym-day indexes both start on the Monday.
  const weekStart = input.weekStart && weekStartStr(input.weekStart);

  const [profileRow, menuResult, weekTargets] = await Promise.all([
    getCalorieProfile(userId),
    weekStart ? getWeeklyMenuByWeek(userId, weekStart) : getWeeklyMenus(userId),
    weekStart ? getWeekDayTargets(userId, weekStart) : null,
  ]);
  const profile = profileRow ? rowToProfile(profileRow) : null;
  // One week answers with its own gym days, dates the user changed included, whether or not it has a
  // menu yet (planning starts from them); the list answers with the usual ones.
  const days = weekTargets ? gymDaysOfWeek(weekTargets) : (profile?.gymDays ?? []);
  const gymDays = days.length > 0 ? days : null;
  const gymTime = profile?.gymTime ?? null;

  if (!weekStart) return toolResponse({ menus: menuResult, gymDays, gymTime });
  const message = menuResult ? undefined : `No menu found for week of ${weekStart}.`;
  return toolResponse({ menu: menuResult, message, gymDays, gymTime });
};

// ---------------------------------------------------------------------------
// Set (add or swap) a single meal
// ---------------------------------------------------------------------------

export const SetMenuMealSchema = MenuMealSchema.extend({ menuId: menuIdSchema });

export const setMenuMealTool: ToolHandler<typeof SetMenuMealSchema.shape> = async (input, context) => {
  const { userId } = context;

  const meal = await upsertMenuMeal(userId, input.menuId, {
    dayOfWeek: input.dayOfWeek,
    mealType: input.mealType,
    description: input.description,
    ingredients: input.ingredients ?? null,
    kcal: input.kcal ?? null,
    protein: input.protein ?? null,
    carbs: input.carbs ?? null,
    fat: input.fat ?? null,
  });

  if (!meal) {
    return toolResponse({ success: false, message: `Menu ${input.menuId} not found.` });
  }

  const dayName = DAY_LABELS_SHORT[input.dayOfWeek];
  return toolResponse({
    success: true,
    meal,
    message: `Set ${input.mealType} on ${dayName}: "${input.description}"${input.kcal ? ` (${input.kcal} kcal)` : ''}. The user can see the updated menu under Calories → Weekly Menu.`,
  });
};

// ---------------------------------------------------------------------------
// Remove a single meal
// ---------------------------------------------------------------------------

export const RemoveMenuMealSchema = MenuMealSchema.pick({ dayOfWeek: true, mealType: true }).extend({
  menuId: menuIdSchema,
});

export const removeMenuMealTool: ToolHandler<typeof RemoveMenuMealSchema.shape> = async (input, context) => {
  const { userId } = context;

  const removed = await deleteWeeklyMenuMeal(userId, input.menuId, input.dayOfWeek, input.mealType);

  if (!removed) {
    return toolResponse({
      success: false,
      message: `No ${input.mealType} found for day ${input.dayOfWeek} in menu ${input.menuId}.`,
    });
  }

  const dayName = DAY_LABELS_SHORT[input.dayOfWeek];
  return toolResponse({
    success: true,
    message: `Removed ${input.mealType} on ${dayName} from the menu. The user can see the updated menu under Calories → Weekly Menu.`,
  });
};

// ---------------------------------------------------------------------------
// Delete a whole menu
// ---------------------------------------------------------------------------

export const DeleteWeeklyMenuSchema = z.object({
  menuId: z.string().describe('The menuId of the weekly menu to delete. Get it from calories_get_weekly_menu.'),
});

export const deleteWeeklyMenuTool: ToolHandler<typeof DeleteWeeklyMenuSchema.shape> = async (input, context) => {
  const { userId } = context;

  const deleted = await deleteWeeklyMenu(userId, input.menuId);

  if (!deleted) {
    return toolResponse({ success: false, message: `Menu ${input.menuId} not found.` });
  }

  return toolResponse({
    success: true,
    message: `Deleted the weekly menu (${input.menuId}) and all of its meals.`,
  });
};

// ---------------------------------------------------------------------------
// Set prep / cooking notes
// ---------------------------------------------------------------------------

export const SetPrepNotesSchema = z.object({
  menuId: menuIdSchema,
  prepNotes: z
    .string()
    .max(CalorieInputLimits.notesLength)
    .describe(`${PREP_NOTES_DESC} Pass an empty string to clear.`),
});

export const setPrepNotesTool: ToolHandler<typeof SetPrepNotesSchema.shape> = async (input, context) => {
  const { userId } = context;

  const updated = await updateWeeklyMenu(userId, input.menuId, { notes: input.prepNotes });

  if (!updated) {
    return toolResponse({ success: false, message: `Menu ${input.menuId} not found.` });
  }

  return toolResponse({
    success: true,
    prepNotes: updated.notes,
    message: updated.notes
      ? 'Updated the prep notes. The user can see them under Calories → Weekly Menu.'
      : 'Cleared the prep notes for this menu.',
  });
};

// ---------------------------------------------------------------------------
// Set the shopping list
// ---------------------------------------------------------------------------

export const SetShoppingListSchema = z.object({
  menuId: menuIdSchema,
  items: z
    .array(GroceryItemSchema)
    .max(MAX_GROCERIES)
    .describe(
      `${SHOPPING_LIST_DESC} REPLACES this menu's groceries that are not bought yet (bought ones stay and are ` +
        'not added again). Pass an empty array to remove them.',
    ),
});

export const setShoppingListTool: ToolHandler<typeof SetShoppingListSchema.shape> = async (input, context) => {
  const { userId } = context;

  const result = await replaceMenuShoppingItems(userId, input.menuId, input.items);

  if (result === null) {
    return toolResponse({ success: false, message: `Menu ${input.menuId} not found.` });
  }

  return toolResponse({
    success: true,
    ...result,
    message:
      result.list === null
        ? `Removed this menu's ${result.removed} unbought item(s) from the shopping list; bought ones stay.`
        : `Groceries saved.${groceriesNote(result)}`,
  });
};
