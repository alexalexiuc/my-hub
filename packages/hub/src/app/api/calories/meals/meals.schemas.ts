import { z } from 'zod';
import { CALORIES_MAX_RANGE_DAYS, CalorieInputLimits, MealTypesValues } from '@my-hub/shared/constants';
import { daysBetweenDateStr } from '@my-hub/shared/utils';
import { isoDateSchema, pastOrTodayDateSchema } from '@/lib/schemas/common';

const { mealKcal, mealMacroG, descriptionLength, notesLength } = CalorieInputLimits;

/*
 * Field rules shared by the meal create, edit and favourite endpoints. The upper bounds turn a
 * typo into a 400: 3,000,000,000 kcal used to overflow the integer column and come back as a 500,
 * and a 20,000-character description was saved and then filled the "Log again" chips.
 */
export const MealKcalSchema = z.number().int('kcal must be a whole number').nonnegative().max(mealKcal);
export const MealMacroSchema = z.number().nonnegative().max(mealMacroG);
export const MealDescriptionSchema = z
  .string()
  .trim()
  .min(1, 'description is required')
  .max(descriptionLength, `description must be at most ${descriptionLength} characters`);
export const MealNotesSchema = z.string().max(notesLength, `notes must be at most ${notesLength} characters`);

/** Body for POST /api/calories/meals. A meal can't be dated in the future. */
export const MealCreateSchema = z.object({
  description: MealDescriptionSchema,
  mealType: z.enum(MealTypesValues),
  date: pastOrTodayDateSchema.optional(),
  /** The client's own today, the date an omitted `date` takes when the profile has no timezone. */
  localDate: pastOrTodayDateSchema.optional(),
  kcal: MealKcalSchema.optional(),
  protein: MealMacroSchema.optional(),
  carbs: MealMacroSchema.optional(),
  fat: MealMacroSchema.optional(),
  notes: MealNotesSchema.optional(),
});

/** Body for PATCH /api/calories/meals/[mealId]: omitted leaves a field alone, null clears it. */
export const MealUpdateSchema = z.object({
  description: MealDescriptionSchema.optional(),
  mealType: z.enum(MealTypesValues).optional(),
  kcal: MealKcalSchema.nullish(),
  protein: MealMacroSchema.nullish(),
  carbs: MealMacroSchema.nullish(),
  fat: MealMacroSchema.nullish(),
  notes: MealNotesSchema.nullish(),
});

/** Most meals one list request returns; a day holds a handful, the Hub asks for 100. */
export const MEAL_LIST_MAX_LIMIT = 500;

/**
 * Query for GET /api/calories/meals: one day (`date`), or a `dateFrom`–`dateTo` range. Both are
 * capped, so a typo can't pull the whole meal history in one request.
 */
export const MealQuerySchema = z
  .object({
    date: isoDateSchema.optional(),
    dateFrom: isoDateSchema.optional(),
    dateTo: isoDateSchema.optional(),
    mealType: z.enum(MealTypesValues).optional(),
    limit: z.coerce.number().int().positive().max(MEAL_LIST_MAX_LIMIT).optional(),
  })
  .superRefine(({ dateFrom, dateTo }, ctx) => {
    if (!dateFrom || !dateTo) return;
    const days = daysBetweenDateStr(dateFrom, dateTo);
    if (days < 0) ctx.addIssue({ code: 'custom', path: ['dateTo'], message: 'dateTo must not be before dateFrom' });
    else if (days >= CALORIES_MAX_RANGE_DAYS) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateTo'],
        message: `A range covers at most ${CALORIES_MAX_RANGE_DAYS} days`,
      });
    }
  });
