/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalorieProfileError, deleteCalorieProfile, getCalorieProfile, upsertCalorieProfile } from './profile';

vi.mock('../../db/client.js', () => ({
  db: {
    query: { calorieProfiles: { findFirst: vi.fn() }, users: { findFirst: vi.fn().mockResolvedValue(undefined) } },
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

// Freezing past days is day-targets' own concern (and test); the weight query stays real, on the mocked db.
vi.mock('./day-targets', async importOriginal => ({
  ...(await importOriginal<typeof import('./day-targets')>()),
  freezeDayTargets: vi.fn().mockResolvedValue(0),
}));

import { db } from '../../db/client.js';
import { freezeDayTargets } from './day-targets';

// `vi.mocked` only re-types the top level, and `db.query.calorieProfiles.findFirst` keeps its real
// Drizzle signature — which has no `mockResolvedValueOnce`. Alias the mock once, typed as one.
const findFirst = db.query.calorieProfiles.findFirst as unknown as ReturnType<typeof vi.fn>;

const findUser = db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>;

const PROFILE = { id: 1, userId: 'user-1', age: 34, sex: 'male', heightCm: 178 };

function mockUpdate(rows: unknown[]) {
  const set = vi.fn().mockReturnThis();
  vi.mocked(db).update.mockReturnValueOnce({
    set,
    where: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
  return set;
}

function mockInsert(rows: unknown[]) {
  const values = vi.fn().mockReturnThis();
  vi.mocked(db).insert.mockReturnValueOnce({
    values,
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
  return values;
}

/** The `weight` lookup behind the goal baseline: one row, or none if never weighed. */
function mockLatestWeight(rows: { value: number }[]) {
  vi.mocked(db).select.mockReturnValueOnce({
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(rows),
  } as any);
}

function mockDelete(rows: unknown[]) {
  vi.mocked(db).delete.mockReturnValueOnce({
    where: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
}

describe('birth date', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date('2026-06-15T12:00:00Z') });
  });
  afterEach(() => vi.useRealTimers());

  const BORN = { ...PROFILE, age: null, birthDate: '1990-06-15' };

  it('reads the age from the birth date', async () => {
    findFirst.mockResolvedValueOnce(BORN);
    expect((await getCalorieProfile('user-1'))?.age).toBe(36);
    findFirst.mockResolvedValueOnce({ ...PROFILE, birthDate: null });
    expect((await getCalorieProfile('user-1'))?.age).toBe(34);
  });

  it("goes up at the user's own midnight, on reads and on saves", async () => {
    vi.setSystemTime(new Date('2026-06-14T21:30:00Z'));
    for (const [timezone, age] of [
      ['Europe/Chisinau', 36], // 00:30 on the birthday
      ['Europe/London', 35], // 22:30 the day before
    ] as const) {
      findUser.mockResolvedValueOnce({ timezone });
      findFirst.mockResolvedValueOnce(BORN);
      expect((await getCalorieProfile('user-1'))?.age, timezone).toBe(age);

      findUser.mockResolvedValueOnce({ timezone });
      findFirst.mockResolvedValueOnce(BORN);
      mockUpdate([BORN]);
      expect((await upsertCalorieProfile('user-1', { notes: 'x' })).age, timezone).toBe(age);
    }
  });

  it('drops the fixed age when a birth date is saved', async () => {
    findFirst.mockResolvedValueOnce(PROFILE);
    const set = mockUpdate([BORN]);
    const result = await upsertCalorieProfile('user-1', { birthDate: '1990-06-15' });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ birthDate: '1990-06-15', age: null }));
    expect(result.age).toBe(36);
  });

  // Claude reads the age and sends it back with a new goal: refusing that lost the goal.
  it('takes the age the birth date gives, without storing it', async () => {
    findFirst.mockResolvedValueOnce(BORN);
    const set = mockUpdate([BORN]);
    await upsertCalorieProfile('user-1', { age: 36, heightCm: 180 });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ heightCm: 180, age: null }));
  });

  it('refuses a different age next to a birth date, and an impossible birth date, before writing', async () => {
    findFirst.mockResolvedValueOnce(BORN);
    await expect(upsertCalorieProfile('user-1', { age: 40 })).rejects.toThrow(CalorieProfileError);
    findFirst.mockResolvedValueOnce(PROFILE);
    await expect(upsertCalorieProfile('user-1', { birthDate: '2020-01-01' })).rejects.toThrow(/between 13 and 120/);
    expect(db.update).not.toHaveBeenCalled();
    expect(freezeDayTargets).not.toHaveBeenCalled();
  });

  it('goes back to a fixed age when the birth date is cleared, and leaves the age alone otherwise', async () => {
    findFirst.mockResolvedValueOnce(BORN);
    const set = mockUpdate([PROFILE]);
    await upsertCalorieProfile('user-1', { birthDate: null, age: 34 });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ birthDate: null, age: 34 }));

    // The Hub form sends a blank birth date as null: a profile that only has an age keeps it.
    findFirst.mockResolvedValueOnce(PROFILE);
    const blank = mockUpdate([PROFILE]);
    await upsertCalorieProfile('user-1', { birthDate: null });
    expect(blank.mock.calls[0]![0]).not.toHaveProperty('age');
  });
});

