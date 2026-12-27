import { and, asc, between, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { mealLogs } from '../../db/schema/calories';
import type { MealLog, NewMealLog } from '../../types';
import { MealSources, type MealType } from '../../constants';
import { omitUndefined } from '../../utils/objects';
import { UserInputError } from '../../utils/errors';
import { isFutureDateForUser } from '../users/users';

export interface GetMealsFilter {
  date?: string;
  mealType?: MealType;
  limit?: number;
  /** Number of meal logs to skip for pagination. Defaults to 0 if not provided. */
  offset?: number;
  /** By when the meal was eaten: `asc` (the default) oldest first, `desc` newest first. */
  order?: 'asc' | 'desc';
}

/**
 * The order meals are read in: by day, then time eaten. A meal added later to a past day carries the
 * time it was added, so the day comes first; the id keeps meals of the same moment in the order they
 * were written.
 */
const eatenOrder = (direction: typeof asc | typeof desc = asc) => [
  direction(mealLogs.date),
  direction(mealLogs.loggedAt),
  direction(mealLogs.id),
];

/** Thrown for a meal dated on a day that hasn't happened yet for the user. */
export class MealDateError extends UserInputError {}

/**
 * A meal is eaten, so it can't be dated after the user's own today. The Hub and MCP inputs only
 * bound dates by UTC+14, which let a user in UTC−5 log tomorrow's meals on a Monday evening.
 */
async function assertMealDayStarted(userId: string, date: string, timezone?: string | null): Promise<void> {
  if (await isFutureDateForUser(userId, date, timezone)) {
    throw new MealDateError(`${date} hasn't happened yet, so meals can't be logged for it`);
  }
}

/**
 * Journals one meal; refused (`MealDateError`) for a day that hasn't started for the user. Pass the
 * user's `timezone` when the caller has it (null = none set), so no user lookup is needed.
 * `loggedAt` is when it was eaten, which orders the day's meals; it defaults to now.
 */
export async function logMeal(
  data: Omit<NewMealLog, 'id' | 'createdAt'>,
  { timezone }: { timezone?: string | null } = {},
): Promise<MealLog> {
  await assertMealDayStarted(data.userId, data.date, timezone);
  const [row] = await db.insert(mealLogs).values(data).returning();
  if (!row) throw new Error('Insert did not return a row');
  return row;
}

/**
 * Journals the entries of one meal (e.g. its items) for one user and date, in a single insert: all
 * are saved or none. Refused (`MealDateError`) for a day that hasn't started for the user. They are
 * stamped `loggedAt` (default now) a millisecond apart, so the day lists them in the order given.
 */
export async function logMeals(
  meal: Pick<NewMealLog, 'userId' | 'date'> & { loggedAt?: Date | undefined },
  entries: Omit<NewMealLog, 'id' | 'createdAt' | 'userId' | 'date' | 'loggedAt'>[],
  { timezone }: { timezone?: string | null } = {},
): Promise<MealLog[]> {
  if (entries.length === 0) return [];
  await assertMealDayStarted(meal.userId, meal.date, timezone);
  const base = (meal.loggedAt ?? new Date()).getTime();
  const rows = entries.map((entry, i) => ({
    ...entry,
    userId: meal.userId,
    date: meal.date,
    loggedAt: new Date(base + i),
  }));
  return db.insert(mealLogs).values(rows).returning();
}

/**
 * Fetch meal logs for a user with optional filtering by date and meal type, and support for pagination via limit and offset.
 * The order (`eatenOrder`, reversed with `desc`) is total, so pages never overlap.
 */
export async function getMeals(userId: string, filter: GetMealsFilter = {}): Promise<MealLog[]> {
  const { date, mealType, limit, offset = 0, order = 'asc' } = filter;

  const conditions = [eq(mealLogs.userId, userId), isNotNull(mealLogs.mealId)];
  if (date !== undefined) conditions.push(eq(mealLogs.date, date));
  if (mealType !== undefined) conditions.push(eq(mealLogs.mealType, mealType));

  const query = db
    .select()
    .from(mealLogs)
    .where(and(...conditions))
    .orderBy(...eatenOrder(order === 'desc' ? desc : asc))
    .offset(offset);

  // Drizzle's `limit()` mutates the builder and returns it, so applying it without reassigning
  // is correct here.
  if (limit !== undefined) query.limit(limit);

  const rows = await query;

  return rows;
}

export async function getMealsForDate(userId: string, date: string): Promise<MealLog[]> {
  return db
    .select()
    .from(mealLogs)
    .where(and(eq(mealLogs.userId, userId), eq(mealLogs.date, date), isNotNull(mealLogs.mealId)))
    .orderBy(...eatenOrder());
}

export async function getMealsForDateRange(userId: string, start: string, end: string): Promise<MealLog[]> {
  return db
    .select()
    .from(mealLogs)
    .where(and(eq(mealLogs.userId, userId), between(mealLogs.date, start, end), isNotNull(mealLogs.mealId)))
    .orderBy(...eatenOrder());
}

export async function deleteAllUserMeals(userId: string): Promise<number> {
  const rows = await db.delete(mealLogs).where(eq(mealLogs.userId, userId)).returning({ id: mealLogs.id });
  return rows.length;
}

/**
 * Patch a meal the user owns. `undefined` leaves a field untouched, `null` clears it — so the
 * caller can distinguish "not editing the calories" from "this meal has no calorie count".
 * Moving it to another `date` is refused (`MealDateError`) for a day that hasn't started for the
 * user; pass their `timezone` when the caller has it. Returns null when no meal with that id
 * belongs to the user.
 */
export async function updateMeal(
  userId: string,
  mealId: string,
  data: Partial<
    Pick<MealLog, 'description' | 'kcal' | 'protein' | 'carbs' | 'fat' | 'mealType' | 'notes' | 'date' | 'loggedAt'>
  >,
  { timezone }: { timezone?: string | null } = {},
): Promise<MealLog | null> {
  if (data.date !== undefined) await assertMealDayStarted(userId, data.date, timezone);
  const [row] = await db
    .update(mealLogs)
    .set(omitUndefined(data))
    .where(and(eq(mealLogs.userId, userId), eq(mealLogs.mealId, mealId)))
    .returning();
  return row ?? null;
}

export async function deleteMeal(userId: string, mealId: string): Promise<MealLog | null> {
  const [row] = await db
    .delete(mealLogs)
    .where(and(eq(mealLogs.userId, userId), eq(mealLogs.mealId, mealId)))
    .returning();
  return row ?? null;
}

/**
 * One previously logged meal, offered as a one-tap starting point for a new log.
 * `description` carries the casing of the most recent entry; the macros are that same entry's.
 */
export interface RecentMealSuggestion {
  description: string;
  mealType: MealType;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

/**
 * The user's most recently logged meals, one row per distinct description (compared
 * case-insensitively, so "Greek yogurt" and "greek yogurt" are the same dish), newest first.
 *
 * Exists so logging a meal you eat regularly is a tap rather than re-typing a description and
 * four numbers. Each row carries the macros from the latest time that dish was logged, which is
 * the best guess at what it will be this time — the user can still adjust before saving.
 *
 * @param userId  Owner of the meal logs.
 * @param limit   Maximum suggestions to return. Defaults to 12.
 */
export async function getRecentMealSuggestions(userId: string, limit = 12): Promise<RecentMealSuggestion[]> {
  const normalizedDescription = sql`lower(${mealLogs.description})`;

  // DISTINCT ON keeps the newest row per description, but Postgres requires its ORDER BY to
  // lead with the distinct expression — which is not the order the caller wants. Hence the
  // subquery: dedupe inside, order by recency outside.
  const newestPerDescription = db
    .selectDistinctOn([normalizedDescription], {
      description: mealLogs.description,
      mealType: mealLogs.mealType,
      kcal: mealLogs.kcal,
      protein: mealLogs.protein,
      carbs: mealLogs.carbs,
      fat: mealLogs.fat,
      loggedAt: mealLogs.loggedAt,
    })
    .from(mealLogs)
    .where(and(eq(mealLogs.userId, userId), isNotNull(mealLogs.mealId)))
    .orderBy(normalizedDescription, desc(mealLogs.loggedAt))
    .as('newest_per_description');

  const rows = await db
    .select({
      description: newestPerDescription.description,
      mealType: newestPerDescription.mealType,
      kcal: newestPerDescription.kcal,
      protein: newestPerDescription.protein,
      carbs: newestPerDescription.carbs,
      fat: newestPerDescription.fat,
    })
    .from(newestPerDescription)
    .orderBy(desc(newestPerDescription.loggedAt))
    .limit(limit);

  return rows;
}

/** Thrown when a copy would land on a day that must be empty but already has meals. */
export class MealCopyError extends UserInputError {}

/**
 * Copies every meal logged on `fromDate` onto `toDate`, in one transaction, keeping the source
 * day's order — the quick fill for the days you eat the same as some day before. With
 * `onlyIfEmpty` the copy is refused (`MealCopyError`) when `toDate` already has meals, so a
 * double click or a stale screen can't double a day up. Copies onto the same user and day are
 * serialised by an advisory lock, so two at once can't both find the day empty. A copy onto the
 * source day itself is refused too, and so is a target day that hasn't started for the user (pass
 * their `timezone` to skip looking it up).
 *
 * @returns The new meal logs, empty when `fromDate` had nothing to copy.
 */
export async function copyMealsToDate(
  userId: string,
  fromDate: string,
  toDate: string,
  { onlyIfEmpty = false, timezone }: { onlyIfEmpty?: boolean; timezone?: string | null } = {},
): Promise<MealLog[]> {
  if (fromDate === toDate) throw new MealCopyError("Can't copy a day's meals onto the same day");
  await assertMealDayStarted(userId, toDate, timezone);
  return db.transaction(async tx => {
    // Held until the transaction ends: a concurrent copy onto this day waits, then sees these rows.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`meal-copy:${userId}:${toDate}`}))`);
    const ofDay = (date: string) =>
      and(eq(mealLogs.userId, userId), eq(mealLogs.date, date), isNotNull(mealLogs.mealId));
    if (onlyIfEmpty) {
      const [existing] = await tx.select({ id: mealLogs.id }).from(mealLogs).where(ofDay(toDate)).limit(1);
      if (existing) throw new MealCopyError(`${toDate} already has meals logged — nothing was copied`);
    }
    const source = await tx
      .select()
      .from(mealLogs)
      .where(ofDay(fromDate))
      .orderBy(...eatenOrder());
    if (source.length === 0) return [];

    // One timestamp per row, a millisecond apart: `loggedAt` is what orders a day's meals.
    const base = Date.now();
    return tx
      .insert(mealLogs)
      .values(
        source.map((meal, i) => ({
          mealId: crypto.randomUUID(),
          userId,
          date: toDate,
          loggedAt: new Date(base + i),
          mealType: meal.mealType,
          description: meal.description,
          kcal: meal.kcal,
          protein: meal.protein,
          carbs: meal.carbs,
          fat: meal.fat,
          notes: meal.notes,
          source: MealSources.hub,
        })),
      )
      .returning();
  });
}
