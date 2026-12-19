import { roundTo } from '@my-hub/shared/utils';
import { loadDay } from './daily';

/** Goal minus intake, or null without a goal. Macros are floats, so the result is rounded to 0.1 g. */
function left(goal: number | null, consumed: number): number | null {
  return goal === null ? null : roundTo(goal - consumed);
}

/**
 * What is left of one date's budget after its meals: calories against that date's own range (gym-day
 * bonus included, frozen for a finished day) and macros against the profile goals. Returned by the
 * tools that write a meal, so one call both logs and reports.
 */
export async function buildDayRemaining(userId: string, date: string) {
  const { profileRow, targets, day, totals, remainingCalories, remainingToMin, overBudget } = await loadDay(
    userId,
    date,
  );
  const goalProtein = profileRow?.goalProtein ?? null;
  const goalCarbs = profileRow?.goalCarbs ?? null;
  const goalFat = profileRow?.goalFat ?? null;

  return {
    caloriesConsumed: totals.calories,
    goalCalories: targets.goalCalories,
    minCalories: targets.minCalories,
    maxCalories: targets.maxCalories,
    ...day,
    remainingCalories,
    remainingToMin,
    overBudget,
    macros: {
      proteinG: totals.proteinG,
      carbsG: totals.carbsG,
      fatG: totals.fatG,
      goalProteinG: goalProtein,
      goalCarbsG: goalCarbs,
      goalFatG: goalFat,
      remainingProteinG: left(goalProtein, totals.proteinG),
      remainingCarbsG: left(goalCarbs, totals.carbsG),
      remainingFatG: left(goalFat, totals.fatG),
      overProtein: goalProtein !== null ? totals.proteinG > goalProtein : null,
      overCarbs: goalCarbs !== null ? totals.carbsG > goalCarbs : null,
      overFat: goalFat !== null ? totals.fatG > goalFat : null,
    },
  };
}
