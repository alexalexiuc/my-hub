/**
 * Weekly menu service — menu/meal CRUD plus day-log ("logged as eaten") tracking.
 *
 * Named exports:
 * - `WeeklyMenu`, `WeeklyMenuMeal`, `WeeklyMenuMealInput`, `CreateWeeklyMenuInput`, `UpdateWeeklyMenuMealInput`, `LogMenuMealInput` — service types
 * - `MenuInputError` — a write the plan's rules forbid (a past day's plan, an empty or future slot logged)
 * - `hasAccessToMenu(userId, menuId)` — ownership check (1s promise cache)
 * - `createWeeklyMenu(input)` — transactionally create (or re-plan, per user+week) a menu with its meals and optional groceries (written to the user's shopping list); a re-plan keeps the days that have passed
 * - `updateWeeklyMenu(userId, menuId, { title?, notes? })` — patch a menu's title/prep notes without touching meals
 * - `getWeeklyMenus(userId)` — all menus, ascending by weekStart, without meal rows
 * - `getWeeklyMenu(userId, menuId)` / `getWeeklyMenuByWeek(userId, weekStart)` — single menu with meals
 * - `addMealToMenu(userId, menuId, meal)` — insert one meal; null when slot exists or no access
 * - `updateWeeklyMenuMeal(userId, menuId, dayOfWeek, mealType, updates)` — swap a slot's meal (clears its day-log)
 * - `upsertMenuMeal(userId, menuId, meal)` — set a slot's meal (insert-or-overwrite; clears its day-log)
 * - `deleteWeeklyMenuMeal(userId, menuId, dayOfWeek, mealType)` — remove a slot (clears its day-log)
 * - `deleteWeeklyMenu(userId, menuId)` / `deleteAllUserWeeklyMenus(userId)` — menu deletion (evicts access cache; the menu's unbought groceries leave the shopping list)
 * - `logMenuMeal(userId, menuId, dayOfWeek, mealType, loggedDate, meal)` — transactionally journal a meal AND mark its slot logged
 * - `unlogMenuMeal(userId, menuId, dayOfWeek, mealType)` — undo the above: drop the marker and the journal entry it created
 * - `logMenuDay(userId, menuId, dayOfWeek, loggedDate)` / `unlogMenuDay(...)` — same, for every slot of a day in one transaction
 * - `getPlannedMealsForDate(userId, date)` — the day's planned meals, each flagged logged
 * - `getLoggedDays(userId, menuId)` — `{ "day:mealType": loggedDate }` map of logged slots
 * - `getMenuStatusForRange(userId, start, end)` — per-date `{ hasMenu, logged }` for the Hub Calendar's menu icon (`logged` true only once every planned slot for that date is logged)
 *
 * There is deliberately no marker-only "mark as logged" helper: writing a day-log without its
 * journal entry is the desync `logMenuMeal`'s transaction exists to prevent, and a slot marked
 * that way would count towards adherence while never appearing in the calorie journal.
 */
