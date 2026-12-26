import { z } from 'zod';
import {
  CalorieInputLimits,
  MealTypesValues,
  DaysOfWeek,
  GymDaySources,
  GymTimesValues,
} from '@my-hub/shared/constants';
import { hasDuplicateMealSlot } from '@my-hub/shared/utils';
import type { DayCalorieTargets } from '@my-hub/shared/utils';
import { isoDateSchema, mondayDateSchema, pastOrTodayDateSchema } from '@/lib/schemas/common';
import { MealDescriptionSchema, MealKcalSchema, MealMacroSchema } from '../meals/meals.schemas';

// Re-exported for CreateMenuModal's live duplicate hint — the rule itself lives in
// shared so the Hub API, the modal, and the MCP create tool can never disagree.
export { hasDuplicateMealSlot };

// ---------------------------------------------------------------------------
// Field-level primitives shared by every weekly-menu schema below. Centralising
// these avoids re-typing the same Zod chains (and the `nativeEnum` deprecation
// note) across the menu, meal, swap and log-day route contracts.
// ---------------------------------------------------------------------------

// Using deprecated `nativeEnum` because `enum` does not support number values
const DayOfWeekSchema = z.nativeEnum(DaysOfWeek);
const MealTypeSchema = z.enum(MealTypesValues);
/** Null when the user hasn't said when they train — meal ordering falls back to a fixed order. */
const GymTimeSchema = z.enum(GymTimesValues).nullable();
/** A planned meal of 0 kcal is a slot someone forgot to fill, unlike a logged meal, which may genuinely be zero. */
const KcalSchema = MealKcalSchema.positive();
/** Zero grams of a macro is a real plan (0 g fat in a fruit bowl). */
const MacroGramsSchema = MealMacroSchema;
/** Free-text ingredient lines for one dish, e.g. ["200g chicken breast", "1 red pepper"]. */
const IngredientsSchema = z.array(z.string().trim().min(1).max(CalorieInputLimits.descriptionLength));
/** A title or note. The services store a blank one as null (R-06), whichever client sent it. */
const OptionalTextSchema = z.string().max(CalorieInputLimits.notesLength);
// `z.coerce.date()` (not `z.date()`): response payloads cross the wire as JSON, where Dates
// serialise to ISO strings — both the server's `route({ response })` validation and apiFetch's
// client-side `responseSchema` validation re-parse that JSON, so the schema must accept strings.
const TimestampSchema = z.coerce.date();

const MealSlotSchema = z.object({
  dayOfWeek: DayOfWeekSchema,
  mealType: MealTypeSchema,
});

/** One grocery item of a menu: the product, an optional quantity and deals product group. */
const GroceryInputSchema = z.object({
  text: z.string().trim().min(1).max(200),
  quantity: z.string().trim().max(50).nullish(),
  productGroup: z.string().trim().max(64).nullish(),
});

export const MenuParamsSchema = z.object({ menuId: z.string() });

/** Body for DELETE /api/calories/menu/[menuId]/meals — identifies the slot to remove. */
export const DeleteMenuMealSchema = MealSlotSchema;

// ---------------------------------------------------------------------------
// Meal payload contracts — one per distinct nullability shape:
//   - MenuMealInputSchema: meals supplied while creating a menu (macros may be
//     omitted, but never explicitly nulled)
//   - MenuMealWriteSchema: body shared by "add meal" and "swap meal" (macros
//     may be omitted or explicitly cleared with `null`)
//   - MenuMealRecordSchema: a persisted meal row as returned by the DB/API
// ---------------------------------------------------------------------------

export const MenuMealInputSchema = MealSlotSchema.extend({
  description: MealDescriptionSchema,
  ingredients: IngredientsSchema.optional(),
  kcal: KcalSchema.optional(),
  protein: MacroGramsSchema.optional(),
  carbs: MacroGramsSchema.optional(),
  fat: MacroGramsSchema.optional(),
});

export const MenuMealWriteSchema = MealSlotSchema.extend({
  description: MealDescriptionSchema,
  ingredients: IngredientsSchema.nullish(),
  kcal: KcalSchema.nullish(),
  protein: MacroGramsSchema.nullish(),
  carbs: MacroGramsSchema.nullish(),
  fat: MacroGramsSchema.nullish(),
});

