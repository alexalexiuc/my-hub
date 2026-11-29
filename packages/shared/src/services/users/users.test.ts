/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFutureDateForUser } from './users';

vi.mock('../../db/client', () => ({ db: { query: { users: { findFirst: vi.fn() } } } }));

import { db } from '../../db/client';

const findFirst = () => vi.mocked(db.query.users.findFirst);

describe('isFutureDateForUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    // Monday 20:00 in New York, already Tuesday in UTC+14 (and in Europe).
    vi.setSystemTime(new Date('2026-07-14T00:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('judges a date by the user’s own today', async () => {
    findFirst().mockResolvedValue({ id: 'u', timezone: 'America/New_York' } as any);
    expect(await isFutureDateForUser('u', '2026-07-14')).toBe(true);
    expect(await isFutureDateForUser('u', '2026-07-13')).toBe(false);
  });

  // The server's date used to stand in, and refused a user east of it their own today.
  it('allows any date that is today somewhere when the user has no timezone', async () => {
    findFirst().mockResolvedValue({ id: 'u', timezone: null } as any);
    expect(await isFutureDateForUser('u', '2026-07-14')).toBe(false);
    expect(await isFutureDateForUser('u', '2026-07-15')).toBe(true);
  });

  it('uses a timezone the caller already has instead of looking it up', async () => {
    expect(await isFutureDateForUser('u', '2026-07-14', 'America/New_York')).toBe(true);
    expect(await isFutureDateForUser('u', '2026-07-14', null)).toBe(false);
    expect(findFirst()).not.toHaveBeenCalled();
  });

  it('answers a date every timezone has reached without a lookup', async () => {
    expect(await isFutureDateForUser('u', '2026-07-12')).toBe(false);
    expect(findFirst()).not.toHaveBeenCalled();
  });
});
