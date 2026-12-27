import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealLog } from '@my-hub/shared/types';
import {
  getCalorieProfile,
  getDayTargets,
  getLatestMeasurementsPerType,
  getMeals,
  getMealsForDate,
  logMeals,
  updateMeal,
} from '@my-hub/shared/services';
import { getMealsTool, logMealTool, updateMealTool } from './meals';
import { caloriesContext, parseToolPayload } from './test-utils';

vi.mock('@my-hub/shared/services', () => ({
  logMeals: vi.fn(),
  updateMeal: vi.fn(),
  getMeals: vi.fn(),
  deleteMeal: vi.fn(),
  getCalorieProfile: vi.fn(),
  getMealsForDate: vi.fn(),
  getLatestMeasurementsPerType: vi.fn(),
  getDayTargets: vi.fn(),
}));

const ctx = caloriesContext; // Europe/Bucharest
const NOW = new Date('2026-12-19T18:00:00Z'); // 20:00 in Bucharest

function mealRow(overrides: Partial<MealLog> = {}): MealLog {
  return {
    id: 1,
    mealId: 'meal-1',
    source: 'mcp',
    userId: ctx.userId,
    date: '2026-12-19',
    loggedAt: NOW,
    mealType: 'lunch',
    description: 'Kebab',
    kcal: 700,
    protein: 35,
    carbs: 60,
    fat: 30,
    notes: null,
    data: null,
    createdAt: NOW,
    ...overrides,
  };
}