export const MenuMealRecordSchema = MealSlotSchema.extend({
  id: z.number(),
  menuId: z.string(),
  description: z.string(),
  // Unbounded: a stored row is returned as it is, and a row saved before the input limits must
  // not turn every menu read into a response-validation 500.
  ingredients: z.array(z.string()).nullable(),
  kcal: z.number().nullable(),
  protein: z.number().nullable(),
  carbs: z.number().nullable(),
  fat: z.number().nullable(),
  createdAt: TimestampSchema,
});

/** Response shape for endpoints that return a single persisted meal (add meal, swap meal). */
export const MenuMealResponseSchema = z.object({ meal: MenuMealRecordSchema });

// ---------------------------------------------------------------------------
// Menu contracts
// ---------------------------------------------------------------------------

export const CreateMenuSchema = z
  .object({
    // R-01: a menu's week starts on a Monday. A Tuesday start used to be stored, and its day
    // numbers then pointed at the wrong dates.
    weekStart: mondayDateSchema,
    title: OptionalTextSchema.optional(),
    notes: OptionalTextSchema.optional(),
    meals: z.array(MenuMealInputSchema).min(1),
    /**
     * The week's groceries. Carried here so copying a week can bring them along — the service
     * writes them to the shopping list in the same transaction as the meals. This is transport,
     * not authoring: R-07 still says their *content* is written by the assistant.
     */
    shoppingList: z.array(GroceryInputSchema).max(100).optional(),
  })
  .refine(({ meals }) => !hasDuplicateMealSlot(meals), {
    message: 'Duplicate meal slot — each (dayOfWeek, mealType) pair may appear at most once',
    path: ['meals'],
  });

export const WeeklyMenuSchema = z.object({
  menuId: z.string(),
  weekStart: z.string(),
  title: z.string().nullable(),
  notes: z.string().nullable(),
  meals: z.array(MenuMealRecordSchema),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  userId: z.string(),
});

export const WeeklyMenuWithoutMealsSchema = WeeklyMenuSchema.omit({ meals: true });

/**
 * Body for PATCH /api/calories/menu/[menuId]/details — the menu's own fields. Both are nullish:
 * omitted leaves the field alone, explicit `null` clears it (the service's `omitUndefined` rule).
 * A blank string clears it too, rather than being stored as "".
 */
export const UpdateMenuDetailsSchema = z.object({
  title: OptionalTextSchema.nullish(),
  notes: OptionalTextSchema.nullish(),
});

export const UpdateMenuDetailsResponseSchema = z.object({ menu: WeeklyMenuWithoutMealsSchema });

/** One weekday's range — the shared `DayCalorieTargets`, so a field added there fails here until it is sent. */
export const DayTargetSchema = z.object({
  target: z.number().nullable(),
  min: z.number().nullable(),
  isGymDay: z.boolean(),
  gymDaySource: z.enum(GymDaySources),
  gymDayBonus: z.number(),
}) satisfies z.ZodType<DayCalorieTargets>;

/**
 * A menu's week day by day (0=Mon … 6=Sun), from `getDayTargetsForRange`: the frozen range for days
 * already over, the live one otherwise — the numbers the calendar shows for the same dates.
 */
export const WeekTargetsSchema = z.array(DayTargetSchema).length(7);

export const GetMenusResponseSchema = z.object({
  menus: z.array(WeeklyMenuWithoutMealsSchema),
  gymDays: z.array(DayOfWeekSchema),
  /** When the user trains — drives where the pre/post-workout meals sit in each day's order. */
  gymTime: GymTimeSchema,
  /** The user's today in their profile timezone: what "past", "today" and "this week" mean on the menu. */
  today: isoDateSchema,
});

export const GetMenuResponseSchema = z.object({
  menu: WeeklyMenuSchema.nullable(),
  loggedDays: z.record(z.string(), z.string()), // `{ [dayOfWeek:mealType]: '2020-01-01' }` for meals that have been logged
  /** Null when the ranges couldn't be read: the menu still shows, without on/over/under verdicts. */
  dayTargets: WeekTargetsSchema.nullable(),
});