import { and, asc, eq, gte, inArray, lte, notExists, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { weeklyMenus, weeklyMenuMeals, weeklyMenuDayLogs, mealLogs } from '../../db/schema/calories';
import { users } from '../../db/schema/users';
import { MealSources, type MealType } from '../../constants/calories';
import type { DayOfWeek } from '../../constants/weekly-menu';
import {
  menuShopListSource,
  removeSourcedShopListItems,
  shopListForSourcedItems,
  writeSourcedShopListItems,
  type SourceItemInput,
  type SourcedWriteResult,
} from '../shopping-lists/sources';
import { PromiseCacheX } from 'promise-cachex';
import {
  dayOfWeekMon0,
  dedupeTrimmed,
  earliestTodayFor,
  firstPlannableDay,
  latestTodayFor,
  logger,
  omitUndefined,
  shiftDateStr,
  trimOrNull,
  weekStartStr,
} from '../../utils';
import { UserInputError } from '../../utils/errors';

/** Thrown for a menu write the plan's rules forbid: editing a day that has passed, or logging an empty or future slot. */
export class MenuInputError extends UserInputError {}

const menuAccessCache = new PromiseCacheX<boolean>({ ttl: 1000 }); // 1 second

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface WeeklyMenuMealInput {
  dayOfWeek: DayOfWeek;
  mealType: MealType;
  description: string;
  /** Free-text ingredient lines, e.g. `["200g chicken breast", "1 red pepper"]`. */
  ingredients?: string[] | null;
  kcal?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
}

/**
 * Trim, drop blanks and case-insensitive duplicates from an ingredient list. An
 * absent or empty list collapses to `null` so "no ingredients" has a single
 * representation in the column.
 */
function normalizeIngredients(ingredients: string[] | null | undefined): string[] | null {
  if (ingredients == null) return null;
  const cleaned = dedupeTrimmed(ingredients);
  return cleaned.length > 0 ? cleaned : null;
}

export interface CreateWeeklyMenuInput {
  userId: string;
  weekStart: string; // YYYY-MM-DD (Monday)
  title?: string | null;
  notes?: string | null;
  meals: WeeklyMenuMealInput[];
  /**
   * The week's groceries. They go on the user's shopping list (default shopping list), tagged with the menu, and
   * replace the menu's earlier unbought items. Omit to leave the list alone.
   */
  shoppingList?: SourceItemInput[];
}

export interface WeeklyMenuMeal {
  id: number;
  menuId: string;
  dayOfWeek: DayOfWeek;
  mealType: MealType;
  description: string;
  ingredients: string[] | null;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  createdAt: Date;
}

export interface WeeklyMenu {
  menuId: string;
  userId: string;
  weekStart: string;
  title: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  meals: WeeklyMenuMeal[];
}

// ---------------------------------------------------------------------------
// Service functions
// ---------------------------------------------------------------------------

/** The menu's week and its owner's timezone, or undefined when the menu doesn't exist. */
async function menuWeekAndOwnerTimezone(
  menuId: string,
): Promise<{ weekStart: string; timezone: string | null } | undefined> {
  const [menu] = await db
    .select({ weekStart: weeklyMenus.weekStart, timezone: users.timezone })
    .from(weeklyMenus)
    .innerJoin(users, eq(users.id, weeklyMenus.userId))
    .where(eq(weeklyMenus.menuId, menuId));
  return menu;
}

/**
 * R-02: a day that has passed is read-only as a plan, so adherence can't be scored against a
 * plan rewritten to match. The Hub disables the controls; this is the same rule for the API,
 * judged by the menu owner's own today, as the Hub and the MCP tools judge it (without a timezone,
 * a day is over only once it is over everywhere).
 */
async function assertDayStillPlannable(menuId: string, dayOfWeek: DayOfWeek): Promise<void> {
  const menu = await menuWeekAndOwnerTimezone(menuId);
  if (menu && dayOfWeek < firstPlannableDay(menu.weekStart, earliestTodayFor(menu.timezone))) {
    const date = shiftDateStr(menu.weekStart, dayOfWeek);
    throw new MenuInputError(`${date} has already passed, and a past day's plan is read-only`);
  }
}

/**
 * Checks the date a menu day is logged for. False when `loggedDate` is not the calendar date that
 * `dayOfWeek` falls on in this menu's week (or there is no such menu): the date is supplied by the
 * caller, so a wrong or replayed request could journal meals against an unrelated day while the
 * menu showed the slot as logged. Throws for a day that hasn't happened yet — judged by the menu
 * owner's own today, like the past-day rule (a UTC+14 bound let a user in UTC−5 tick Tuesday's
 * meals on Monday evening); without a timezone, a day is future only once it is future everywhere.
 */
async function isLoggableMenuDate(menuId: string, dayOfWeek: DayOfWeek, loggedDate: string): Promise<boolean> {
  const menu = await menuWeekAndOwnerTimezone(menuId);
  if (!menu || shiftDateStr(menu.weekStart, dayOfWeek) !== loggedDate) return false;
  if (loggedDate > latestTodayFor(menu.timezone)) {
    throw new MenuInputError(`${loggedDate} hasn't happened yet, so its meals can't be logged as eaten`);
  }
  return true;
}

/**
 * Logging an empty slot used to journal a dish that was never on the menu and mark the slot as
 * eaten; a single slot must have a planned meal to log.
 */
async function assertSlotPlanned(menuId: string, dayOfWeek: DayOfWeek, mealType: MealType): Promise<void> {
  const [planned] = await db
    .select({ id: weeklyMenuMeals.id })
    .from(weeklyMenuMeals)
    .where(
      and(
        eq(weeklyMenuMeals.menuId, menuId),
        eq(weeklyMenuMeals.dayOfWeek, dayOfWeek),
        eq(weeklyMenuMeals.mealType, mealType),
      ),
    );
  if (!planned) throw new MenuInputError('Nothing is planned for that meal slot, so there is nothing to log');
}

export async function hasAccessToMenu(userId: string, menuId: string): Promise<boolean> {
  return menuAccessCache.get(`${userId}:${menuId}`, async () => {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(weeklyMenus)
      .where(and(eq(weeklyMenus.userId, userId), eq(weeklyMenus.menuId, menuId)));

    return (row?.count ?? 0) > 0;
  });
}

/**
 * Create a new weekly menu with its meals — and optionally its groceries — for a user.
 * The groceries go on the user's shopping list (see `writeSourcedShopListItems`), tagged with the menu.
 * If a menu for the same weekStart already exists, it is re-planned in place (same menuId): its
 * title and notes are replaced, so are the menu's unbought groceries when new ones are given, and so
 * are the meals from today onwards — except a
 * slot already ticked as eaten, which keeps its meal and tick: dropping the tick orphaned the
 * journal entry it wrote, and ticking the slot again counted the meal twice.
 * R-02: days that have passed (by the user's own today) are left as they are — the input's meals
 * for them are ignored — so adherence is still scored against the plan the user actually had. A
 * week that has passed entirely is refused rather than saved with none of its meals.
 * Duplicate (dayOfWeek, mealType) slots in the input collapse to the first occurrence
 * (enforced by the `uq_weekly_menu_meal_slot` unique constraint + onConflictDoNothing).
 *
 * The whole write runs in one transaction, so a failure part-way through cannot leave the
 * user with half of the old plan and half of the new one.
 */
export async function createWeeklyMenu(
  input: CreateWeeklyMenuInput,
): Promise<WeeklyMenu & { shoppingList: SourcedWriteResult | null }> {
  // R-01: day numbers count from the week's Monday, so any other start maps every meal to the wrong date.
  if (weekStartStr(input.weekStart) !== input.weekStart) {
    throw new MenuInputError(`${input.weekStart} is not a Monday; a menu's week starts on its Monday`);
  }

  return db.transaction(async tx => {
    // Locking the user's row serialises their plans: two concurrent calls for a new week each saw
    // no menu and created one, and two re-plans each cleared the week and then merged their slots.
    // The week's menu is read in its own statement, after the lock: under READ COMMITTED a statement
    // that waited on the lock still answers from the snapshot it took before waiting, so a joined
    // read missed the menu the other plan had just created. uq_weekly_menus_user_week backs it up.
    const [owner] = await tx
      .select({ timezone: users.timezone })
      .from(users)
      .where(eq(users.id, input.userId))
      .for('update');
    const [existing] = await tx
      .select({ menuId: weeklyMenus.menuId })
      .from(weeklyMenus)
      .where(and(eq(weeklyMenus.userId, input.userId), eq(weeklyMenus.weekStart, input.weekStart)));
    // Without a timezone a day is over only once it is over everywhere.
    const firstOpen = firstPlannableDay(input.weekStart, earliestTodayFor(owner?.timezone));
    if (firstOpen === 7) {
      throw new MenuInputError(
        `The week of ${input.weekStart} has already passed, and a past week's plan is read-only`,
      );
    }
    const openFrom = firstOpen as DayOfWeek;
    const existingId = existing?.menuId ?? null;
    const menuId = existingId ?? crypto.randomUUID();
    // R-06: a blank title or note is stored as null, whichever client sent it.
    const details = { title: trimOrNull(input.title) ?? null, notes: trimOrNull(input.notes) ?? null };

    const [menu] = existingId
      ? await tx
          .update(weeklyMenus)
          .set({ ...details, updatedAt: new Date() })
          .where(eq(weeklyMenus.menuId, menuId))
          .returning()
      : await tx
          .insert(weeklyMenus)
          .values({ menuId, userId: input.userId, weekStart: input.weekStart, ...details })
          .returning();
    if (!menu) throw new Error('Menu write did not return a row');

    if (existingId) {
      // A ticked slot keeps its meal, so the insert below skips that slot (onConflictDoNothing).
      const ticked = tx
        .select({ id: weeklyMenuDayLogs.id })
        .from(weeklyMenuDayLogs)
        .where(
          and(
            eq(weeklyMenuDayLogs.menuId, weeklyMenuMeals.menuId),
            eq(weeklyMenuDayLogs.dayOfWeek, weeklyMenuMeals.dayOfWeek),
            eq(weeklyMenuDayLogs.mealType, weeklyMenuMeals.mealType),
          ),
        );
      await tx
        .delete(weeklyMenuMeals)
        .where(and(eq(weeklyMenuMeals.menuId, menuId), gte(weeklyMenuMeals.dayOfWeek, openFrom), notExists(ticked)));
    }

    const newMeals = input.meals.filter(m => m.dayOfWeek >= openFrom);
    if (newMeals.length > 0) {
      await tx
        .insert(weeklyMenuMeals)
        .values(
          newMeals.map(m => ({
            menuId,
            dayOfWeek: m.dayOfWeek,
            mealType: m.mealType,
            description: m.description,
            ingredients: normalizeIngredients(m.ingredients),
            kcal: m.kcal ?? null,
            protein: m.protein ?? null,
            carbs: m.carbs ?? null,
            fat: m.fat ?? null,
          })),
        )
        .onConflictDoNothing();
    }
    // The whole week, kept days included, in the order every read of a menu returns it.
    const meals = await tx
      .select()
      .from(weeklyMenuMeals)
      .where(eq(weeklyMenuMeals.menuId, menuId))
      .orderBy(weeklyMenuMeals.dayOfWeek, weeklyMenuMeals.mealType);

    const groceries = input.shoppingList ?? [];
    const shoppingList = groceries.length
      ? await writeSourcedShopListItems(
          input.userId,
          {
            source: menuShopListSource(menuId),
            list: await shopListForSourcedItems(input.userId, tx),
            items: groceries,
            replace: true,
          },
          tx,
        )
      : null;

    return { ...menu, meals, shoppingList };
  });
}

export interface UpdateWeeklyMenuInput {
  title?: string | null;
  notes?: string | null;
}

/**
 * Patch a menu's title and/or prep notes without touching its meals. Follows update semantics:
 * `undefined` leaves a field unchanged, `null` clears it. Returns the updated menu row
 * (without meals), or null when the menu doesn't belong to the user.
 */
export async function updateWeeklyMenu(
  userId: string,
  menuId: string,
  updates: UpdateWeeklyMenuInput,
): Promise<Omit<WeeklyMenu, 'meals'> | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized menu update attempt by user ${userId} to menu ${menuId}`);
    return null;
  }

  const patch = omitUndefined({ title: trimOrNull(updates.title), notes: trimOrNull(updates.notes) });
  if (Object.keys(patch).length === 0) {
    const [row] = await db.select().from(weeklyMenus).where(eq(weeklyMenus.menuId, menuId));
    return row ?? null;
  }

  const [updated] = await db
    .update(weeklyMenus)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(weeklyMenus.menuId, menuId))
    .returning();

  return updated ?? null;
}

/**
 * Get all weekly menus for a user, oldest first (ascending by weekStart), without meal rows.
 */
export async function getWeeklyMenus(userId: string): Promise<Omit<WeeklyMenu, 'meals'>[]> {
  return db.select().from(weeklyMenus).where(eq(weeklyMenus.userId, userId)).orderBy(asc(weeklyMenus.weekStart));
}

async function getWeeklyMenuWhere(where: ReturnType<typeof and>): Promise<WeeklyMenu | null> {
  const [menu] = await db.select().from(weeklyMenus).where(where);

  if (!menu) return null;

  const meals = await db
    .select()
    .from(weeklyMenuMeals)
    .where(eq(weeklyMenuMeals.menuId, menu.menuId))
    .orderBy(weeklyMenuMeals.dayOfWeek, weeklyMenuMeals.mealType);

  return { ...menu, meals };
}

/**
 * Get a single weekly menu with its meals.
 */
export async function getWeeklyMenu(userId: string, menuId: string): Promise<WeeklyMenu | null> {
  return getWeeklyMenuWhere(and(eq(weeklyMenus.userId, userId), eq(weeklyMenus.menuId, menuId)));
}

/**
 * Get the menu for a specific week start date, or null if none exists.
 */
export async function getWeeklyMenuByWeek(userId: string, weekStart: string): Promise<WeeklyMenu | null> {
  return getWeeklyMenuWhere(and(eq(weeklyMenus.userId, userId), eq(weeklyMenus.weekStart, weekStart)));
}

/**
 * Add a new meal to an existing weekly menu.
 * Returns null if the menu doesn't belong to the user or the slot already exists.
 */
export async function addMealToMenu(
  userId: string,
  menuId: string,
  meal: WeeklyMenuMealInput,
): Promise<WeeklyMenuMeal | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized addMeal attempt by user ${userId} to menu ${menuId}`);
    return null;
  }
  await assertDayStillPlannable(menuId, meal.dayOfWeek);

  const [inserted] = await db
    .insert(weeklyMenuMeals)
    .values({
      menuId,
      dayOfWeek: meal.dayOfWeek,
      mealType: meal.mealType,
      description: meal.description,
      ingredients: normalizeIngredients(meal.ingredients),
      kcal: meal.kcal ?? null,
      protein: meal.protein ?? null,
      carbs: meal.carbs ?? null,
      fat: meal.fat ?? null,
    })
    .onConflictDoNothing()
    .returning();

  return inserted ?? null;
}

