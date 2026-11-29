import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { yyyyMmDdSchema } from './schemas';

describe('yyyyMmDdSchema', () => {
  // Refinements are left out of JSON Schema, so without the regex no tool advertised the format.
  it('advertises the YYYY-MM-DD pattern to the model', () => {
    expect(z.toJSONSchema(yyyyMmDdSchema)).toMatchObject({ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
  });

  it('accepts a real date and refuses one that only has the shape', () => {
    expect(yyyyMmDdSchema.safeParse('2026-02-28').success).toBe(true);
    expect(yyyyMmDdSchema.safeParse('2026-02-30').success).toBe(false);
    expect(yyyyMmDdSchema.safeParse('28/02/2026').success).toBe(false);
  });
});
