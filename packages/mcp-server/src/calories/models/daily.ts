import {
  getCalorieProfile,
  getMealsForDate,
  getLatestMeasurementsPerType,
  getDayTargets,
} from '@my-hub/shared/services';
import type { MealEntry } from '../types';
import { rowToProfile, profileToTargets } from './profile';
import { rowToMealEntry } from './meals';
import { sumMeals } from './summary';
import { toDayTargetFields, type DayTargetFields } from './targets';
import { GoalTypes } from '@my-hub/shared/constants';
import { dayMacroTargets, isLoggedDay, latestWeightKg, type DayMacroTargets } from '@my-hub/shared/utils';
import type { GoalType } from '@my-hub/shared/constants';

export interface DailySummary extends DayTargetFields {
  date: string;
  meals: MealEntry[];
  totals: {
    calories: number;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
    mealCount: number;
  };
  /** Profile-level targets, before the gym-day bonus — `dayTarget` / `dayMin` are this date's. */
  goalCalories: number | null;
  minCalories: number | null;
  maxCalories: number | null;
  /** `dayTarget` minus what was eaten. */
  remainingCalories: number | null;
  /** `dayMin` minus what was eaten; zero or below once the floor is reached. */
  remainingToMin: number | null;
  overBudget: boolean | null;
  goalMet: boolean | null;
  /** This date's macro goals in grams: the profile's, a gym day's bonus added to carbs. */
  macroTargets: DayMacroTargets;
}

/**
 * Whether a day's intake met the goal. Gaining: reached the day's floor — or, without one, the
 * goal calories plus the gym-day bonus, capped at the day's ceiling — and going over is fine.
 * Losing or maintaining: within the day's ceiling and, once the day is over, at or above its floor.
 *
 * Null when there is nothing to judge: no target, or nothing logged (history calls that day
 * `not_logged`). A day still in progress is never failed for being short — a 400 kcal breakfast
 * hasn't missed a 1,600 floor yet — so it is judged only on what can no longer change: a loss day
 * already over its ceiling is `false`, a gain day that reached its floor is `true`, and a gain day
 * short of it is `null` until the day ends.
 *
 * @param isFinished - The day is before today in the user's timezone.
 */
export function isDayGoalMet(
  goalType: GoalType | null | undefined,
  intake: { calories: number; mealCount: number },
  day: Pick<DayTargetFields, 'dayTarget' | 'dayMin' | 'gymDayBonusApplied'>,
  goalCalories: number | null,
  isFinished: boolean,
): boolean | null {
  if (day.dayTarget === null || !isLoggedDay({ kcal: intake.calories, mealCount: intake.mealCount })) return null;
  const { calories } = intake;
  if (goalType === GoalTypes.WeightGain) {
    // A maximum set below the formula's goal (an accepted measured TDEE) wins, or no intake could both
    // meet the goal and stay in budget.
    const goal = goalCalories === null ? day.dayTarget : goalCalories + day.gymDayBonusApplied;
    const gainFloor = day.dayMin ?? Math.min(goal, day.dayTarget);
    if (calories >= gainFloor) return true;
    return isFinished ? false : null;
  }
  if (calories > day.dayTarget) return false;
  return !isFinished || day.dayMin === null || calories >= day.dayMin;
}

/** What is left of a date's calorie range after `consumed` kcal; null without a ceiling / floor. */
export function calorieRemaining(day: Pick<DayTargetFields, 'dayTarget' | 'dayMin'>, consumed: number) {
  const remainingCalories = day.dayTarget !== null ? day.dayTarget - consumed : null;
  return {
    /** Counts down from the ceiling (`dayTarget`). */
    remainingCalories,
    /** Counts down from the floor (`dayMin`); zero or below once it is reached. */
    remainingToMin: day.dayMin !== null ? day.dayMin - consumed : null,
    overBudget: remainingCalories !== null ? remainingCalories < 0 : null,
  };
}

/**
 * Reads one date's meals and the targets to judge them by: the profile's, and the date's own range
 * (gym-day bonus included, frozen for a finished day). Shared by the daily summary and the
 * `remaining` block the meal-writing tools return.
 */
export async function loadDay(userId: string, date: string) {
  const [profileRow, dayRows, latestMeasurements] = await Promise.all([
    getCalorieProfile(userId),
    getMealsForDate(userId, date),
    getLatestMeasurementsPerType(userId),
  ]);
  const weightKg = latestWeightKg(latestMeasurements);
  // A finished day is read against the range it had, not today's profile.
  const dayRange = await getDayTargets(userId, date, { profile: profileRow, weightKg });

  const profile = profileRow ? rowToProfile(profileRow) : {};
  const day = toDayTargetFields(dayRange);
  const meals = dayRows.map(rowToMealEntry);
  const totals = sumMeals(meals);
  return {
    profile,
    targets: profileToTargets(profile, weightKg ?? undefined),
    day,
    meals,
    totals,
    ...calorieRemaining(day, totals.calories),
    /** The date's macro goals, a gym day's bonus added to carbs. */
    macroTargets: dayMacroTargets(profileRow, dayRange),
  };
}

/**
 * Fetches all data needed for a daily summary and computes totals, this date's targets (gym-day
 * bonus included), remaining calories, and goal status. Used by both the calories://today
 * resource and the calories_get_daily_summary tool to avoid duplication.
 *
 * @param today - YYYY-MM-DD in the user's timezone; `date` from it onwards is still in progress.
 */
export async function buildDailySummary(userId: string, date: string, today: string): Promise<DailySummary> {
  const { profile, targets, day, meals, totals, remainingCalories, remainingToMin, overBudget, macroTargets } =
    await loadDay(userId, date);
  const goalType = 'goalType' in profile ? profile.goalType : null;
  const goalMet = isDayGoalMet(
    goalType,
    { calories: totals.calories, mealCount: meals.length },
    day,
    targets.goalCalories,
    date < today,
  );

  return {
    date,
    meals,
    totals: {
      calories: totals.calories,
      proteinG: totals.proteinG || null,
      carbsG: totals.carbsG || null,
      fatG: totals.fatG || null,
      mealCount: meals.length,
    },
    goalCalories: targets.goalCalories,
    minCalories: targets.minCalories,
    maxCalories: targets.maxCalories,
    ...day,
    remainingCalories,
    remainingToMin,
    overBudget,
    goalMet,
    macroTargets,
  };
}
