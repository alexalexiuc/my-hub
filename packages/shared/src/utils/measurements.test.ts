import { describe, expect, it } from 'vitest';
import { measurementValueError } from './measurements';

describe('measurementValueError', () => {
  it('accepts a plausible reading and names the range for an implausible one', () => {
    expect(measurementValueError('weight', 82.4)).toBeNull();
    expect(measurementValueError('weight', -90)).toBe('Weight must be between 20 and 400 kg');
    expect(measurementValueError('body_fat', 150)).toBe('Body fat must be between 1 and 75 %');
    expect(measurementValueError('waist', Number.NaN)).toMatch(/Waist/);
  });

  it('has no opinion on an unknown type', () => {
    expect(measurementValueError('nope', -1)).toBeNull();
  });
});
