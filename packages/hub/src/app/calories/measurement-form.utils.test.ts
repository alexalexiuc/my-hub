import { describe, expect, it } from 'vitest';
import { validateMeasurementForm } from './measurement-form.utils';

const TODAY = '2026-11-25';

describe('validateMeasurementForm', () => {
  it('accepts a plausible reading on a past day', () => {
    expect(validateMeasurementForm({ typeKey: 'weight', value: '82.4', date: '2026-11-20' }, TODAY)).toEqual({});
  });

  it.each([
    ['waist', '-5'],
    ['waist', '0'],
    ['body_fat', '150'],
    ['weight', '-90'],
  ])('rejects %s = %s as out of range', (typeKey, value) => {
    expect(validateMeasurementForm({ typeKey, value, date: TODAY }, TODAY).value).toMatch(/between/);
  });

  it('rejects an empty, impossible or future date', () => {
    const form = { typeKey: 'weight', value: '80' };
    expect(validateMeasurementForm({ ...form, date: '' }, TODAY).date).toBe('Pick a date');
    expect(validateMeasurementForm({ ...form, date: '2026-02-30' }, TODAY).date).toBe('Pick a date');
    expect(validateMeasurementForm({ ...form, date: '2027-01-01' }, TODAY).date).toMatch(/future/);
  });
});
