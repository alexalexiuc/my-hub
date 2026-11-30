import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { isoDateSchema, mondayDateSchema, optionalNumber, pastOrTodayDateSchema } from './common';

const ok = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;

describe('isoDateSchema', () => {
  // These used to pass a shape-only regex and reach Postgres, which answered with a 500.
  it.each(['2026-02-30', '2026-13-01', '2026-00-10', 'garbage', ''])('refuses %j', value => {
    expect(ok(isoDateSchema, value)).toBe(false);
  });

  it('accepts a real date, leap days included', () => {
    expect(ok(isoDateSchema, '2026-11-25')).toBe(true);
    expect(ok(isoDateSchema, '2028-02-29')).toBe(true);
  });
});

describe('pastOrTodayDateSchema', () => {
  it("accepts a past day and refuses one in everyone's future", () => {
    expect(ok(pastOrTodayDateSchema, '2020-01-01')).toBe(true);
    expect(ok(pastOrTodayDateSchema, '2099-01-01')).toBe(false);
  });
});

describe('mondayDateSchema', () => {
  it('accepts a Monday only', () => {
    expect(ok(mondayDateSchema, '2026-11-23')).toBe(true);
    expect(ok(mondayDateSchema, '2026-11-24')).toBe(false);
  });
});

describe('optionalNumber', () => {
  it('lets a blank through and refuses a non-number', () => {
    const schema = optionalNumber('Calories');
    expect(ok(schema, '')).toBe(true);
    expect(ok(schema, 'abc')).toBe(false);
  });

  it('refuses decimals when integer is set, with a message saying so', () => {
    const result = optionalNumber('Calories', { integer: true }).safeParse('100.5');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Calories must be a whole number');
  });

  it('refuses a value above max', () => {
    const result = optionalNumber('Calories', { max: 20_000 }).safeParse('10000000');
    expect(result.error?.issues[0]?.message).toBe("Calories can't be more than 20000");
  });
});
