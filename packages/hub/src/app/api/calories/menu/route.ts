import { route, created } from '@/lib/api/route';
import { createWeeklyMenu, getWeeklyMenus, getCalorieProfile, getMeasurements } from '@my-hub/shared/services';
import { currentDateString, weekdayCalorieTargets } from '@my-hub/shared/utils';
import { MeasurementTypes, DaysOfWeekValues } from '@my-hub/shared/constants';
import { CreateMenuSchema, CreateMenuResponseSchema, GetMenusResponseSchema } from './menu.schemas';

export const GET = route({ response: GetMenusResponseSchema })(async ({ user }) => {
  const [menus, profile, latestWeight] = await Promise.all([
    getWeeklyMenus(user.id),
    getCalorieProfile(user.id),
    getMeasurements(user.id, { typeKey: MeasurementTypes.Weight, limit: 1 }),
  ]);
  const gymDays = profile?.gymDays ?? [];
  const weightKg = latestWeight[0]?.value ?? null;

  return {
    menus,
    gymDays,
    // Finished ranges per weekday, from the same rule Today and Progress use per date — so the
    // menu judges a day against the number every other screen shows for it.
    dayTargets: DaysOfWeekValues.map(d => weekdayCalorieTargets(profile, weightKg, d)),
    gymTime: profile?.gymTime ?? null,
    // The user's own today, which the menu writes are judged by (FR-24) — not the browser's, which
    // disagrees around midnight whenever the device and the profile are in different timezones.
    today: currentDateString(user.timezone),
  };
});

export const POST = route({ body: CreateMenuSchema, response: CreateMenuResponseSchema })(async ({ user, body }) => {
  const menu = await createWeeklyMenu({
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
  });
  return created({ menu });
});
