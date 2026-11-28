import { describe, expect, it } from 'vitest';
import { ProfileUpdateSchema } from './profile.schemas';

const ok = (body: unknown) => ProfileUpdateSchema.safeParse(body).success;

describe('ProfileUpdateSchema', () => {
  it('accepts what the profile form sends', () => {
    expect(
      ok({
        age: 36,
        sex: 'male',
        heightCm: 181,
        goalType: 'weight_loss',
        goalWeeklyRateKg: 0.5,
        goalMinCalories: 1600,
        goalMaxCalories: 2100,
        gymDays: [0, 2, 4],
        gymTime: 'evening',
        notes: null,
      }),
    ).toBe(true);
  });

  it.each([
    ['age 500', { age: 500 }],
    ['height 5000', { heightCm: 5000 }],
    // 2.5 used to be stored, and the form's own limit then made Save silently do nothing.
    ['rate 2.5', { goalWeeklyRateKg: 2.5 }],
    ['rate 50', { goalWeeklyRateKg: 50 }],
    ['rate -1', { goalWeeklyRateKg: -1 }],
    ['goal weight 10 kg', { goalTargetWeightKg: 10 }],
    ['a 100,000 kcal ceiling', { goalMaxCalories: 100_000 }],
    ['eight gym days', { gymDays: [0, 1, 2, 3, 4, 5, 6, 0] }],
  ])('refuses %s', (_name, body) => {
    expect(ok(body)).toBe(false);
  });

  // It used to be accepted and silently ignored: timezone lives on the user, not the profile.
  it('refuses an unknown field', () => {
    expect(ok({ timezone: '+2' })).toBe(false);
  });

  it('takes the goal baseline as a pair, and only from a real, non-future day', () => {
    expect(ok({ goalStartDate: '2026-11-01' })).toBe(false);
    expect(ok({ goalStartWeightKg: 90 })).toBe(false);
    expect(ok({ goalStartDate: '2026-11-01', goalStartWeightKg: 90 })).toBe(true);
    expect(ok({ goalStartDate: '2026-02-30', goalStartWeightKg: 90 })).toBe(false);
    expect(ok({ goalStartDate: '2099-01-01', goalStartWeightKg: 90 })).toBe(false);
  });
});
