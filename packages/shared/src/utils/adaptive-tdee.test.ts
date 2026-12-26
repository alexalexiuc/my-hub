import { describe, expect, it } from 'vitest';
import { estimateAdaptiveTdee, type AdaptiveTdeeInput } from './adaptive-tdee';
import { shiftDateStr } from './dates';

/** `count` weigh-ins every `every` days from 26 November, moving `perDay` kg a day. */
const weighIns = (perDay: number, count = 10, every = 3) =>
  Array.from({ length: count }, (_, i) => ({
    date: shiftDateStr('2026-11-26', i * every),
    value: 88 + perDay * i * every,
  }));

/** Days from 26 November with these calories; 0 is a day with nothing logged. `gym` picks the gym days by index. */
const daysOf = (kcals: number[], gym: (i: number) => boolean = () => false) =>
  kcals.map((kcal, i) => ({
    date: shiftDateStr('2026-11-26', i),
    kcal,
    mealCount: kcal > 0 ? 3 : 0,
    isGymDay: gym(i),
  }));

/** `count` days at 2,700 kcal, then `missing` days with nothing logged. */
const days = (count: number, missing = 0) => daysOf([...Array(count).fill(2700), ...Array(missing).fill(0)]);

const estimate = (overrides: Partial<AdaptiveTdeeInput> = {}) =>
  estimateAdaptiveTdee({
    days: days(28),
    weighIns: weighIns(0),
    goalType: 'maintain',
    goalWeeklyRateKg: null,
    gymDayBonus: 300,
    currentTarget: null,
    targetWeekAgo: null,
    ...overrides,
  });

const INSUFFICIENT = { status: 'insufficient_data', tdee: null, suggestedGoalCalories: null };

describe('estimateAdaptiveTdee', () => {
  it('equals the average intake when the weight holds', () => {
    expect(estimate()).toMatchObject({ status: 'ready', tdee: 2700, suggestedGoalCalories: 2700, loggedDaysPct: 100 });
  });

  it('adds the energy lost weight gave: 0.03 kg a day is 231 kcal', () => {
    expect(estimate({ weighIns: weighIns(-0.03) }).tdee).toBe(2931);
  });

  it('averages the logged days only', () => {
    expect(estimate({ days: days(24, 4) })).toMatchObject({
      tdee: 2700,
      loggedDaysPct: 85,
    });
  });

  // 13 days at 3,500 before the first weigh-in used to lift a 2,550 TDEE to about 3,250.
  it('averages only the days between the first and last weigh-in', () => {
    const cut = Array.from({ length: 15 }, (_, i) => ({
      date: shiftDateStr('2026-12-09', i),
      value: 88 - (0.5 / 7) * i,
    }));
    const eaten = [...Array(13).fill(3500), ...Array(15).fill(2000)];
    expect(estimate({ weighIns: cut, days: daysOf(eaten) })).toMatchObject({ status: 'ready', tdee: 2550 });
    // The logged share is judged on those days too: 11 of 15, though 24 of the 28 are logged.
    expect(estimate({ weighIns: cut, days: days(24, 4) })).toMatchObject({ ...INSUFFICIENT, loggedDaysPct: 73 });
  });

  it('counts several weigh-ins on one day once, at their average', () => {
    const doubled = weighIns(-0.03).flatMap(w => [
      { ...w, value: w.value - 0.4 },
      { ...w, value: w.value + 0.4 },
    ]);
    expect(estimate({ weighIns: doubled })).toMatchObject({ weighIns: 10, tdee: 2931 });
  });

  it.each([
    ['three weigh-ins', { weighIns: weighIns(-0.03, 3, 9) }, { weighIns: 3 }],
    ['no weigh-ins', { weighIns: [] }, { weighIns: 0, weighInSpanDays: 0 }],
    ['eight weigh-ins in eight days', { weighIns: weighIns(-0.03, 8, 1) }, { weighIns: 8, weighInSpanDays: 7 }],
    ['60% of days logged', { days: days(17, 28 - 17) }, { loggedDaysPct: 60 }],
    // 22 of 28 is 78.6%: rounded to 79 it still must not pass, nor read as 80.
    ['just under 80% logged', { days: days(22, 28 - 22) }, { loggedDaysPct: 78 }],
  ])('gives no number with %s', (_name, input, counts) => {
    expect(estimate(input)).toMatchObject({ ...INSUFFICIENT, ...counts });
  });

  describe('suggestedGoalCalories', () => {
    it('applies the goal rate to the measured TDEE', () => {
      expect(estimate({ goalType: 'weight_gain', goalWeeklyRateKg: 0.2 }).suggestedGoalCalories).toBe(2920);
      expect(estimate({ goalType: 'weight_loss', goalWeeklyRateKg: 0.5 }).suggestedGoalCalories).toBe(2150);
    });

    // The measured TDEE already holds the training, so 4 × 300 kcal come out of the base, not on top.
    it('leaves room for the gym-day bonus, so the week averages the goal', () => {
      const trained = daysOf(Array(28).fill(2700), i => i % 7 < 4);
      expect(estimate({ days: trained }).suggestedGoalCalories).toBe(Math.round(2700 - 1200 / 7));
    });

    it('counts only the gym days between the first and last weigh-in', () => {
      // Trained daily before the scale came out, then 5 days of the 15 measured.
      const mixed = daysOf(Array(28).fill(2700), i => i < 13 || i % 3 === 0);
      const late = Array.from({ length: 15 }, (_, i) => ({ date: shiftDateStr('2026-12-09', i), value: 88 }));
      expect(estimate({ days: mixed, weighIns: late }).suggestedGoalCalories).toBe(2600);
    });

    it('moves at most 100 kcal from the current target, either way', () => {
      expect(estimate({ currentTarget: 2400, targetWeekAgo: 2400 }).suggestedGoalCalories).toBe(2500);
      expect(estimate({ currentTarget: 3000, targetWeekAgo: 3000 }).suggestedGoalCalories).toBe(2900);
      expect(estimate({ currentTarget: 2650, targetWeekAgo: 2650 }).suggestedGoalCalories).toBe(2700);
    });

    it('counts what the target already moved this week', () => {
      expect(estimate({ currentTarget: 2500, targetWeekAgo: 2400 }).suggestedGoalCalories).toBe(2500);
      expect(estimate({ currentTarget: 2460, targetWeekAgo: 2400 }).suggestedGoalCalories).toBe(2500);
    });
  });
});