interface Remaining {
  remainingCalories: number;
  remainingToMin: number;
  macros: { fatG: number; remainingFatG: number; remainingCarbsG: number };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.mocked(logMeals).mockImplementation(async (meal, entries) =>
    entries.map(entry => mealRow({ ...entry, ...meal, loggedAt: meal.loggedAt ?? NOW })),
  );
  vi.mocked(getCalorieProfile).mockResolvedValue({
    goalProtein: 150,
    goalCarbs: 340,
    goalFat: 80,
    updatedAt: NOW,
  } as never);
  vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([]);
  vi.mocked(getDayTargets).mockResolvedValue({
    target: 2800,
    min: 2700,
    isGymDay: false,
    gymDaySource: 'schedule',
    gymDayBonus: 0,
  });
  // Float macros: 74.8 + 0.1 g of fat adds up to 74.89999999999999 until it is rounded.
  vi.mocked(getMealsForDate).mockResolvedValue([
    mealRow({ kcal: 2000, fat: 74.8, carbs: 200.1 }),
    mealRow({ kcal: 715, fat: 0.1, carbs: 167.3 }),
  ]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('calories_log_meal', () => {
  it('rounds the remaining macros and counts down to the floor as well as the ceiling', async () => {
    const result = await logMealTool({ description: 'Snack', calories: 100 }, ctx);
    const { remaining } = parseToolPayload(result) as { remaining: Remaining };

    expect(remaining.macros.fatG).toBe(74.9);
    expect(remaining.macros.remainingFatG).toBe(5.1);
    expect(remaining.macros.remainingCarbsG).toBe(-27.4);
    expect(remaining.remainingCalories).toBe(85);
    expect(remaining.remainingToMin).toBe(-15);
  });

  it("adds a gym day's calorie bonus to the carbs goal only", async () => {
    vi.mocked(getDayTargets).mockResolvedValue({
      target: 3100,
      min: 3000,
      isGymDay: true,
      gymDaySource: 'schedule',
      gymDayBonus: 300,
    });

    const result = await logMealTool({ description: 'Snack', calories: 100 }, ctx);
    const { macros } = (parseToolPayload(result) as { remaining: { macros: Record<string, number> } }).remaining;

    expect([macros.goalProteinG, macros.goalCarbsG, macros.goalFatG]).toEqual([150, 415, 80]);
    expect(macros.remainingCarbsG).toBe(47.6);
  });

  it('dates a meal eaten earlier by eatenAt, and picks its meal type from that hour', async () => {
    // Yesterday's lunch, logged in the evening: dated and typed by when it was eaten, not by now.
    await logMealTool({ description: 'Kebab', calories: 700, eatenAt: '2026-12-18T13:15:00+02:00' }, ctx);

    expect(logMeals).toHaveBeenCalledWith(
      { userId: ctx.userId, date: '2026-12-18', loggedAt: new Date('2026-12-18T11:15:00Z') },
      [expect.objectContaining({ description: 'Kebab', kcal: 700, mealType: 'lunch' })],
      { timezone: ctx.timezone },
    );
    expect(getMealsForDate).toHaveBeenCalledWith(ctx.userId, '2026-12-18');
  });

  it('writes all the items of a meal in one call, in the order listed', async () => {
    await logMealTool(
      {
        description: 'Plăcinte',
        eatenAt: '2026-12-19T09:00:00+02:00',
        items: [
          { name: 'Plăcintă cu cartofi', calories: 420 },
          { name: 'Plăcintă cu brânză', calories: 480 },
        ],
      },
      ctx,
    );

    expect(logMeals).toHaveBeenCalledTimes(1);
    const [, entries] = vi.mocked(logMeals).mock.calls[0]!;
    expect(entries.map(e => [e.description, e.mealType])).toEqual([
      ['Plăcintă cu cartofi', 'breakfast'],
      ['Plăcintă cu brânză', 'breakfast'],
    ]);
  });

  it('refuses an eatenAt in the future, or on another day than date', async () => {
    await expect(
      logMealTool({ description: 'Dinner', calories: 600, eatenAt: '2026-12-19T23:00:00+02:00' }, ctx),
    ).rejects.toThrow(/in the future/);
    await expect(
      logMealTool(
        { description: 'Dinner', calories: 600, date: '2026-12-19', eatenAt: '2026-12-18T19:00:00+02:00' },
        ctx,
      ),
    ).rejects.toThrow(/falls on 2026-12-18 in the user's timezone, not on date 2026-12-19/);
    expect(logMeals).not.toHaveBeenCalled();
  });
});

describe('calories_get_meals', () => {
  it.each([
    [{}, 'desc'],
    [{ date: '2026-12-19' }, 'asc'],
    [{ order: 'asc' as const }, 'asc'],
    [{ date: '2026-12-19', order: 'desc' as const }, 'desc'],
  ])('%o reads %s', async (input, order) => {
    vi.mocked(getMeals).mockResolvedValue([mealRow()]);
    await getMealsTool(
      { date: undefined, mealType: undefined, limit: undefined, offset: undefined, order: undefined, ...input },
      ctx,
    );
    expect(getMeals).toHaveBeenCalledWith(ctx.userId, expect.objectContaining({ order }));
  });
});

describe('calories_update_meal', () => {
  it('changes only the fields passed, null clearing a macro, and reports the day', async () => {
    vi.mocked(updateMeal).mockResolvedValue(mealRow({ kcal: 520, fat: null }));

    const result = await updateMealTool({ mealId: 'meal-1', calories: 520, fatG: null }, ctx);

    expect(updateMeal).toHaveBeenCalledWith(ctx.userId, 'meal-1', { kcal: 520, fat: null }, { timezone: ctx.timezone });
    const payload = parseToolPayload(result) as { meal: { calories: number; fatG: null }; remaining: Remaining };
    expect(payload.meal).toMatchObject({ calories: 520, fatG: null });
    expect(payload.remaining.remainingToMin).toBe(-15);
  });

  it('moves the entry to the day eatenAt falls on', async () => {
    vi.mocked(updateMeal).mockResolvedValue(mealRow({ date: '2026-12-18' }));

    await updateMealTool({ mealId: 'meal-1', eatenAt: '2026-12-18T20:00:00+02:00' }, ctx);

    expect(updateMeal).toHaveBeenCalledWith(
      ctx.userId,
      'meal-1',
      { loggedAt: new Date('2026-12-18T18:00:00Z'), date: '2026-12-18' },
      { timezone: ctx.timezone },
    );
    expect(getMealsForDate).toHaveBeenCalledWith(ctx.userId, '2026-12-18');
  });

  it('refuses a call that changes nothing, and an unknown meal', async () => {
    await expect(updateMealTool({ mealId: 'meal-1' }, ctx)).rejects.toThrow(/Nothing to change/);
    vi.mocked(updateMeal).mockResolvedValue(null);
    await expect(updateMealTool({ mealId: 'nope', calories: 300 }, ctx)).rejects.toThrow(/"nope" not found/);
  });
});
