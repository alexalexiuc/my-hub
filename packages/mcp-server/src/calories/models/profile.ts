import {
  currentDateString,
  latestWeightKg,
  omitNullish,
  profileToTargets,
  type AdaptiveTdee,
} from '@my-hub/shared/utils';
import { getAdaptiveTdee, getCalorieProfile, getLatestMeasurementsPerType } from '@my-hub/shared/services';
import { DEFAULT_GYM_DAY_CALORIE_BONUS } from '@my-hub/shared/constants';
import type { BodyProfile } from '../types';
import type { CalorieProfile } from '@my-hub/shared/types';

export { profileToTargets } from '@my-hub/shared/utils';

export interface ProfileSnapshot {
  profile: BodyProfile;
  calculated: {
    tdee: number | null;
    goalCalories: number | null;
    minCalories: number | null;
    maxCalories: number | null;
  };
  /** TDEE measured from intake and weight, and the target it suggests — never applied on its own. */
  adaptive: AdaptiveTdee;
  latestMeasurements: {
    type: string;
    label: string;
    value: number;
    unit: string;
    date: string;
  }[];
}

/** The profile as Claude reads it. Only the age goes out, not the birth date it may come from. */
export function rowToProfile(row: CalorieProfile): BodyProfile {
  return {
    updatedAt: row.updatedAt.toISOString(),
    // Resolved against the default rather than passed through: this is what the assistant reads
    // to answer "how much should I eat on a gym day", and a null here would read as "no bonus"
    // when the planner in fact applies 300. Same fallback `calories_plan_week` uses.
    gymDayCalorieBonus: row.gymDayCalorieBonus ?? DEFAULT_GYM_DAY_CALORIE_BONUS,
    ...omitNullish({
      age: row.age,
      sex: row.sex,
      heightCm: row.heightCm,
      activityLevel: row.activityLevel,
      goalType: row.goalType,
      goalWeeklyRateKg: row.goalWeeklyRateKg,
      goalStartDate: row.goalStartDate,
      goalStartWeightKg: row.goalStartWeightKg,
      goalTargetWeightKg: row.goalTargetWeightKg,
      goalMinCalories: row.goalMinCalories,
      goalMaxCalories: row.goalMaxCalories,
      goalProteinG: row.goalProtein,
      goalCarbsG: row.goalCarbs,
      goalFatG: row.goalFat,
      gymDays: row.gymDays ?? undefined,
      gymTime: row.gymTime,
      notes: row.notes,
    }),
  };
}

/**
 * Reads the stored profile together with the latest body measurements and derives the
 * calorie targets from both. Used by the `calories://profile` resource and the
 * `calories_get_profile` tool so the two can never drift apart.
 *
 * @param userId   - Owner of the profile to read.
 * @param timezone - The user's timezone, which decides the finished days `adaptive` is measured on.
 * @returns The profile (an empty object when none has been saved yet), the calculated
 *   TDEE and calorie bounds, the measured (adaptive) TDEE, and the latest reading of every measurement type.
 */
export async function buildProfileSnapshot(
  userId: string,
  timezone: string | null | undefined,
): Promise<ProfileSnapshot> {
  const [profileRow, latestMeasurements] = await Promise.all([
    getCalorieProfile(userId),
    getLatestMeasurementsPerType(userId),
  ]);

  const profile = profileRow ? rowToProfile(profileRow) : {};
  const weightKg = latestWeightKg(latestMeasurements);
  const targets = profileToTargets(profile, weightKg);
  const adaptive = await getAdaptiveTdee(userId, currentDateString(timezone), {
    profile: profileRow,
    weightKg,
  });

  return {
    profile,
    calculated: {
      tdee: targets.tdee,
      goalCalories: targets.goalCalories,
      minCalories: targets.minCalories,
      maxCalories: targets.maxCalories,
    },
    adaptive,
    latestMeasurements: latestMeasurements.map(m => ({
      type: m.typeKey,
      label: m.typeLabel,
      value: m.value,
      unit: m.typeUnit,
      date: m.date,
    })),
  };
}