export interface UpdateWeeklyMenuMealInput {
  description: string;
  ingredients?: string[] | null;
  kcal?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
}

/** Remove any "logged" marker for a meal slot — the log refers to the dish that occupied it. */
async function clearDayLogForSlot(menuId: string, dayOfWeek: DayOfWeek, mealType: MealType): Promise<void> {
  await db
    .delete(weeklyMenuDayLogs)
    .where(
      and(
        eq(weeklyMenuDayLogs.menuId, menuId),
        eq(weeklyMenuDayLogs.dayOfWeek, dayOfWeek),
        eq(weeklyMenuDayLogs.mealType, mealType),
      ),
    );
}

/**
 * Update (swap) a single meal in a weekly menu.
 * Verifies ownership via userId. Returns the updated meal or null if not found.
 * Clears any day-log for the slot — the previous dish's "logged" state must not
 * carry over to the replacement meal.
 */
export async function updateWeeklyMenuMeal(
  userId: string,
  menuId: string,
  dayOfWeek: DayOfWeek,
  mealType: MealType,
  updates: UpdateWeeklyMenuMealInput,
): Promise<WeeklyMenuMeal | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized update attempt by user ${userId} to menu ${menuId}`);
    return null;
  }
  await assertDayStillPlannable(menuId, dayOfWeek);

  // A swap replaces the whole dish, so unspecified macros and ingredients are cleared (null)
  // rather than inherited from the previous meal — otherwise "Plain oats" would keep the old
  // salmon's macros and ingredient list.
  const [updated] = await db
    .update(weeklyMenuMeals)
    .set({
      description: updates.description,
      ingredients: normalizeIngredients(updates.ingredients),
      kcal: updates.kcal ?? null,
      protein: updates.protein ?? null,
      carbs: updates.carbs ?? null,
      fat: updates.fat ?? null,
    })
    .where(
      and(
        eq(weeklyMenuMeals.menuId, menuId),
        eq(weeklyMenuMeals.dayOfWeek, dayOfWeek),
        eq(weeklyMenuMeals.mealType, mealType),
      ),
    )
    .returning();

  if (!updated) return null;

  await clearDayLogForSlot(menuId, dayOfWeek, mealType);

  return updated;
}

/**
 * Set a meal slot: insert the meal, or overwrite the existing dish if the
 * `(menuId, dayOfWeek, mealType)` slot is already taken. Collapses "add" and "swap" into a
 * single idempotent write for callers that just want a slot to hold a given meal (used by the
 * `calories_set_menu_meal` MCP tool). Clears the slot's day-log so a re-defined dish never
 * appears pre-logged. Returns the meal, or null if the menu doesn't belong to the user.
 */
export async function upsertMenuMeal(
  userId: string,
  menuId: string,
  meal: WeeklyMenuMealInput,
): Promise<WeeklyMenuMeal | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized upsertMeal attempt by user ${userId} to menu ${menuId}`);
    return null;
  }
  // The MCP `calories_set_menu_meal` path: a past day's plan is read-only there too.
  await assertDayStillPlannable(menuId, meal.dayOfWeek);

  const values = {
    ingredients: normalizeIngredients(meal.ingredients),
    kcal: meal.kcal ?? null,
    protein: meal.protein ?? null,
    carbs: meal.carbs ?? null,
    fat: meal.fat ?? null,
  };

  const [upserted] = await db
    .insert(weeklyMenuMeals)
    .values({ menuId, dayOfWeek: meal.dayOfWeek, mealType: meal.mealType, description: meal.description, ...values })
    .onConflictDoUpdate({
      target: [weeklyMenuMeals.menuId, weeklyMenuMeals.dayOfWeek, weeklyMenuMeals.mealType],
      set: { description: meal.description, ...values },
    })
    .returning();

  if (!upserted) return null;

  await clearDayLogForSlot(menuId, meal.dayOfWeek, meal.mealType);

  return upserted;
}