describe('upsertCalorieProfile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('updates in place when a profile already exists', async () => {
    findFirst.mockResolvedValueOnce(PROFILE as any);
    const set = mockUpdate([{ ...PROFILE, age: 35 }]);

    const result = await upsertCalorieProfile('user-1', { age: 35 });

    expect(result.age).toBe(35);
    expect(vi.mocked(db).insert).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ age: 35, updatedAt: expect.any(Date) }));
  });

  // [0, 0, 0] used to be stored as three Mondays; every caller (Hub, MCP) goes through here.
  it('stores each gym day once, in week order, and still clears with null', async () => {
    findFirst.mockResolvedValueOnce(PROFILE as any);
    const set = mockUpdate([PROFILE]);
    await upsertCalorieProfile('user-1', { gymDays: [4, 0, 0, 2, 4] });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ gymDays: [0, 2, 4] }));

    findFirst.mockResolvedValueOnce(PROFILE as any);
    const cleared = mockUpdate([PROFILE]);
    await upsertCalorieProfile('user-1', { gymDays: null });
    expect(cleared).toHaveBeenCalledWith(expect.objectContaining({ gymDays: null }));
  });

  it('inserts a first profile when none exists, stamping the owner', async () => {
    findFirst.mockResolvedValueOnce(undefined);
    const values = mockInsert([PROFILE]);

    await upsertCalorieProfile('user-1', { age: 34 });

    expect(values).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', age: 34 }));
    expect(vi.mocked(db).update).not.toHaveBeenCalled();
  });

  it('throws rather than returning nothing when the write reports no row', async () => {
    findFirst.mockResolvedValueOnce(PROFILE as any);
    mockUpdate([]);

    await expect(upsertCalorieProfile('user-1', { age: 35 })).rejects.toThrow(/did not return a row/i);
  });
});

/**
 * The baseline is what keeps a goal cumulative: the projection runs from it rather than from each
 * week's first weigh-in. It must therefore move only on purpose — a baseline that re-stamped on
 * every save would reproduce the silent weekly rebase it exists to replace.
 */
