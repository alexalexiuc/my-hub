/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteAllUserMeasurements,
  deleteMeasurement,
  getLatestMeasurementsPerType,
  logMeasurement,
  logMeasurementsBatch,
  updateMeasurement,
} from './measurements';

vi.mock('../../db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn() },
}));

vi.mock('../calories/day-targets', () => ({ freezeDayTargets: vi.fn().mockResolvedValue(0) }));
vi.mock('../users/users', () => ({ isFutureDateForUser: vi.fn().mockResolvedValue(false) }));

import { db } from '../../db/client.js';
import { freezeDayTargets } from '../calories/day-targets';
import { isFutureDateForUser } from '../users/users';

const ROW = {
  id: 7,
  userId: 'user-1',
  typeKey: 'weight',
  value: 77.5,
  date: '2026-08-01',
  notes: null,
  entrySource: 'hub',
  createdAt: new Date(),
};

/** Captures what reaches Drizzle's `.set()` — see the equivalent note in meals.test.ts. */
function mockUpdate(rows: unknown[]) {
  const set = vi.fn().mockReturnThis();
  vi.mocked(db).update.mockReturnValueOnce({
    set,
    where: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
  return set;
}

describe('updateMeasurement', () => {
  beforeEach(() => vi.clearAllMocks());

  it('drops undefined fields and keeps an explicit null', async () => {
    const set = mockUpdate([{ ...ROW, notes: null }]);

    await updateMeasurement(7, 'user-1', { typeKey: 'weight', value: 76, date: undefined, notes: null });

    expect(set).toHaveBeenCalledWith({ typeKey: 'weight', value: 76, notes: null });
  });

  it('returns null when the row belongs to someone else', async () => {
    mockUpdate([]);

    expect(await updateMeasurement(7, 'other-user', { typeKey: 'weight', value: 76 })).toBeNull();
  });

  // Matches the meal PATCH: routes reject an empty patch before it reaches the service, so the
  // service never has to invent a meaning for "change nothing".
  it('sends whatever survives filtering, without a fallback read', async () => {
    const set = mockUpdate([ROW]);

    await updateMeasurement(7, 'user-1', { notes: 'after the gym' });

    expect(set).toHaveBeenCalledWith({ notes: 'after the gym' });
    expect(vi.mocked(db).select).not.toHaveBeenCalled();
  });

  // Like a new entry, so float noise from an edit (77.1 + 0.2) isn't stored or shown.
  it('rounds an edited value the way a logged one is rounded', async () => {
    const set = mockUpdate([{ ...ROW, value: 77.1 + 0.2 }]);

    const row = await updateMeasurement(7, 'user-1', { typeKey: 'weight', value: 77.1 + 0.2 });

    expect(set).toHaveBeenCalledWith({ typeKey: 'weight', value: 77.3 });
    expect(row?.value).toBe(77.3);
  });
});

describe('measurement validation', () => {
  beforeEach(() => vi.clearAllMocks());

  // The date column is text: 'garbage' sorted after every real date and became the latest
  // weigh-in, and a weight of -90 then set every calorie target.
  it.each([
    [{ value: -90 }, /between 20 and 400 kg/],
    [{ typeKey: 'body_fat', value: 150 }, /between 1 and 75 %/],
    [{ date: 'garbage' }, /not a real date/],
    [{ date: '' }, /not a real date/],
    [{ date: '2026-02-30' }, /not a real date/],
    [{ date: '2999-01-01' }, /future/],
  ])('refuses %o without writing', async (override, message) => {
    await expect(logMeasurement({ ...ROW, ...override } as any)).rejects.toThrow(message);
    await expect(logMeasurementsBatch('user-1', [{ ...ROW, ...override } as any], 'automation')).rejects.toThrow(
      message,
    );
    expect(vi.mocked(db).insert).not.toHaveBeenCalled();
    expect(freezeDayTargets).not.toHaveBeenCalled();
  });

  // Judged by the user's own today: at 20:00 on Monday in New York it is already Tuesday in
  // UTC+14, and that bound let Tuesday's weigh-in through.
  it('refuses a date that is still in the future for the user', async () => {
    vi.mocked(isFutureDateForUser).mockResolvedValueOnce(true);
    await expect(logMeasurement({ ...ROW, date: '2026-07-14' } as any)).rejects.toThrow(/future/);
    expect(isFutureDateForUser).toHaveBeenCalledWith(ROW.userId, '2026-07-14', undefined);
    expect(vi.mocked(db).insert).not.toHaveBeenCalled();
  });

  it('uses the timezone the caller passes, so the user is not looked up again', async () => {
    vi.mocked(isFutureDateForUser).mockResolvedValueOnce(true);
    await expect(logMeasurement({ ...ROW, date: '2026-07-14' } as any, { timezone: '-5' })).rejects.toThrow(/future/);
    expect(isFutureDateForUser).toHaveBeenCalledWith(ROW.userId, '2026-07-14', '-5');
  });

  it("judges a patched value against the stored row's type when the patch has none", async () => {
    vi.mocked(db).select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ typeKey: 'waist' }]),
    } as any);

    await expect(updateMeasurement(7, 'user-1', { value: 0 })).rejects.toThrow(/Waist must be between/);
    expect(vi.mocked(db).update).not.toHaveBeenCalled();
  });

  it("judges a patched type against the stored row's value when the patch has none", async () => {
    vi.mocked(db).select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ typeKey: 'steps', value: 8000 }]),
    } as any);

    await expect(updateMeasurement(7, 'user-1', { typeKey: 'weight' })).rejects.toThrow(/Weight must be between/);
    expect(vi.mocked(db).update).not.toHaveBeenCalled();
  });
});

