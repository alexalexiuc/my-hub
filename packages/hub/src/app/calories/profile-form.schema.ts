import { z } from 'zod';
import { MacroGoalsSchema } from '@/app/api/calories/profile/profile.schemas';
import type { CalorieProfile } from '@my-hub/shared/types';
import {
  ActivityLevel,
  ActivityLevels,
  CalorieInputLimits,
  DaysOfWeek,
  GoalType,
  GoalTypes,
  GymTimesValues,
  GYM_TIME_LABELS,
} from '@my-hub/shared/constants';
import { ageOn, birthDateError, goalDirection } from '@my-hub/shared/utils';
import { pctToGrams } from './calories.utils';
import { caloriesToday } from './caloriesToday';

export type MacroMode = 'g' | '%';

export const ACTIVITY_OPTIONS: { value: ActivityLevel; label: string; description: string }[] = [
  { value: ActivityLevels.Sedentary, label: 'Sedentary', description: 'Little or no exercise, desk job' },
  { value: ActivityLevels.LightlyActive, label: 'Lightly active', description: 'Light exercise 1-3 days/week' },
  {
    value: ActivityLevels.ModeratelyActive,
    label: 'Moderately active',
    description: 'Moderate exercise 3-5 days/week',
  },
  { value: ActivityLevels.VeryActive, label: 'Very active', description: 'Hard exercise 6-7 days/week' },
  { value: ActivityLevels.ExtraActive, label: 'Extra active', description: 'Very hard exercise, physical job' },
];

export const ACTIVITY_LABELS: Record<string, string> = Object.fromEntries(
  ACTIVITY_OPTIONS.map(o => [o.value, o.label]),
);
export const ACTIVITY_DESCRIPTIONS: Record<string, string> = Object.fromEntries(
  ACTIVITY_OPTIONS.map(o => [o.value, o.description]),
);

export const GYM_TIME_OPTIONS = GymTimesValues.map(value => ({ value, label: GYM_TIME_LABELS[value] }));

export const GOAL_LABELS: Record<GoalType, string> = {
  [GoalTypes.WeightLoss]: 'Lose weight',
  [GoalTypes.Maintain]: 'Maintain',
  [GoalTypes.WeightGain]: 'Gain weight',
};

/** The goal-type select's choices, in the order the form lists them. */
export const GOAL_OPTIONS = [GoalTypes.WeightLoss, GoalTypes.Maintain, GoalTypes.WeightGain].map(value => ({
  value,
  label: GOAL_LABELS[value],
}));

/**
 * Field explanations shown behind the info icon on each `Field`.
 *
 * These used to be placeholders, which does not work: a placeholder disappears the moment the user
 * types, is clipped by the width of the input, and reads like a value rather than guidance. Goal
 * weight was the clearest case — its explanation was far wider than the field could ever show.
 */
export const FIELD_INFO = {
  birthDate:
    'Your age is worked out from it, so the calorie targets follow each birthday on their own. Claude sees only the age, not the date.',
  weight:
    "Saved as today's weigh-in rather than a profile field, so it feeds the weight history and trend. Every calorie target needs it — without a weigh-in the feature reports no goal set. Re-saving the form only writes a new entry when the number actually changed.",
  gymDayCalorieBonus: 'Extra calories allowed on the days marked above, on top of your normal target.',
  gymTime:
    'A rough band, not a clock time. It only decides which meals count as before or after the session when planning a day.',
  goalWeeklyRate:
    'How fast you intend to move, in kg per week. This is what sets the size of the daily deficit or surplus.',
  goalTargetWeight:
    'Optional finish line. With one, the Progress card shows how far through the run you are and estimates a finish date from the rate you are actually achieving. Leave it blank to track the rate alone, with no progress bar or estimate.',
  goalMinCalories:
    'A floor the calculated target will not drop below, however aggressive the goal rate is. Leave blank for no floor.',
  goalMaxCalories:
    'A ceiling for the daily target. It is also the total that macro percentages are worked out against, so % mode needs it.',
} as const;

