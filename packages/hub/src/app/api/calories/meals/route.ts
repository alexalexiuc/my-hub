import { z } from 'zod';
import { route, created } from '@/lib/api/route';
import { getMeals, getMealsForDateRange, logMeal } from '@my-hub/shared/services';
import { MealTypesValues } from '@my-hub/shared/constants';
import { MealCreateSchema } from './meals.schemas';
import { isoDateSchema } from '@/lib/schemas/common';
import { userTodayStr } from '@my-hub/shared/utils';

const MealQuerySchema = z.object({
  date: isoDateSchema.optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
  mealType: z.enum(MealTypesValues).optional(),
  limit: z.coerce.number().int().positive().optional(),
});

export const GET = route({ query: MealQuerySchema })(async ({ user, query }) => {
  if (query.dateFrom && query.dateTo) {
    const meals = await getMealsForDateRange(user.id, query.dateFrom, query.dateTo);
    return { meals };
  }

  const meals = await getMeals(user.id, {
    date: query.date,
    mealType: query.mealType,
    limit: query.limit ?? 100,
  });
  return { meals };
});

export const POST = route({ body: MealCreateSchema })(async ({ user, body }) => {
  const meal = await logMeal(
    {
      mealId: crypto.randomUUID(),
      userId: user.id,
      // Every Hub caller sends the day it shows; an omitted one is the user's own today.
      date: body.date ?? userTodayStr(user.timezone, body.localDate),
      mealType: body.mealType,
      description: body.description,
      kcal: body.kcal != null ? Math.round(body.kcal) : null,
      protein: body.protein ?? null,
      carbs: body.carbs ?? null,
      fat: body.fat ?? null,
      notes: body.notes ?? null,
    },
    { timezone: user.timezone },
  );

  return created({ meal });
});
