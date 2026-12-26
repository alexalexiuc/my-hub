import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarDays, shiftDateStr } from '../../utils/dates';
import { dayCalorieTargets, withGymDayOverride } from '../../utils/calories';
import { getMeasurements } from '../measurements/measurements';
import { getAdaptiveTdee } from './adaptive-tdee';
import { getDailySummariesForRange } from './day-summaries';
import { getDayTargetsForRange } from './day-targets';

vi.mock('../measurements/measurements', () => ({ getMeasurements: vi.fn() }));
vi.mock('./day-summaries', () => ({ getDailySummariesForRange: vi.fn() }));
vi.mock('./day-targets', () => ({ getDayTargetsForRange: vi.fn() }));

const TODAY = '2026-12-24'; // a Thursday, like the day a week before: both gym days
const profile = {
  goalType: 'maintain',
  goalMaxCalories: 2400,
  gymDays: [0, 2, 3, 4],
  gymDayCalorieBonus: 300,
} as never;

beforeEach(() => {
  vi.mocked(getDailySummariesForRange).mockImplementation(async (_u, start, end) =>
    calendarDays(new Date(start), new Date(end)).map(date => ({ date, kcal: 2700, mealCount: 3 }) as never),
  );
  vi.mocked(getMeasurements).mockResolvedValue(
    Array.from({ length: 9 }, (_, i) => ({ date: shiftDateStr('2026-11-26', i * 3), value: 88 }) as never),
  );
  vi.mocked(getDayTargetsForRange).mockImplementation(
    async (_u, start, end) =>
      new Map(calendarDays(new Date(start), new Date(end)).map(d => [d, dayCalorieTargets(profile, null, d)])),
  );
});

describe('getAdaptiveTdee', () => {
  it('measures the 28 days before today, today left out', async () => {
    const result = await getAdaptiveTdee('u', TODAY, { profile, weightKg: 88 });

    expect(getDailySummariesForRange).toHaveBeenCalledWith('u', '2026-11-26', '2026-12-23');
    expect(getMeasurements).toHaveBeenCalledWith(
      'u',
      expect.objectContaining({ typeKey: 'weight', dateFrom: '2026-11-26', dateTo: '2026-12-23' }),
    );
    // 2,529 is the ideal; the step is taken from the 2,400 rest-day ceiling, not the 2,700 gym day.
    expect(result).toMatchObject({ status: 'ready', tdee: 2700, suggestedGoalCalories: 2500 });
  });

  // 4 scheduled, 2 of them skipped: taking off 4 bonuses left the week 86 kcal a day under the goal.
  it('takes off the bonus for the sessions trained, not the ones scheduled', async () => {
    const atGoal = { ...(profile as object), goalMaxCalories: 2600 } as never;
    vi.mocked(getMeasurements).mockResolvedValue(
      Array.from({ length: 28 }, (_, i) => ({ date: shiftDateStr('2026-11-26', i), value: 88 }) as never),
    );
    vi.mocked(getDayTargetsForRange).mockImplementation(
      async (_u, start, end) =>
        new Map(
          calendarDays(new Date(start), new Date(end)).map(d => {
            const skipped = [3, 4].includes((new Date(d).getUTCDay() + 6) % 7);
            return [d, withGymDayOverride(dayCalorieTargets(atGoal, null, d), skipped ? false : undefined)];
          }),
        ),
    );
    const result = await getAdaptiveTdee('u', TODAY, { profile: atGoal, weightKg: 88 });
    expect(result.suggestedGoalCalories).toBe(Math.round(2700 - 600 / 7));
  });

  it('has nothing to say without a profile or data', async () => {
    vi.mocked(getDailySummariesForRange).mockResolvedValue([]);
    vi.mocked(getMeasurements).mockResolvedValue([]);
    await expect(getAdaptiveTdee('u', TODAY, { profile: undefined, weightKg: null })).resolves.toMatchObject({
      status: 'insufficient_data',
      tdee: null,
    });
  });
});
