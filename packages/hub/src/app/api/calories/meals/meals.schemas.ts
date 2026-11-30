import { z } from 'zod';
import { CalorieInputLimits, MealTypesValues } from '@my-hub/shared/constants';
import { pastOrTodayDateSchema } from '@/lib/schemas/common';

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