/**
 * Delete a single meal slot from a weekly menu.
 * Verifies ownership via userId and also clears any day-log for the same slot so a
 * re-added meal does not appear pre-logged. Returns true if a meal row was removed.
 */
export async function deleteWeeklyMenuMeal(
  userId: string,
  menuId: string,
  dayOfWeek: DayOfWeek,
  mealType: MealType,
): Promise<boolean> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized delete-meal attempt by user ${userId} to menu ${menuId}`);
    return false;
  }
  await assertDayStillPlannable(menuId, dayOfWeek);

  const deleted = await db
    .delete(weeklyMenuMeals)
    .where(
      and(
        eq(weeklyMenuMeals.menuId, menuId),
        eq(weeklyMenuMeals.dayOfWeek, dayOfWeek),
        eq(weeklyMenuMeals.mealType, mealType),
      ),
    )
    .returning({ id: weeklyMenuMeals.id });

  if (deleted.length === 0) return false;

  await clearDayLogForSlot(menuId, dayOfWeek, mealType);

  return true;
}

/**
 * Delete a weekly menu (cascades to meals).
 */
export async function deleteWeeklyMenu(userId: string, menuId: string): Promise<boolean> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized delete attempt by user ${userId} to menu ${menuId}`);
    return false;
  }

  const result = await db.transaction(async tx => {
    await removeSourcedShopListItems([menuShopListSource(menuId)], tx);
    return tx.delete(weeklyMenus).where(eq(weeklyMenus.menuId, menuId)).returning({ menuId: weeklyMenus.menuId });
  });

  // Drop the cached access grant so follow-up calls within the TTL see the deletion
  // instead of inserting rows that reference the removed menu (FK violation).
  menuAccessCache.delete(`${userId}:${menuId}`);

  return result.length > 0;
}