const RANGED_FIELDS = [
  ['heightCm', CalorieInputLimits.heightCmMin, CalorieInputLimits.heightCmMax, 'Height'],
  ['weightKg', CalorieInputLimits.weightKgMin, CalorieInputLimits.weightKgMax, 'Weight'],
  ['goalWeeklyRateKg', CalorieInputLimits.weeklyRateKgMin, CalorieInputLimits.weeklyRateKgMax, 'Rate'],
  ['goalTargetWeightKg', CalorieInputLimits.weightKgMin, CalorieInputLimits.weightKgMax, 'Goal weight'],
  ['goalMinCalories', 0, CalorieInputLimits.dailyKcalMax, 'Min calories'],
  ['goalMaxCalories', 0, CalorieInputLimits.dailyKcalMax, 'Max calories'],
  ['gymDayCalorieBonus', 0, CalorieInputLimits.dailyKcalMax, 'Gym-day bonus'],
] as const;

/** Whether a goal type has a weekly rate and a goal weight (a loss or gain goal), as typed in the form. */
export function goalTypeHasRate(goalType: string): boolean {
  return goalDirection(goalType as GoalType) !== 0;
}

/**
 * The values as the form shows them: a goal without a rate hides the rate and goal-weight fields,
 * but react-hook-form keeps what they held. Blanked here, they are neither range-checked (an error
 * under a hidden field made Save silently do nothing) nor saved.
 */
function visibleValues<T extends { goalType: string; goalWeeklyRateKg: string; goalTargetWeightKg: string }>(
  values: T,
): T {
  return goalTypeHasRate(values.goalType) ? values : { ...values, goalWeeklyRateKg: '', goalTargetWeightKg: '' };
}

export const ProfileFormSchema = z
  .object({
    birthDate: z.string(),
    sex: z.string(),
    heightCm: z.string(),
    /**
     * Weight is not a profile column — it is the latest `weight` measurement, and saving the form
     * writes a new one. It lives here anyway because every calorie target depends on it: without a
     * weight the whole feature reports "no goal set", and the only place to enter one used to be a
     * modal on another tab, which this card's own "Set up profile" link did not lead to.
     */
    weightKg: z.string(),
    activityLevel: z.string(),
    goalType: z.string(),
    goalWeeklyRateKg: z.string(),
    /** Optional finish line. Blank leaves the goal an open-ended rate with no progress bar or ETA. */
    goalTargetWeightKg: z.string(),
    goalMinCalories: z.string(),
    goalMaxCalories: z.string(),
    goalProtein: z.string(),
    goalCarbs: z.string(),
    goalFat: z.string(),
    gymDays: z.nativeEnum(DaysOfWeek).array(), // Using deprecated `nativeEnum` because `enum` does not support number values
    gymDayCalorieBonus: z.string(),
    gymTime: z.string(), // '' = not set; the Select's blank option
    notes: z.string(),
  })
  // A floor above the ceiling leaves no day on target; the server refuses it too.
  .refine(v => !v.goalMinCalories || !v.goalMaxCalories || Number(v.goalMinCalories) <= Number(v.goalMaxCalories), {
    path: ['goalMinCalories'],
    message: "Min can't be above max",
  })
  /*
   * Ranges are checked here, with a message under the field, and never with native `min`/`max`
   * attributes. A native constraint blocks submit before React sees it: a stored rate of 2.5 made
   * Save do nothing at all, with no error and no request.
   */
  .superRefine((values, ctx) => {
    const v = visibleValues(values);
    for (const [field, min, max, label] of RANGED_FIELDS) {
      const raw = v[field].trim();
      if (raw === '') continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', path: [field], message: `${label} must be between ${min} and ${max}` });
      }
    }
    const birthDateMessage = v.birthDate && birthDateError(v.birthDate, caloriesToday());
    if (birthDateMessage) ctx.addIssue({ code: 'custom', path: ['birthDate'], message: birthDateMessage });
  });

export type ProfileFormValues = z.infer<typeof ProfileFormSchema>;

/** The line under the birth date: the age it gives, or the fixed age still in use without one. */
export function birthDateHint(birthDate: string, profile: CalorieProfile | null, today: string): string | null {
  if (birthDate) return birthDateError(birthDate, today) ? null : `${ageOn(birthDate, today)} years old`;
  // With a saved birth date, profile.age is worked out from it: there is no fixed age to fall back to.
  if (profile?.birthDate || !profile?.age) return null;
  return `Using age ${profile.age} until you add it`;
}

