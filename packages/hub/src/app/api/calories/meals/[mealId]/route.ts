import { z } from 'zod';
import { route, routeHttpError } from '@/lib/api/route';
import { deleteMeal, updateMeal } from '@my-hub/shared/services';
import { MealUpdateSchema } from '../meals.schemas';

const MealIdParamSchema = z.object({ mealId: z.coerce.string().trim().min(1, 'Invalid meal id') });

export const PATCH = route({ body: MealUpdateSchema, params: MealIdParamSchema })(async ({ user, params, body }) => {
  const updated = await updateMeal(user.id, params.mealId, body);
  if (!updated) routeHttpError(404, { error: 'Not found' });

  return { meal: updated };
});

export const DELETE = route({ params: MealIdParamSchema })(async ({ user, params }) => {
  const deleted = await deleteMeal(user.id, params.mealId);
  if (!deleted) routeHttpError(404, { error: 'Not found' });
  return { deleted: true };
});