/**
 * Delete all weekly menus for a user. Used by the "delete all my data" flow.
 */
export async function deleteAllUserWeeklyMenus(userId: string): Promise<number> {
  logger.info(`Deleting all weekly menus for user ${userId}`);
  const deleted = await db.transaction(async tx => {
    const rows = await tx
      .delete(weeklyMenus)
      .where(eq(weeklyMenus.userId, userId))
      .returning({ menuId: weeklyMenus.menuId });
    await removeSourcedShopListItems(
      rows.map(r => menuShopListSource(r.menuId)),
      tx,
    );
    return rows;
  });

  for (const row of deleted) {
    menuAccessCache.delete(`${userId}:${row.menuId}`);
  }

  return deleted.length;
}

// ---------------------------------------------------------------------------
// Day log tracking
// ---------------------------------------------------------------------------

export interface LogMenuMealInput {
  description: string;
  kcal?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
}

/**
 * Log a planned menu meal as eaten: writes the calorie-journal entry (`meal_logs`) and
 * the slot's day-log marker in a single transaction, so a partial failure can never
 * leave a journal entry without the marker (or vice versa). The day-log marker doubles
 * as the dedupe key — if the slot is already logged, no second journal entry is created.
 * Returns false when the menu doesn't belong to the user.
 */
