import { describe, expect, it, vi } from 'vitest';

// Only the input schemas are under test; the handlers' services are never called.
vi.mock('@my-hub/shared/services', () => ({}));

import { LogMealSchema, UpdateMealSchema } from './meals';
import { LogMeasurementSchema } from './measurement';
import { UpdateProfileSchema } from './profile';
import { SetMenuMealSchema } from './weekly-menu';

describe('calories tool input limits', () => {
  // The same caps the Hub API enforces (CalorieInputLimits), so a value Claude stores can always be
  // saved back by the Hub form.
  it('caps meal calories', () => {
    expect(LogMealSchema.safeParse({ description: 'Pasta', calories: 800 }).success).toBe(true);
    expect(LogMealSchema.safeParse({ description: 'Pasta', calories: 3e9 }).success).toBe(false);
  });

  it('holds meal text and macros to the Hub limits, on log and on update', async () => {
    const { CalorieInputLimits: L } = await import('@my-hub/shared/constants');
    const long = 'x'.repeat(L.descriptionLength + 1);
    expect(LogMealSchema.safeParse({ description: long, calories: 800 }).success).toBe(false);
    expect(LogMealSchema.safeParse({ description: 'Pasta', calories: 800, fatG: 1e9 }).success).toBe(false);
    expect(LogMealSchema.safeParse({ description: 'Pasta', items: [{ name: '  ', calories: 800 }] }).success).toBe(
      false,
    );
    for (const bad of [
      { description: '' },
      { description: long },
      { notes: 'x'.repeat(L.notesLength + 1) },
      { proteinG: L.mealMacroG + 1 },
    ]) {
      expect(UpdateMealSchema.safeParse({ mealId: 'm', ...bad }).success, JSON.stringify(bad).slice(0, 40)).toBe(false);
    }
    expect(UpdateMealSchema.safeParse({ mealId: 'm', description: 'Kebab', fatG: null }).success).toBe(true);
  });

  it('refuses profile values the Hub form would then reject', () => {
    expect(UpdateProfileSchema.safeParse({ age: 36, heightCm: 181, goalWeeklyRateKg: 0.5 }).success).toBe(true);
    for (const bad of [
      { age: 500 },
      { heightCm: 5000 },
      { goalWeeklyRateKg: 0.05 },
      { goalWeeklyRateKg: 2.5 },
      { goalTargetWeightKg: 10 },
      { goalMaxCalories: 100_000 },
      { goalProteinG: 5_000 },
      { gymDayCalorieBonus: 50_000 },
    ]) {
      expect(UpdateProfileSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('takes only real dates', () => {
    expect(UpdateProfileSchema.safeParse({ birthDate: '1990-02-30' }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ birthDate: null, age: 36 }).success).toBe(true);
    expect(UpdateProfileSchema.safeParse({ goalStartDate: '2026-02-30', goalStartWeightKg: 90 }).success).toBe(false);
    expect(LogMeasurementSchema.safeParse({ type: 'weight', value: 80, date: '2026-13-01' }).success).toBe(false);
    expect(LogMeasurementSchema.safeParse({ type: 'weight', value: 80, date: '2026-11-20' }).success).toBe(true);
  });

  it('caps a planned meal’s calories, macros and description', () => {
    const meal = { menuId: 'm', dayOfWeek: 0, mealType: 'lunch', description: 'Soup' };
    expect(SetMenuMealSchema.safeParse({ ...meal, kcal: 600 }).success).toBe(true);
    expect(SetMenuMealSchema.safeParse({ ...meal, kcal: 10_000_000 }).success).toBe(false);
    expect(SetMenuMealSchema.safeParse({ ...meal, protein: 1e9 }).success).toBe(false);
    expect(SetMenuMealSchema.safeParse({ ...meal, description: 'x'.repeat(501) }).success).toBe(false);
  });
});
