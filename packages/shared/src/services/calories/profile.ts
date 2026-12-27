/**
 * Calorie profile service.
 *
 * Exports:
 *   getCalorieProfile              — fetch a user's calorie profile, its age as of today
 *   upsertCalorieProfile           — create or update a calorie profile
 *   deleteCalorieProfile           — delete a calorie profile
 *   deleteAllUserCalorieProfiles   — bulk delete all profiles for a user
 */
import { eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { calorieProfiles } from '../../db/schema/calories';
import type { CalorieProfile } from '../../types';
import { GoalTypes } from '../../constants/calories';
import { ageOn, birthDateError, profileAge } from '../../utils/calories';
import { currentDateString, latestPossibleTodayStr } from '../../utils/dates';
import { UserInputError } from '../../utils/errors';
import { omitUndefined } from '../../utils/objects';
import { findUserById } from '../users/users';
import { freezeDayTargets, queryLatestWeightKg } from './day-targets';

/** Thrown for a profile update that contradicts itself, such as a minimum above the maximum. */
export class CalorieProfileError extends UserInputError {}

// Excludes body measurement fields — those live in body_measurements table
export type ProfileUpdates = Partial<Omit<typeof calorieProfiles.$inferInsert, 'id' | 'userId' | 'createdAt'>>;

/** The user's own today: the server's date is a day off around midnight for anyone not on its timezone. */
async function userToday(userId: string): Promise<string> {
  return currentDateString((await findUserById(userId))?.timezone);
}

/**
 * The row with `age` as it is on the user's own today, the day its range is worked out for: by any other
 * date the profile and that range disagree around a birthday. A fixed age needs no timezone lookup.
 */
async function withCurrentAge(row: CalorieProfile): Promise<CalorieProfile> {
  if (!row.birthDate) return row;
  return { ...row, age: profileAge(row, await userToday(row.userId)) };
}

/** The user's calorie profile. `age` is worked out from the birth date when there is one. */
export async function getCalorieProfile(userId: string): Promise<CalorieProfile | undefined> {
  const row = await db.query.calorieProfiles.findFirst({
    where: eq(calorieProfiles.userId, userId),
  });
  return row && withCurrentAge(row);
}

export async function deleteCalorieProfile(userId: string): Promise<boolean> {
  const rows = await db
    .delete(calorieProfiles)
    .where(eq(calorieProfiles.userId, userId))
    .returning({ id: calorieProfiles.id });
  return rows.length > 0;
}

export async function deleteAllUserCalorieProfiles(userId: string): Promise<number> {
  const rows = await db
    .delete(calorieProfiles)
    .where(eq(calorieProfiles.userId, userId))
    .returning({ id: calorieProfiles.id });
  return rows.length;
}

/**
 * Decides whether this update should stamp a new goal baseline, and what it should be.
 *
 * The baseline is what makes a goal cumulative: the projection runs from it rather than from each
 * week's first weigh-in, so a week that ends over target stays over target instead of becoming the
 * next week's forgiving new start. It therefore moves only on purpose — when the goal itself
 * changes, or when a goal exists without one — never on its own.
 *
 * An explicit baseline in `updates` always wins: that is the user resetting it deliberately.
 */
async function goalBaselinePatch(
  userId: string,
  updates: ProfileUpdates,
  existing: CalorieProfile | undefined,
): Promise<ProfileUpdates> {
  const setsBaselineExplicitly = 'goalStartDate' in updates || 'goalStartWeightKg' in updates;
  if (setsBaselineExplicitly) return {};

  const goalType = updates.goalType ?? existing?.goalType ?? null;
  if (!goalType) return {};

  const goalRate = updates.goalWeeklyRateKg ?? existing?.goalWeeklyRateKg ?? null;
  const goalChanged =
    (updates.goalType !== undefined && updates.goalType !== existing?.goalType) ||
    (updates.goalWeeklyRateKg !== undefined && updates.goalWeeklyRateKg !== existing?.goalWeeklyRateKg);
  const baselineMissing = !existing?.goalStartDate || existing?.goalStartWeightKg == null;

  if (!goalChanged && !baselineMissing) return {};

  // A maintain goal needs no rate; loss and gain do, and a baseline stamped before the rate is
  // known would anchor a line that cannot yet be drawn.
  if (goalType !== GoalTypes.Maintain && !goalRate) return {};

  const weightKg = await queryLatestWeightKg(userId);
  if (weightKg === null) return {};

  // The user's own today, like every reader of the baseline.
  return { goalStartDate: await userToday(userId), goalStartWeightKg: weightKg };
}

/**
 * A profile has a birth date or a fixed age, never both: saving a birth date drops the age, and a different
 * age is refused while there is a birth date, since it would be ignored without a word. The age the birth
 * date gives is let through and dropped: Claude reads it and sends it back along with other changes.
 */
async function birthDatePatch(
  userId: string,
  updates: ProfileUpdates,
  existing: CalorieProfile | undefined,
): Promise<ProfileUpdates> {
  const birthDate = updates.birthDate !== undefined ? updates.birthDate : existing?.birthDate;
  if (!birthDate) return {};
  const error = updates.birthDate && birthDateError(updates.birthDate, latestPossibleTodayStr());
  if (error) throw new CalorieProfileError(error);
  if (updates.age != null && updates.age !== ageOn(birthDate, await userToday(userId))) {
    throw new CalorieProfileError('The age is worked out from the birth date, so change the birth date instead');
  }
  return { age: null };
}

/** Creates or updates the profile; returns it with `age` as `getCalorieProfile` does. */
export async function upsertCalorieProfile(userId: string, updates: ProfileUpdates): Promise<CalorieProfile> {
  const existing = await db.query.calorieProfiles.findFirst({
    where: eq(calorieProfiles.userId, userId),
  });

  // Checked against the merged result (an update may send only one of the two), but only when the
  // update touches them: a profile saved before this rule must still accept unrelated edits.
  if (updates.goalMinCalories !== undefined || updates.goalMaxCalories !== undefined) {
    const min = updates.goalMinCalories !== undefined ? updates.goalMinCalories : (existing?.goalMinCalories ?? null);
    const max = updates.goalMaxCalories !== undefined ? updates.goalMaxCalories : (existing?.goalMaxCalories ?? null);
    if (min != null && max != null && min > max) {
      throw new CalorieProfileError(`Minimum calories (${min}) can't be above the maximum (${max})`);
    }
  }

  const agePatch = await birthDatePatch(userId, updates, existing);

  // Past days keep the range they had before this change.
  await freezeDayTargets(userId);

  // Each day once, in week order: [0, 0, 0] used to be stored as three Mondays.
  const gymDays = updates.gymDays ? [...new Set(updates.gymDays)].sort((a, b) => a - b) : updates.gymDays;
  const patch = omitUndefined({
    ...updates,
    ...agePatch,
    gymDays,
    ...(await goalBaselinePatch(userId, updates, existing)),
    updatedAt: new Date(),
  });

  if (existing) {
    const [row] = await db.update(calorieProfiles).set(patch).where(eq(calorieProfiles.userId, userId)).returning();
    if (!row) throw new Error('Update did not return a row');
    return withCurrentAge(row);
  }

  const [row] = await db
    .insert(calorieProfiles)
    .values({ userId, ...patch })
    .returning();
  if (!row) throw new Error('Insert did not return a row');
  return withCurrentAge(row);
}