export async function logMenuMeal(
  userId: string,
  menuId: string,
  dayOfWeek: DayOfWeek,
  mealType: MealType,
  loggedDate: string,
  meal: LogMenuMealInput,
): Promise<boolean> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized log attempt by user ${userId} to menu ${menuId}`);
    return false;
  }

  if (!(await isLoggableMenuDate(menuId, dayOfWeek, loggedDate))) {
    logger.warn(`Rejected log for menu ${menuId}: ${loggedDate} is not day ${dayOfWeek} of its week`);
    return false;
  }
  await assertSlotPlanned(menuId, dayOfWeek, mealType);

  await db.transaction(async tx => {
    // Marker first: its unique slot constraint is what makes this call idempotent, and inserting
    // the journal row before knowing whether the slot was free would orphan it on a re-log.
    const marked = await tx
      .insert(weeklyMenuDayLogs)
      .values({ menuId, dayOfWeek, mealType, loggedDate })
      .onConflictDoNothing()
      .returning({ id: weeklyMenuDayLogs.id });

    // Slot already logged — keep the call idempotent instead of duplicating the journal entry.
    if (marked.length === 0) return;

    const mealId = crypto.randomUUID();
    await tx.insert(mealLogs).values({
      mealId,
      userId,
      date: loggedDate,
      mealType,
      description: meal.description,
      kcal: meal.kcal != null ? Math.round(meal.kcal) : null,
      protein: meal.protein ?? null,
      carbs: meal.carbs ?? null,
      fat: meal.fat ?? null,
      source: MealSources.hub,
    });

    // Point the marker at the row it just created. Separate statement because the foreign key is
    // checked immediately, so the reference cannot be written before the journal row exists.
    await tx.update(weeklyMenuDayLogs).set({ mealLogId: mealId }).where(eq(weeklyMenuDayLogs.id, marked[0]!.id));
  });

  return true;
}

/**
 * Undo `logMenuMeal`: drop the slot's logged marker and the journal entry it created, in one
 * transaction. The entry is matched on the fields `logMenuMeal` wrote (date, meal type and the
 * dish's description) rather than by id, since the marker holds no reference to it — if the user
 * has since edited that journal entry by hand, only the marker is removed and their edit stands.
 * Returns false when the menu isn't the user's or the slot wasn't logged.
 */
export async function unlogMenuMeal(
  userId: string,
  menuId: string,
  dayOfWeek: DayOfWeek,
  mealType: MealType,
): Promise<boolean> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized unlog attempt by user ${userId} to menu ${menuId}`);
    return false;
  }

  return db.transaction(async tx => {
    const [marker] = await tx
      .delete(weeklyMenuDayLogs)
      .where(
        and(
          eq(weeklyMenuDayLogs.menuId, menuId),
          eq(weeklyMenuDayLogs.dayOfWeek, dayOfWeek),
          eq(weeklyMenuDayLogs.mealType, mealType),
        ),
      )
      .returning({ mealLogId: weeklyMenuDayLogs.mealLogId });

    if (!marker) return false;

    // Delete by id: matching on (date, meal type, description) instead would also hit entries the
    // user added by hand that happen to name the same dish. A null id means the marker predates
    // the column — the marker still goes, but its entry is left rather than guessed at.
    if (marker.mealLogId) {
      await tx.delete(mealLogs).where(and(eq(mealLogs.userId, userId), eq(mealLogs.mealId, marker.mealLogId)));
    }

    return true;
  });
}