describe('upsertCalorieProfile — goal baseline', () => {
  const today = new Date().toISOString().slice(0, 10);
  const GOALLESS = { ...PROFILE, goalType: null, goalWeeklyRateKg: null, goalStartDate: null, goalStartWeightKg: null };
  const ON_GOAL = {
    ...PROFILE,
    goalType: 'weight_loss',
    goalWeeklyRateKg: 1,
    goalStartDate: '2026-09-01',
    goalStartWeightKg: 98,
  };

  beforeEach(() => vi.clearAllMocks());

  it('stamps today and the latest weight when a goal is first set', async () => {
    findFirst.mockResolvedValueOnce(GOALLESS as any);
    mockLatestWeight([{ value: 96.3 }]);
    const set = mockUpdate([ON_GOAL]);

    await upsertCalorieProfile('user-1', { goalType: 'weight_loss', goalWeeklyRateKg: 1 });

    expect(set).toHaveBeenCalledWith(expect.objectContaining({ goalStartDate: today, goalStartWeightKg: 96.3 }));
  });

  it('re-stamps when the goal rate changes, because that starts a new run', async () => {
    findFirst.mockResolvedValueOnce(ON_GOAL as any);
    mockLatestWeight([{ value: 94 }]);
    const set = mockUpdate([ON_GOAL]);

    await upsertCalorieProfile('user-1', { goalWeeklyRateKg: 0.5 });

    expect(set).toHaveBeenCalledWith(expect.objectContaining({ goalStartDate: today, goalStartWeightKg: 94 }));
  });

  it('leaves an established baseline alone when the goal itself did not change', async () => {
    findFirst.mockResolvedValueOnce(ON_GOAL as any);
    const set = mockUpdate([ON_GOAL]);

    await upsertCalorieProfile('user-1', { age: 35, goalWeeklyRateKg: 1 });

    expect(vi.mocked(db).select).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(expect.not.objectContaining({ goalStartDate: expect.anything() }));
  });

  it('adopts an explicit baseline rather than overwriting it with today', async () => {
    findFirst.mockResolvedValueOnce(ON_GOAL as any);
    const set = mockUpdate([ON_GOAL]);

    await upsertCalorieProfile('user-1', { goalStartDate: '2026-08-01', goalStartWeightKg: 99 });

    expect(vi.mocked(db).select).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ goalStartDate: '2026-08-01', goalStartWeightKg: 99 }));
  });

  it('backfills a baseline for a goal that predates the column', async () => {
    findFirst.mockResolvedValueOnce({ ...ON_GOAL, goalStartDate: null, goalStartWeightKg: null } as any);
    mockLatestWeight([{ value: 95 }]);
    const set = mockUpdate([ON_GOAL]);

    await upsertCalorieProfile('user-1', { age: 35 });

    expect(set).toHaveBeenCalledWith(expect.objectContaining({ goalStartDate: today, goalStartWeightKg: 95 }));
  });

  it('stamps nothing when there is no weigh-in to anchor to', async () => {
    findFirst.mockResolvedValueOnce(GOALLESS as any);
    mockLatestWeight([]);
    const set = mockUpdate([GOALLESS]);

    await upsertCalorieProfile('user-1', { goalType: 'weight_loss', goalWeeklyRateKg: 1 });

    expect(set).toHaveBeenCalledWith(expect.not.objectContaining({ goalStartDate: expect.anything() }));
  });

  it('waits for the rate before anchoring a loss goal', async () => {
    findFirst.mockResolvedValueOnce(GOALLESS as any);
    const set = mockUpdate([GOALLESS]);

    await upsertCalorieProfile('user-1', { goalType: 'weight_loss' });

    // A line that cannot be drawn yet should not fix its starting point.
    expect(vi.mocked(db).select).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(expect.not.objectContaining({ goalStartDate: expect.anything() }));
  });

  it('anchors a maintain goal, which needs no rate', async () => {
    findFirst.mockResolvedValueOnce(GOALLESS as any);
    mockLatestWeight([{ value: 96 }]);
    const set = mockUpdate([GOALLESS]);

    await upsertCalorieProfile('user-1', { goalType: 'maintain' });

    expect(set).toHaveBeenCalledWith(expect.objectContaining({ goalStartDate: today, goalStartWeightKg: 96 }));
  });

  it('does not anchor a profile with no goal at all', async () => {
    findFirst.mockResolvedValueOnce(GOALLESS as any);
    const set = mockUpdate([GOALLESS]);

    await upsertCalorieProfile('user-1', { age: 35 });

    expect(vi.mocked(db).select).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(expect.not.objectContaining({ goalStartDate: expect.anything() }));
  });
});

describe('deleteCalorieProfile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reports whether anything was deleted', async () => {
    mockDelete([{ id: 1 }]);
    expect(await deleteCalorieProfile('user-1')).toBe(true);

    mockDelete([]);
    expect(await deleteCalorieProfile('user-1')).toBe(false);
  });
});

describe('upsertCalorieProfile calorie range', () => {
  beforeEach(() => vi.clearAllMocks());

  it('refuses a minimum above the maximum sent in the same update', async () => {
    findFirst.mockResolvedValueOnce(PROFILE);
    await expect(upsertCalorieProfile('user-1', { goalMinCalories: 2200, goalMaxCalories: 1800 })).rejects.toThrow(
      CalorieProfileError,
    );
    expect(db.update).not.toHaveBeenCalled();
  });

  it('checks a lone minimum against the saved maximum', async () => {
    findFirst.mockResolvedValueOnce({ ...PROFILE, goalMaxCalories: 1800 });
    await expect(upsertCalorieProfile('user-1', { goalMinCalories: 2000 })).rejects.toThrow(
      "Minimum calories (2000) can't be above the maximum (1800)",
    );
  });

  it('accepts an unrelated edit to a profile saved with min above max', async () => {
    findFirst.mockResolvedValueOnce({ ...PROFILE, goalMinCalories: 2200, goalMaxCalories: 1800 });
    mockUpdate([PROFILE]);
    await expect(upsertCalorieProfile('user-1', { notes: 'new notes' })).resolves.toEqual(PROFILE);
  });

  it('freezes past days before writing, so they keep the range they had', async () => {
    findFirst.mockResolvedValueOnce(PROFILE);
    mockUpdate([PROFILE]);
    await upsertCalorieProfile('user-1', { goalMaxCalories: 2100 });
    expect(vi.mocked(freezeDayTargets).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(db).update.mock.invocationCallOrder[0]!,
    );
  });

  it('lets a cleared maximum through whatever the minimum', async () => {
    findFirst.mockResolvedValueOnce({ ...PROFILE, goalMinCalories: 2000, goalMaxCalories: 2500 });
    mockUpdate([PROFILE]);
    await expect(upsertCalorieProfile('user-1', { goalMaxCalories: null })).resolves.toEqual(PROFILE);
  });
});
