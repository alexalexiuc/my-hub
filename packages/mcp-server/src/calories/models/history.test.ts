import { describe, expect, it } from 'vitest';
import type { MealEntry } from '../types';
import { DEFAULT_GYM_DAY_CALORIE_BONUS } from '@my-hub/shared/constants';
import { calendarDays, dayCalorieTargets } from '@my-hub/shared/utils';
import { summariseHistoryDays } from './history';

// Mon, Wed, Thu, Fri train: 3,200–3,300 there, 2,900–3,000 on the other days.
const profile = { goalMaxCalories: 3000, goalMinCalories: 2900, gymDays: [0, 2, 3, 4], gymDayCalorieBonus: 300 };
const meal = (date: string, calories: number) =>
  ({ date, calories, proteinG: null, carbsG: null, fatG: null }) as MealEntry;

// 2026-11-02 is a Monday; "today" is Wednesday 2026-11-04.
const run = (meals: MealEntry[], p: object = profile, today = '2026-11-04') => {
  // What `getDayTargetsForRange` returns for days nothing has frozen yet.
  const dayTargets = new Map(
    calendarDays(new Date('2026-11-01'), new Date('2026-11-04')).map(d => [d, dayCalorieTargets(p, null, d)]),
  );
  return summariseHistoryDays(meals, dayTargets, '2026-11-01', '2026-11-04', today);
};

describe('summariseHistoryDays', () => {
  it('judges each finished day against its own range and gives today no verdict', () => {
    const { days } = run([
      meal('2026-11-02', 3250), // Monday, gym day: inside 3,200–3,300
      meal('2026-11-03', 3100), // Tuesday, recovery: over 3,000
      meal('2026-11-04', 400), // Wednesday is today: breakfast only
    ]);
    const byDate = Object.fromEntries(days.map(d => [d.date, d]));

    expect(byDate['2026-11-01']).toMatchObject({ isGymDay: false, mealCount: 0, status: 'not_logged' });
    expect(byDate['2026-11-02']).toMatchObject({ isGymDay: true, dayTarget: 3300, dayMin: 3200, status: 'on_target' });
    expect(byDate['2026-11-03']).toMatchObject({ isGymDay: false, dayTarget: 3000, status: 'over' });
    expect(byDate['2026-11-04']).toMatchObject({ isGymDay: true, calories: 400, status: null });
  });

  it("sums the logged days' own ceilings into periodTarget, gym bonus included", () => {
    // All four days are over. Mon 3,300 + Tue 3,000; Sunday and Wednesday have nothing logged.
    const meals = [meal('2026-11-02', 3250), meal('2026-11-02', 50), meal('2026-11-03', 2900)];
    const summary = run(meals, profile, '2026-11-05');
    expect(summary).toMatchObject({
      totalDays: 4,
      loggedDays: 2,
      periodTarget: 6300,
      totalCalories: 6200,
      periodRemaining: 100,
      averageDailyCalories: 3100,
    });
  });

  it('counts every day of a fully logged range', () => {
    // Sun 3,000 + Mon 3,300 + Tue 3,000 + Wed 3,300.
    const dates = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'];
    expect(run(dates.map(d => meal(d, 3000)))).toMatchObject({
      loggedDays: 4,
      periodTarget: 12600,
      periodRemaining: 600,
    });
  });

  // Leaving today out until its first meal made the room left go from 0 up to 2,900 at breakfast.
  it('counts today before its first meal, so eating only ever lowers the room left', () => {
    const finished = [meal('2026-11-01', 3000), meal('2026-11-02', 3300), meal('2026-11-03', 3000)];
    const before = run(finished);
    const after = run([...finished, meal('2026-11-04', 400)]);
    expect(before).toMatchObject({ loggedDays: 3, periodTarget: 12600, periodRemaining: 3300 });
    expect(before.averageDailyCalories).toBe(3100);
    expect(after).toMatchObject({ loggedDays: 4, periodTarget: 12600, periodRemaining: 2900 });
  });

  it('counts later dates too, logged ahead or not', () => {
    // Today is Monday: Sunday was forgotten, Tuesday and Wednesday are still to come.
    expect(run([], profile, '2026-11-02')).toMatchObject({ loggedDays: 0, periodTarget: 9600, periodRemaining: 9600 });
    expect(run([meal('2026-11-03', 500)], profile, '2026-11-02')).toMatchObject({
      loggedDays: 1,
      periodTarget: 9600,
      periodRemaining: 9100,
    });
  });

  it('has no target, room left or average when every day is over and nothing is logged', () => {
    expect(run([], profile, '2026-11-05')).toMatchObject({
      totalDays: 4,
      loggedDays: 0,
      periodTarget: null,
      periodRemaining: null,
      averageDailyCalories: null,
    });
  });

  it('leaves out a day whose meals carry no calories, as its not_logged status does', () => {
    const summary = run([meal('2026-11-02', 3000), meal('2026-11-03', 0)], profile, '2026-11-05');
    expect(summary.days.find(d => d.date === '2026-11-03')!.status).toBe('not_logged');
    expect(summary).toMatchObject({ loggedDays: 1, periodTarget: 3300, averageDailyCalories: 3000 });
  });

  // Two forgotten rest days used to add 5,600 kcal of room to a long period.
  it('leaves two unlogged days out of a 41-day period', () => {
    const [start, end] = ['2026-09-04', '2026-10-14'];
    const p = {
      goalMaxCalories: 2800,
      goalMinCalories: 2700,
      gymDays: [0, 2, 3, 4],
      gymDayCalorieBonus: DEFAULT_GYM_DAY_CALORIE_BONUS,
    };
    const dates = calendarDays(new Date(start), new Date(end));
    const logged = dates.filter(d => d !== '2026-09-20' && d !== '2026-10-04');
    const meals = logged.map((d, i) => meal(d, i === 0 ? 2400 : 2700));
    const targets = new Map(dates.map(d => [d, dayCalorieTargets(p, null, d)]));

    expect(summariseHistoryDays(meals, targets, start, end, '2026-10-15')).toMatchObject({
      totalDays: 41,
      loggedDays: 39,
      totalCalories: 105_000,
      periodTarget: 116_100,
      periodRemaining: 11_100,
    });
  });

  it('has no period target when the profile cannot produce one', () => {
    const summary = run([meal('2026-11-02', 2000)], { gymDays: [0] });
    expect(summary.periodTarget).toBeNull();
    expect(summary.periodRemaining).toBeNull();
    expect(summary.days.every(d => d.dayTarget === null)).toBe(true);
  });
});