/**
 * Log every not-yet-logged meal of a day in one transaction. The alternative — the client firing
 * one request per slot — leaves a half-logged day when any of them fails, which is the same
 * desync `logMenuMeal` guards against, one level up. Meal details are read here rather than sent
 * by the caller, so the journal always mirrors the plan.
 *
 * Returns the number of slots newly logged, or null when the menu isn't the user's.
 */
export async function logMenuDay(
  userId: string,
  menuId: string,
  dayOfWeek: DayOfWeek,
  loggedDate: string,
): Promise<number | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized day-log attempt by user ${userId} to menu ${menuId}`);
    return null;
  }

  if (!(await isLoggableMenuDate(menuId, dayOfWeek, loggedDate))) {
    logger.warn(`Rejected day-log for menu ${menuId}: ${loggedDate} is not day ${dayOfWeek} of its week`);
    return null;
  }

  return db.transaction(async tx => {
    const planned = await tx
      .select()
      .from(weeklyMenuMeals)
      .where(and(eq(weeklyMenuMeals.menuId, menuId), eq(weeklyMenuMeals.dayOfWeek, dayOfWeek)));

    if (planned.length === 0) return 0;

    // onConflictDoNothing makes this idempotent: slots already logged return no row and are
    // skipped below, so re-running never duplicates a journal entry.
    const marked = await tx
      .insert(weeklyMenuDayLogs)
      .values(planned.map(m => ({ menuId, dayOfWeek, mealType: m.mealType, loggedDate })))
      .onConflictDoNothing()
      .returning({ mealType: weeklyMenuDayLogs.mealType });

    if (marked.length === 0) return 0;

    const newlyLogged = new Set(marked.map(m => m.mealType));
    const rows = planned
      .filter(m => newlyLogged.has(m.mealType))
      .map(m => ({
        mealId: crypto.randomUUID(),
        userId,
        date: loggedDate,
        mealType: m.mealType,
        description: m.description,
        kcal: m.kcal != null ? Math.round(m.kcal) : null,
        protein: m.protein,
        carbs: m.carbs,
        fat: m.fat,
        source: MealSources.hub,
      }));

    await tx.insert(mealLogs).values(rows);

    // Link each marker to the entry it created, so undo can delete by id instead of guessing
    // from the description. Written after the insert: the foreign key is checked immediately.
    for (const row of rows) {
      await tx
        .update(weeklyMenuDayLogs)
        .set({ mealLogId: row.mealId })
        .where(
          and(
            eq(weeklyMenuDayLogs.menuId, menuId),
            eq(weeklyMenuDayLogs.dayOfWeek, dayOfWeek),
            eq(weeklyMenuDayLogs.mealType, row.mealType),
          ),
        );
    }

    return marked.length;
  });
}

/**
 * Undo `logMenuDay` for a whole day: drop every marker and the journal entries they created,
 * in one transaction. Same matching caveat as `unlogMenuMeal` — an entry the user has since
 * edited by hand no longer matches and is left alone.
 *
 * Returns the number of slots un-logged, or null when the menu isn't the user's.
 */
export async function unlogMenuDay(userId: string, menuId: string, dayOfWeek: DayOfWeek): Promise<number | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized day-unlog attempt by user ${userId} to menu ${menuId}`);
    return null;
  }

  return db.transaction(async tx => {
    const markers = await tx
      .delete(weeklyMenuDayLogs)
      .where(and(eq(weeklyMenuDayLogs.menuId, menuId), eq(weeklyMenuDayLogs.dayOfWeek, dayOfWeek)))
      .returning({ mealLogId: weeklyMenuDayLogs.mealLogId });

    if (markers.length === 0) return 0;

    // By id, for the same reason as unlogMenuMeal: a description match would also delete meals
    // the user logged by hand. Markers written before the column exists carry no id and are
    // simply dropped, leaving their entry in the journal rather than deleting the wrong one.
    const mealLogIds = markers.map(m => m.mealLogId).filter((id): id is string => id !== null);
    if (mealLogIds.length > 0) {
      await tx.delete(mealLogs).where(and(eq(mealLogs.userId, userId), inArray(mealLogs.mealId, mealLogIds)));
    }

    return markers.length;
  });
}

/** A planned meal plus whether its slot has been logged. */
export interface PlannedMealForDate extends WeeklyMenuMeal {
  logged: boolean;
}

