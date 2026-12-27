import { z } from 'zod';
import {
  ActivityLevelsValues,
  CalorieInputLimits as L,
  GoalTypesValues,
  GymTimesValues,
  SexesValues,
} from '@my-hub/shared/constants';
import { isoDateSchema, pastOrTodayDateSchema } from '@/lib/schemas/common';

const macroGoal = (label: string) =>
  z
    .number()
    .nonnegative()
    .max(L.dailyMacroGMax, `${label} can't be more than ${L.dailyMacroGMax} g a day`)
    .nullable()
    .optional();

/** The daily macro goals in grams; also checked by the profile form after its % → g conversion. */
export const MacroGoalsSchema = z.object({
  goalProtein: macroGoal('Protein'),
  goalCarbs: macroGoal('Carbs'),
  goalFat: macroGoal('Fat'),
});

/** Body for PUT /api/calories/profile. */
export const ProfileUpdateSchema = z
  .object({
    // null clears the field (the form's blank option); omitted leaves it alone.
    // Range-checked by the service. A profile has this or `age`, never both.
    birthDate: isoDateSchema.nullable().optional(),
    age: z.number().int().min(L.ageMin).max(L.ageMax).nullable().optional(),
    sex: z
      .enum(SexesValues as [string, ...string[]])
      .nullable()
      .optional(),
    heightCm: z.number().min(L.heightCmMin).max(L.heightCmMax).nullable().optional(),
    activityLevel: z
      .enum(ActivityLevelsValues as [string, ...string[]])
      .nullable()
      .optional(),
    goalType: z
      .enum(GoalTypesValues as [string, ...string[]])
      .nullable()
      .optional(),
    // The same bounds as the profile form: a stored rate the form refused made its Save do nothing.
    goalWeeklyRateKg: z.number().min(L.weeklyRateKgMin).max(L.weeklyRateKgMax).nullable().optional(),
    // The goal projection's fixed anchor. Normally stamped by `upsertCalorieProfile` when the goal
    // changes; accepted here so the Progress card's "restart from today" can move it deliberately.
    goalStartDate: pastOrTodayDateSchema.nullable().optional(),
    goalStartWeightKg: z.number().min(L.weightKgMin).max(L.weightKgMax).nullable().optional(),
    goalTargetWeightKg: z.number().min(L.weightKgMin).max(L.weightKgMax).nullable().optional(),
    goalMinCalories: z.number().int().nonnegative().max(L.dailyKcalMax).nullable().optional(),
    goalMaxCalories: z.number().int().nonnegative().max(L.dailyKcalMax).nullable().optional(),
    ...MacroGoalsSchema.shape,
    gymDays: z.array(z.number().int().min(0).max(6)).max(7).nullable().optional(),
    gymDayCalorieBonus: z.number().int().nonnegative().max(L.dailyKcalMax).nullable().optional(),
    gymTime: z
      .enum(GymTimesValues as [string, ...string[]])
      .nullable()
      .optional(),
    notes: z.string().max(L.notesLength).nullable().optional(),
  })
  // An unknown field is a 400, not silently dropped: `timezone` (which lives on the user, not the
  // profile) used to be accepted and ignored.
  .strict()
  // The baseline is a pair: a start date without the weight on it can't anchor a projection.
  .refine(b => (b.goalStartDate === undefined) === (b.goalStartWeightKg === undefined), {
    message: 'goalStartDate and goalStartWeightKg must be sent together',
    path: ['goalStartDate'],
  });
