import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCalorieProfile,
  getDayTargets,
  getLatestMeasurementsPerType,
  getMealsForDate,
  setGymDayOverride,
} from '@my-hub/shared/services';
import { dayCalorieTargets, withGymDayOverride } from '@my-hub/shared/utils';
import { SetDaySchema, setDayTool } from './day';
import { caloriesContext as ctx, parseToolPayload } from './test-utils';

vi.mock('@my-hub/shared/services', () => ({
  setGymDayOverride: vi.fn(),
  getCalorieProfile: vi.fn(),
  getMealsForDate: vi.fn(),
  getLatestMeasurementsPerType: vi.fn(),
  getDayTargets: vi.fn(),
}));

// Mon, Wed, Thu, Fri train.
const PROFILE = {
  goalMaxCalories: 2800,
  goalMinCalories: 2700,
  goalCarbs: 340,
  gymDays: [0, 2, 3, 4],
  gymDayCalorieBonus: 300,
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T22:30:00Z'), toFake: ['Date'] }); // already the 24th in Bucharest
  vi.mocked(getCalorieProfile).mockResolvedValue(PROFILE as never);
  vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([]);
  vi.mocked(getMealsForDate).mockResolvedValue([{ kcal: 1350, loggedAt: new Date(), createdAt: new Date() }] as never);
  // The service in miniature: what was set last decides.
  const overrides = new Map<string, boolean | null>();
  vi.mocked(setGymDayOverride).mockImplementation(async (_userId, date, value) => void overrides.set(date, value));
  vi.mocked(getDayTargets).mockImplementation(async (_userId, date) =>
    withGymDayOverride(dayCalorieTargets(PROFILE as never, null, date), overrides.get(date) ?? undefined),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const setDay = async (isGymDay: boolean | null, date?: string) =>
  parseToolPayload(await setDayTool({ date, isGymDay }, ctx));

describe('calories_set_day', () => {
  it("takes a skipped session's bonus off today's range and carbs goal", async () => {
    expect(await setDay(false)).toMatchObject({
      date: '2026-12-24',
      remaining: {
        isGymDay: false,
        gymDaySource: 'override',
        dayTarget: 2800,
        dayMin: 2700,
        remainingCalories: 1450,
        macros: { goalCarbsG: 340 },
      },
    });
    expect(setGymDayOverride).toHaveBeenCalledWith(ctx.userId, '2026-12-24', false);
  });

  it('adds the bonus to a rest day trained on', async () => {
    expect(await setDay(true, '2026-12-22')).toMatchObject({
      remaining: { isGymDay: true, dayTarget: 3100, macros: { goalCarbsG: 415 } },
    });
  });

  it('goes back to the schedule on null', async () => {
    await setDay(false);
    expect(await setDay(null)).toMatchObject({
      remaining: { isGymDay: true, gymDaySource: 'schedule', dayTarget: 3100 },
    });
  });

  it('needs isGymDay said outright', () => {
    expect(SetDaySchema.safeParse({ date: '2026-12-24' }).success).toBe(false);
  });
});