/**
 * The meals planned for one calendar date, each flagged with whether it has been logged. Lives
 * here rather than being assembled by a route: "what am I eating, and have I had it yet" is a
 * domain question, and both the Hub and the MCP tools ask it.
 *
 * Returns an empty list when the date's week has no menu.
 */
export async function getPlannedMealsForDate(userId: string, date: string): Promise<PlannedMealForDate[]> {
  const weekStart = weekStartStr(date);
  const menu = await getWeeklyMenuByWeek(userId, weekStart);
  if (!menu) return [];

  const dayOfWeek = dayOfWeekMon0(date);
  // Ownership was established by the menu lookup above, so the marker read skips re-checking it.
  const markers = await readDayLogs(menu.menuId);

  return menu.meals
    .filter(m => m.dayOfWeek === dayOfWeek)
    .map(m => ({ ...m, logged: `${m.dayOfWeek}:${m.mealType}` in markers }));
}

/** Day-log markers for a menu, without an ownership check — callers must have established it. */
async function readDayLogs(menuId: string): Promise<Record<string, string>> {
  const rows = await db
    .select({
      dayOfWeek: weeklyMenuDayLogs.dayOfWeek,
      mealType: weeklyMenuDayLogs.mealType,
      loggedDate: weeklyMenuDayLogs.loggedDate,
    })
    .from(weeklyMenuDayLogs)
    .where(eq(weeklyMenuDayLogs.menuId, menuId));

  return Object.fromEntries(rows.map(r => [`${r.dayOfWeek}:${r.mealType}`, r.loggedDate]));
}

/**
 * Get all logged meals for a menu as a set of `${dayOfWeek}:${mealType}` keys.
 */
export async function getLoggedDays(userId: string, menuId: string): Promise<Record<string, string>> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized access attempt by user ${userId} to menu ${menuId}`);
    return {};
  }

  return readDayLogs(menuId);
}

export interface DayMenuStatus {
  hasMenu: boolean;
  /** True only when `hasMenu` and every planned slot for that date has been logged. */
  logged: boolean;
}

/**
 * Per-date `{ hasMenu, logged }` for every day in `[start, end]` that a weekly menu covers — the
 * Hub Calendar's menu icon needs this in one shot for a whole month rather than one
 * `getPlannedMealsForDate` call per day. Three batch queries (menus in range, their meals, their
 * day-logs) regardless of how many days the range spans, mirroring `getDailySummariesForRange`.
 * Dates with no menu are simply absent from the result.
 */
export async function getMenuStatusForRange(
  userId: string,
  start: string,
  end: string,
): Promise<Record<string, DayMenuStatus>> {
  const startWeek = weekStartStr(start);
  const endWeek = weekStartStr(end);

  const menus = await db
    .select({ menuId: weeklyMenus.menuId, weekStart: weeklyMenus.weekStart })
    .from(weeklyMenus)
    .where(
      and(eq(weeklyMenus.userId, userId), gte(weeklyMenus.weekStart, startWeek), lte(weeklyMenus.weekStart, endWeek)),
    );

  if (menus.length === 0) return {};

  const menuIds = menus.map(m => m.menuId);
  const weekStartByMenu = new Map(menus.map(m => [m.menuId, m.weekStart]));

  const [meals, logs] = await Promise.all([
    db
      .select({
        menuId: weeklyMenuMeals.menuId,
        dayOfWeek: weeklyMenuMeals.dayOfWeek,
        mealType: weeklyMenuMeals.mealType,
      })
      .from(weeklyMenuMeals)
      .where(inArray(weeklyMenuMeals.menuId, menuIds)),
    db
      .select({
        menuId: weeklyMenuDayLogs.menuId,
        dayOfWeek: weeklyMenuDayLogs.dayOfWeek,
        mealType: weeklyMenuDayLogs.mealType,
      })
      .from(weeklyMenuDayLogs)
      .where(inArray(weeklyMenuDayLogs.menuId, menuIds)),
  ]);

  const loggedSlots = new Set(logs.map(l => `${l.menuId}:${l.dayOfWeek}:${l.mealType}`));

  const statuses: Record<string, DayMenuStatus> = {};
  for (const meal of meals) {
    const weekStart = weekStartByMenu.get(meal.menuId);
    if (!weekStart) continue;
    const date = shiftDateStr(weekStart, meal.dayOfWeek);
    if (date < start || date > end) continue;

    const entry = statuses[date] ?? { hasMenu: false, logged: true };
    entry.hasMenu = true;
    entry.logged = entry.logged && loggedSlots.has(`${meal.menuId}:${meal.dayOfWeek}:${meal.mealType}`);
    statuses[date] = entry;
  }

  return statuses;
}
