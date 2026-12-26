/**
 * Adaptive TDEE: what the user really burns, measured from what they ate and what the scale did.
 *
 * Exports:
 *   estimateAdaptiveTdee — the measured TDEE and the target it suggests, or why there isn't one yet
 *
 * Pure: no DB, no clock. `getAdaptiveTdee` (services) loads the window and calls it.
 */
import { AdaptiveTdeeRules, AdaptiveTdeeStatuses, type AdaptiveTdeeStatus, type GoalType } from '../constants/calories';
import { goalCaloriesFromTdee, isLoggedDay, KCAL_PER_KG, MIN_SAFE_CALORIES } from './calories';
import { dailyMeanWeights, daysBetweenDateStr, rateKgPerWeek, type WeightSample } from './weight-goal';

export interface AdaptiveTdeeInput {
  /** Every day of the window, logged or not (`isLoggedDay`); `isGymDay` with the user's per-date changes applied. */
  days: { date: string; kcal: number; mealCount: number; isGymDay: boolean }[];
  /** Weigh-ins inside the window, any order. */
  weighIns: WeightSample[];
  goalType: GoalType | null;
  goalWeeklyRateKg: number | null;
  gymDayBonus: number;
  /** The rest-day ceiling in force now; null when the profile sets none. */
  currentTarget: number | null;
  /** The rest-day ceiling a week ago, so several changes in one week share one allowance. */
  targetWeekAgo: number | null;
}

export interface AdaptiveTdee {
  status: AdaptiveTdeeStatus;
  /** Measured TDEE in kcal, training included; null until `ready`. */
  tdee: number | null;
  /** Suggested rest-day ceiling, at most a week's allowance away from the current one; null until `ready`. */
  suggestedGoalCalories: number | null;
  /** Days with a weigh-in (several on one day count once). */
  weighIns: number;
  weighInsRequired: number;
  /** Days between the first and the last of them. */
  weighInSpanDays: number;
  weighInSpanDaysRequired: number;
  /** Of the days the intake is averaged over: first to last weigh-in, or the window while that is too short. */
  loggedDaysPct: number;
  loggedDaysPctRequired: number;
}

/**
 * Limits a suggested target to `maxWeeklyChangeKcal` a week. What the target already moved since a
 * week ago uses up that allowance; the target in force is never itself out of bounds.
 */
function limitWeeklyChange(ideal: number, current: number | null, weekAgo: number | null): number {
  if (current === null) return ideal;
  const max = AdaptiveTdeeRules.maxWeeklyChangeKcal;
  const from = weekAgo ?? current;
  const highest = Math.min(current + max, Math.max(current, from + max));
  const lowest = Math.max(current - max, Math.min(current, from - max));
  return Math.min(highest, Math.max(lowest, ideal));
}

/**
 * Measures TDEE as average logged calories minus the energy the weight change stored (7,700 kcal a
 * kg), the change being the least-squares slope of the raw daily weights (a smoothed trend lags, and
 * would understate it). Both cover the same days, first weigh-in to last: 3,500 kcal eaten before
 * the scale came out says nothing about the weight lost after. Below any of the `AdaptiveTdeeRules` thresholds it is `insufficient_data`,
 * with no number to be tempted by.
 *
 * The measured TDEE already contains the training, so the goal's calories are the week's average:
 * the suggestion is the rest-day ceiling that reaches it once the gym days' bonus is added. Those are
 * the gym days of the measured days, not the schedule's: the TDEE holds the training that was done,
 * and a skipped session adds no bonus back. It only suggests; nothing here changes the profile.
 */
export function estimateAdaptiveTdee(input: AdaptiveTdeeInput): AdaptiveTdee {
  const { minWeighIns, minWeighInSpanDays, minLoggedDaysPct } = AdaptiveTdeeRules;
  // One averaged reading per day, so a day weighed three times doesn't pull the slope three times.
  const weights = dailyMeanWeights(input.weighIns);
  const first = weights[0]?.date ?? '';
  const last = weights.at(-1)?.date ?? '';
  const spanDays = weights.length > 0 ? daysBetweenDateStr(first, last) : 0;

  // While the weigh-ins span too little to measure, the logged share is still reported, over the whole window.
  const days =
    spanDays < minWeighInSpanDays ? input.days : input.days.filter(({ date }) => date >= first && date <= last);
  const logged = days.filter(isLoggedDay);
  const loggedPct = days.length > 0 ? (logged.length / days.length) * 100 : 0;

  const base = {
    weighIns: weights.length,
    weighInsRequired: minWeighIns,
    weighInSpanDays: spanDays,
    weighInSpanDaysRequired: minWeighInSpanDays,
    // Rounded down, so 79.6% never reads as having met 80%.
    loggedDaysPct: Math.floor(loggedPct),
    loggedDaysPctRequired: minLoggedDaysPct,
  };

  const weeklyRateKg = rateKgPerWeek(weights);
  if (
    weeklyRateKg === null ||
    weights.length < minWeighIns ||
    spanDays < minWeighInSpanDays ||
    loggedPct < minLoggedDaysPct
  ) {
    return { status: AdaptiveTdeeStatuses.InsufficientData, tdee: null, suggestedGoalCalories: null, ...base };
  }

  const averageKcal = logged.reduce((s, day) => s + day.kcal, 0) / logged.length;
  const tdee = Math.round(averageKcal - (weeklyRateKg / 7) * KCAL_PER_KG);
  const weeklyAverageGoal = goalCaloriesFromTdee(tdee, input.goalType, input.goalWeeklyRateKg);
  const gymDayShare = days.filter(day => day.isGymDay).length / days.length;
  const restDayGoal = weeklyAverageGoal - input.gymDayBonus * gymDayShare;
  return {
    status: AdaptiveTdeeStatuses.Ready,
    tdee,
    suggestedGoalCalories: Math.round(
      limitWeeklyChange(Math.max(restDayGoal, MIN_SAFE_CALORIES), input.currentTarget, input.targetWeekAgo),
    ),
    ...base,
  };
}
