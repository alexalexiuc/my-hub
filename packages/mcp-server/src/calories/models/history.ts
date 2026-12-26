import {
  getCalorieProfile,
  getLatestMeasurementsPerType,
  getMealsForDateRange,
  getMeasurements,
  getDayTargetsForRange,
} from '@my-hub/shared/services';
import { dayTargetStatus, isLoggedDay, latestWeightKg } from '@my-hub/shared/utils';
import type { DayCalorieTargets } from '@my-hub/shared/utils';
import type { MealEntry } from '../types';
import { rowToProfile, profileToTargets } from './profile';
import { rowToMealEntry } from './meals';
import { sumMeals } from './summary';
import { toDayTargetFields } from './targets';
import { MeasurementTypes } from '@my-hub/shared/constants';

/**
 * Per-day totals for a date range, each judged against that day's own range (gym-day bonus
 * included), plus the period's totals. The pure half of `buildHistoryPeriod`.
 *
 * - `status` is `dayTargetStatus` for finished days only: today is still in progress, and judging
 *   it would call a day "under" at breakfast — the rule the Hub's adherence summary applies too.
 * - `periodTarget` is the sum of each day's own **ceiling** (max calories, or goal calories when no
 *   max is set, plus the gym-day bonus) — the same number every Hub screen holds a day against —
 *   leaving out **finished** days with nothing logged (`isLoggedDay`): forgotten, not fasted. Today and
 *   later dates always count, or the room left would go up with the day's first meal. Null when no
 *   day counts, since a 0 would read as "no calories left", and when the profile can't produce a
 *   target for a day that does.
 * - `averageDailyCalories` is over the logged days only, today included once it has a meal.
 *
 * @param meals      - Every meal in the range, any order.
 * @param dayTargets - Every date's range, from `getDayTargetsForRange` (finished days frozen).
 * @param today      - YYYY-MM-DD in the user's timezone.
 */
export function summariseHistoryDays(
  meals: MealEntry[],
  dayTargets: Map<string, DayCalorieTargets>,
  startDate: string,
  endDate: string,
  today: string,
) {
  const mealsByDate = new Map<string, MealEntry[]>();
  for (const meal of meals) mealsByDate.set(meal.date, [...(mealsByDate.get(meal.date) ?? []), meal]);

  const days = [];
  const cur = new Date(startDate + 'T00:00:00Z');
  const end = new Date(endDate + 'T00:00:00Z');
  while (cur <= end) {
    const dateStr = cur.toISOString().split('T')[0]!;
    const dayMeals = mealsByDate.get(dateStr) ?? [];
    const totals = sumMeals(dayMeals);
    const range = toDayTargetFields(dayTargets.get(dateStr)!);
    const status =
      dateStr < today
        ? dayTargetStatus({
            kcal: totals.calories,
            mealCount: dayMeals.length,
            target: range.dayTarget,
            min: range.dayMin,
          })
        : null;
    days.push({ date: dateStr, ...totals, mealCount: dayMeals.length, ...range, status });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  const totalCalories = days.reduce((s, d) => s + d.calories, 0);
  const loggedDays = days.filter(d => isLoggedDay({ kcal: d.calories, mealCount: d.mealCount }));
  const targetDays = days.filter(d => d.date >= today || isLoggedDay({ kcal: d.calories, mealCount: d.mealCount }));
  const hasPeriodTarget = targetDays.length > 0 && targetDays.every(d => d.dayTarget !== null);
  const periodTarget = hasPeriodTarget ? targetDays.reduce((s, d) => s + (d.dayTarget ?? 0), 0) : null;

  return {
    days,
    totalDays: days.length,
    loggedDays: loggedDays.length,
    totalCalories,
    averageDailyCalories: loggedDays.length > 0 ? Math.round(totalCalories / loggedDays.length) : null,
    periodTarget,
    periodRemaining: periodTarget !== null ? periodTarget - totalCalories : null,
  };
}

/**
 * Per-day totals for a date range, each judged against that day's own range (gym-day bonus
 * included), plus weight logs and period totals. Backs `calories_get_history` and the
 * `calories://history-*` resources.
 *
 * @param today - YYYY-MM-DD in the user's timezone; days from it onwards get `status: null`.
 */
export async function buildHistoryPeriod(userId: string, startDate: string, endDate: string, today: string) {
  const [mealRows, allMeasurements, profileRow, latestMeasurements] = await Promise.all([
    getMealsForDateRange(userId, startDate, endDate),
    getMeasurements(userId, { dateFrom: startDate, dateTo: endDate, limit: 500 }),
    getCalorieProfile(userId),
    getLatestMeasurementsPerType(userId),
  ]);
  const weightKg = latestWeightKg(latestMeasurements);
  const dayTargets = await getDayTargetsForRange(userId, startDate, endDate, { profile: profileRow, weightKg });

  const weightLogs = allMeasurements.filter(m => m.typeKey === MeasurementTypes.Weight);
  const profile = profileRow ? rowToProfile(profileRow) : {};
  const targets = profileToTargets(profile, weightKg ?? undefined);
  const { days, ...periodTotals } = summariseHistoryDays(
    mealRows.map(rowToMealEntry),
    dayTargets,
    startDate,
    endDate,
    today,
  );

  return {
    period: { start: startDate, end: endDate },
    days,
    weightLogs: weightLogs.map(m => ({ date: m.date, value: m.value, unit: m.typeUnit })),
    goalCalories: targets.goalCalories,
    minCalories: targets.minCalories,
    maxCalories: targets.maxCalories,
    ...periodTotals,
  };
}