describe('logMeasurement', () => {
  beforeEach(() => vi.clearAllMocks());

  // Rounded to 4 decimals, which is about taming float drift from the `real` column rather than
  // limiting how precisely a user may weigh themselves.
  it('rounds the value on the way in and on the way out', async () => {
    const values = vi.fn().mockReturnThis();
    vi.mocked(db).insert.mockReturnValueOnce({
      values,
      returning: vi.fn().mockResolvedValue([{ ...ROW, value: 77.12345678 }]),
    } as any);

    const result = await logMeasurement({ ...ROW, value: 77.12345678 } as any);

    expect(values).toHaveBeenCalledWith(expect.objectContaining({ value: 77.1235 }));
    expect(result.value).toBe(77.1235);
  });

  it('leaves a value that already fits within four decimals untouched', async () => {
    const values = vi.fn().mockReturnThis();
    vi.mocked(db).insert.mockReturnValueOnce({
      values,
      returning: vi.fn().mockResolvedValue([{ ...ROW, value: 77.5 }]),
    } as any);

    await logMeasurement({ ...ROW, value: 77.5 } as any);

    expect(values).toHaveBeenCalledWith(expect.objectContaining({ value: 77.5 }));
  });

  it('freezes past calorie ranges before a weigh-in, and not for other measurements', async () => {
    const insertReturning = (row: unknown) =>
      ({ values: vi.fn().mockReturnThis(), returning: vi.fn().mockResolvedValue([row]) }) as any;
    vi.mocked(db).insert.mockReturnValueOnce(insertReturning(ROW));
    await logMeasurement(ROW as any);
    expect(freezeDayTargets).toHaveBeenCalledWith('user-1');

    vi.mocked(freezeDayTargets).mockClear();
    vi.mocked(db).insert.mockReturnValueOnce(insertReturning({ ...ROW, typeKey: 'waist' }));
    await logMeasurement({ ...ROW, typeKey: 'waist' } as any);
    expect(freezeDayTargets).not.toHaveBeenCalled();
  });

  it('throws rather than returning nothing when the insert reports no row', async () => {
    vi.mocked(db).insert.mockReturnValueOnce({
      values: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([]),
    } as any);

    await expect(logMeasurement({ ...ROW } as any)).rejects.toThrow(/did not return a row/i);
  });
});

describe('getLatestMeasurementsPerType', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps only the newest entry per type and attaches its label and unit', async () => {
    // The query orders newest first, so the first row of each type is the one to keep.
    const rows = [
      { ...ROW, id: 3, typeKey: 'weight', value: 74.2, date: '2026-08-02' },
      { ...ROW, id: 2, typeKey: 'waist', value: 84, date: '2026-08-01' },
      { ...ROW, id: 1, typeKey: 'weight', value: 77.5, date: '2026-07-30' },
    ];
    vi.mocked(db).select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockResolvedValue(rows),
    } as any);

    const latest = await getLatestMeasurementsPerType('user-1');

    expect(latest).toHaveLength(2);
    expect(latest.map(m => m.id)).toEqual([3, 2]);
    expect(latest[0]).toMatchObject({ typeKey: 'weight', value: 74.2, typeLabel: 'Weight', typeUnit: 'kg' });
  });
});

describe('deleteMeasurement', () => {
  beforeEach(() => vi.clearAllMocks());

  function mockDelete(rows: unknown[]) {
    vi.mocked(db).delete.mockReturnValueOnce({
      where: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue(rows),
    } as any);
  }

  it('returns the deleted row, or null when it was not the user’s to delete', async () => {
    mockDelete([ROW]);
    expect(await deleteMeasurement(7, 'user-1')).toEqual(ROW);

    mockDelete([]);
    expect(await deleteMeasurement(7, 'other-user')).toBeNull();
  });

  it('counts the rows removed for a full wipe', async () => {
    mockDelete([{ id: 1 }, { id: 2 }]);
    expect(await deleteAllUserMeasurements('user-1')).toBe(2);
  });
});