/**
 * Query + response for GET /api/calories/menu/today — the planned meals for one calendar day,
 * each flagged with whether it has been logged. The date comes from the client rather than being
 * derived server-side: the browser knows its own local day, and deriving it from server time
 * would put the two an hour apart either side of midnight.
 */
export const TodayPlanQuerySchema = z.object({ date: isoDateSchema });

export const TodayPlanResponseSchema = z.object({
  /** Null when the week has no menu at all — the caller renders nothing rather than an empty card. */
  menuId: z.string().nullable(),
  meals: z.array(MenuMealRecordSchema.extend({ logged: z.boolean() })),
  /**
   * When the user trains, so the card can order the day the same way the Weekly Menu tab does.
   * Served here rather than passed as a prop because the card fetches its own plan — a prop
   * would make every page that renders it responsible for loading the profile.
   */
  gymTime: GymTimeSchema,
});

/**
 * Response shape for POST /api/calories/menu. `dayTargets` is null when the ranges couldn't be read:
 * the menu is saved by then, so the create still succeeds and the page reads them with the menu.
 */
export const CreateMenuResponseSchema = z.object({ menu: WeeklyMenuSchema, dayTargets: WeekTargetsSchema.nullable() });

// ---------------------------------------------------------------------------
// Shopping list contracts
// ---------------------------------------------------------------------------

export const ShoppingItemParamsSchema = z.object({ menuId: z.string(), itemId: z.coerce.number().int() });

/** A menu's grocery item as it sits on the user's shopping list. */
export const ShoppingItemRecordSchema = z.object({
  id: z.number(),
  text: z.string(),
  quantity: z.string().nullable(),
  productGroup: z.string().nullable(),
  checked: z.boolean(),
  /** The shopping list it is on. */
  list: z.string(),
});

/** Response shape for GET /api/calories/menu/[menuId]/shopping-list. */
export const GetShoppingListResponseSchema = z.object({ items: z.array(ShoppingItemRecordSchema) });

/** Body for POST — one or more item texts, added to the shopping list tagged with the menu. */
export const AddShoppingItemsSchema = z.object({ texts: z.array(z.string().trim().min(1).max(200)).min(1).max(100) });

/** Response for POST — the menu's items after the add, and the texts that were already open on the list. */
export const AddShoppingItemsResponseSchema = z.object({
  items: z.array(ShoppingItemRecordSchema),
  alreadyOnList: z.array(z.string()),
});

/** Body for PATCH /api/calories/menu/[menuId]/shopping-list/[itemId]. */
export const UpdateShoppingItemSchema = z.object({ checked: z.boolean() });

/** Response shape for PATCH. */
export const ShoppingItemResponseSchema = z.object({ id: z.number(), checked: z.boolean() });

// ---------------------------------------------------------------------------
// Log-day contract
// ---------------------------------------------------------------------------

/**
 * Body for POST /api/calories/menu/[menuId]/log-day — the slot to mark plus the meal
 * snapshot to journal. The route writes the calorie-journal entry and the slot marker
 * in one transaction (`logMenuMeal`), so clients make a single call instead of
 * stitching /api/calories/meals and log-day together.
 */
export const LogDayBodySchema = z.object({
  dayOfWeek: DayOfWeekSchema,
  loggedDate: pastOrTodayDateSchema,
  mealType: MealTypeSchema,
  description: MealDescriptionSchema,
  kcal: KcalSchema.nullish(),
  protein: MacroGramsSchema.nullish(),
  carbs: MacroGramsSchema.nullish(),
  fat: MacroGramsSchema.nullish(),
});

/**
 * Body for the day-scoped variants of the log-day route. No meal details: the service reads the
 * plan itself, so the journal cannot drift from it, and one transaction replaces one request
 * per slot.
 */
export const LogWholeDaySchema = z.object({ dayOfWeek: DayOfWeekSchema, loggedDate: pastOrTodayDateSchema });
export const UnlogWholeDaySchema = z.object({ dayOfWeek: DayOfWeekSchema });
export const WholeDayResponseSchema = z.object({ affected: z.number().int().nonnegative() });

export const LogDayResponseSchema = z.object({
  marked: z.boolean(),
  dayOfWeek: DayOfWeekSchema,
  mealType: MealTypeSchema,
  loggedDate: z.string(),
});
