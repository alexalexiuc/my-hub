import { route, created } from '@/lib/api/route';
import { createWeeklyMenu, getWeeklyMenus, getCalorieProfile, getWeekDayTargets } from '@my-hub/shared/services';
import { currentDateString, logger } from '@my-hub/shared/utils';
import { CreateMenuSchema, CreateMenuResponseSchema, GetMenusResponseSchema } from './menu.schemas';

export const GET = route({ response: GetMenusResponseSchema })(async ({ user }) => {
  const [menus, profile] = await Promise.all([getWeeklyMenus(user.id), getCalorieProfile(user.id)]);

  return {
    menus,
    gymDays: profile?.gymDays ?? [],
    gymTime: profile?.gymTime ?? null,
    // The user's own today, which the menu writes are judged by (FR-24) — not the browser's, which
    // disagrees around midnight whenever the device and the profile are in different timezones.
    today: currentDateString(user.timezone),
  };
});

export const POST = route({ body: CreateMenuSchema, response: CreateMenuResponseSchema })(async ({ user, body }) => {
  // The new menu's week of ranges, as the menu detail sends them, so the page can show it at once.
  // It doesn't depend on the menu, so it is read alongside the write. A failed read must not turn a
  // saved menu into a 500 (the user would retry and re-plan it): the page reads the ranges with the menu.
  const [menu, dayTargets] = await Promise.all([
    createWeeklyMenu({
      userId: user.id,
      weekStart: body.weekStart,
      title: body.title ?? null,
      notes: body.notes ?? null,
      meals: body.meals.map(m => ({
        dayOfWeek: m.dayOfWeek,
        mealType: m.mealType,
        description: m.description,
        ingredients: m.ingredients ?? null,
        kcal: m.kcal ?? null,
        protein: m.protein ?? null,
        carbs: m.carbs ?? null,
        fat: m.fat ?? null,
      })),
      shoppingList: body.shoppingList,
    }),
    getWeekDayTargets(user.id, body.weekStart).catch((error: unknown) => {
      logger.error('Failed to read the day targets of a new menu week', {
        userId: user.id,
        weekStart: body.weekStart,
        error: error instanceof Error ? error.message : error,
      });
      return null;
    }),
  ]);
  return created({ menu, dayTargets });
});
