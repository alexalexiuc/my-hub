import { z } from 'zod';
import { route } from '@/lib/api/route';
import { addFavouriteMeal, getFavouriteMeals } from '@my-hub/shared/services';
import { MealTypesValues } from '@my-hub/shared/constants';
import { MealDescriptionSchema, MealKcalSchema, MealMacroSchema } from '../meals.schemas';

const FavouriteMealBodySchema = z.object({
  description: MealDescriptionSchema,
  mealType: z.enum(MealTypesValues),
  kcal: MealKcalSchema.nullable(),
  protein: MealMacroSchema.nullable(),
  carbs: MealMacroSchema.nullable(),
  fat: MealMacroSchema.nullable(),
});

/** The user's pinned meals, for the log-a-meal quick-pick row. */
export const GET = route(async ({ user }) => {
  const favourites = await getFavouriteMeals(user.id);
  return { favourites };
});

/** Pin a meal; pinning the same description again updates its macros. */
export const POST = route({ body: FavouriteMealBodySchema })(async ({ user, body }) => {
  const favourite = await addFavouriteMeal(user.id, body);
  return { favourite };
});
