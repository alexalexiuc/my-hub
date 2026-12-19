import { roundTo } from '@my-hub/shared/utils';
import { loadDay } from './daily';

/** Goal minus intake, or null without a goal. Macros are floats, so the result is rounded to 0.1 g. */
function left(goal: number | null, consumed: number): number | null {
  return goal === null ? null : roundTo(goal - consumed);
}

/**
 * What is left of one date's budget after its meals: calories against that date's own range (gym-day
 * bonus included, frozen for a finished day) and macros against the profile goals, a gym day's bonus
 * added to carbs (`dayMacroTargets`). Returned by the tools that write a meal, so one call both logs
 * and reports.
 */
export async function buildDayRemaining(userId: string, date: string) {
  const {
    targets,
    day,
    totals,
    remainingCalories,
    remainingToMin,
    overBudget,
    macroTargets: goals,
  } = await loadDay(userId, date);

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
      goalProteinG: goals.protein,
      goalCarbsG: goals.carbs,
      goalFatG: goals.fat,
      remainingProteinG: left(goals.protein, totals.proteinG),
      remainingCarbsG: left(goals.carbs, totals.carbsG),
      remainingFatG: left(goals.fat, totals.fatG),
      overProtein: goals.protein !== null ? totals.proteinG > goals.protein : null,
      overCarbs: goals.carbs !== null ? totals.carbsG > goals.carbs : null,
      overFat: goals.fat !== null ? totals.fatG > goals.fat : null,
    },
  };
}