/** The form's starting values: the saved profile, with the latest weigh-in as the weight. */
export function buildFormValues(profile: CalorieProfile | null, weightKg: number | undefined): ProfileFormValues {
  return {
    birthDate: profile?.birthDate ?? '',
    sex: profile?.sex ?? '',
    heightCm: profile?.heightCm?.toString() ?? '',
    weightKg: weightKg?.toString() ?? '',
    activityLevel: profile?.activityLevel ?? '',
    goalType: profile?.goalType ?? '',
    goalWeeklyRateKg: profile?.goalWeeklyRateKg?.toString() ?? '',
    goalTargetWeightKg: profile?.goalTargetWeightKg?.toString() ?? '',
    goalMinCalories: profile?.goalMinCalories?.toString() ?? '',
    goalMaxCalories: profile?.goalMaxCalories?.toString() ?? '',
    goalProtein: profile?.goalProtein?.toString() ?? '',
    goalCarbs: profile?.goalCarbs?.toString() ?? '',
    goalFat: profile?.goalFat?.toString() ?? '',
    gymDays: profile?.gymDays ?? [],
    gymDayCalorieBonus: profile?.gymDayCalorieBonus?.toString() ?? '',
    gymTime: profile?.gymTime ?? '',
    notes: profile?.notes ?? '',
  };
}

/**
 * The `PUT /api/calories/profile` body for the form. Macros typed as percentages are converted
 * to grams against the max calories (`maxCalNum`).
 */
export function formToProfileBody(formValues: ProfileFormValues, macroMode: MacroMode, maxCalNum: number | null) {
  const values = visibleValues(formValues);
  const macroGrams = (value: string, kcalPerGram: number) =>
    value ? Number(macroMode === '%' ? pctToGrams(value, kcalPerGram, maxCalNum ?? 0) : value) : null;
  return {
    // Blank is null, not undefined: choosing "—" or emptying the field must clear the saved value,
    // which "leave it alone" brought straight back.
    birthDate: values.birthDate || null,
    sex: values.sex || null,
    heightCm: values.heightCm ? Number(values.heightCm) : null,
    activityLevel: values.activityLevel || null,
    // Null rather than undefined, so picking "— no goal —" and saving actually clears it
    // instead of being silently ignored as "leave unchanged".
    goalType: values.goalType || null,
    // Null rather than undefined, so clearing a field actually removes it.
    goalWeeklyRateKg: values.goalWeeklyRateKg ? Number(values.goalWeeklyRateKg) : null,
    goalTargetWeightKg: values.goalTargetWeightKg ? Number(values.goalTargetWeightKg) : null,
    goalMinCalories: values.goalMinCalories ? Math.round(Number(values.goalMinCalories)) : null,
    goalMaxCalories: values.goalMaxCalories ? Math.round(Number(values.goalMaxCalories)) : null,
    goalProtein: macroGrams(values.goalProtein, 4),
    goalCarbs: macroGrams(values.goalCarbs, 4),
    goalFat: macroGrams(values.goalFat, 9),
    gymDays: values.gymDays.length > 0 ? values.gymDays : null,
    // Whole kcal: the API takes an integer, and a day's range is counted in whole calories.
    gymDayCalorieBonus: values.gymDayCalorieBonus ? Math.round(Number(values.gymDayCalorieBonus)) : null,
    gymTime: values.gymTime || null,
    notes: values.notes.trim() || null,
  };
}

/**
 * Macro goals the API would refuse, as field errors, by the API's own rule. Checked on the body
 * rather than in the schema: in % mode the grams only exist once converted, and 100% fat of a
 * 20,000 kcal ceiling is 2,222 g.
 */
export function macroGoalErrors(
  body: ReturnType<typeof formToProfileBody>,
): [field: keyof typeof MacroGoalsSchema.shape, message: string][] {
  const result = MacroGoalsSchema.safeParse(body);
  return result.success
    ? []
    : result.error.issues.map(i => [i.path[0] as keyof typeof MacroGoalsSchema.shape, i.message]);
}
