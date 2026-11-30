import { describe, expect, it } from 'vitest';
import {
  CreateMenuSchema,
  LogDayBodySchema,
  LogWholeDaySchema,
  MenuMealWriteSchema,
  UpdateMenuDetailsSchema,
} from './menu.schemas';

const meals = [{ dayOfWeek: 0, mealType: 'lunch', description: 'Soup' }];

describe('CreateMenuSchema', () => {
  // FR-15: a Tuesday start used to be stored, and every day number then pointed at the wrong date.
  it('needs the week to start on a Monday', () => {
    expect(CreateMenuSchema.safeParse({ weekStart: '2026-11-23', meals }).success).toBe(true);
    expect(CreateMenuSchema.safeParse({ weekStart: '2026-11-24', meals }).success).toBe(false);
  });

  // Blank is accepted here and stored as null by the service (FR-28) — tested there.
  it('caps the title and notes', () => {
    expect(CreateMenuSchema.safeParse({ weekStart: '2026-11-23', meals, title: '   ', notes: '' }).success).toBe(true);
    expect(CreateMenuSchema.safeParse({ weekStart: '2026-11-23', meals, notes: 'x'.repeat(2001) }).success).toBe(false);
  });
});

describe('UpdateMenuDetailsSchema', () => {
  it('accepts a blank title or note, which clears it', () => {
    expect(UpdateMenuDetailsSchema.safeParse({ title: '   ', notes: '' }).success).toBe(true);
  });
});

describe('MenuMealWriteSchema', () => {
  it('refuses a description of only spaces, decimal kcal and absurd calories', () => {
    const meal = { dayOfWeek: 0, mealType: 'lunch', description: 'Soup' };
    expect(MenuMealWriteSchema.safeParse(meal).success).toBe(true);
    expect(MenuMealWriteSchema.safeParse({ ...meal, description: '   ' }).success).toBe(false);
    expect(MenuMealWriteSchema.safeParse({ ...meal, kcal: 321.7 }).success).toBe(false);
    expect(MenuMealWriteSchema.safeParse({ ...meal, kcal: 10_000_000 }).success).toBe(false);
  });
});

describe('log-day bodies', () => {
  it('refuse a day that has not happened yet', () => {
    const slot = { dayOfWeek: 0, mealType: 'lunch', description: 'Soup' };
    expect(LogWholeDaySchema.safeParse({ dayOfWeek: 0, loggedDate: '2099-01-05' }).success).toBe(false);
    expect(LogDayBodySchema.safeParse({ ...slot, loggedDate: '2099-01-05' }).success).toBe(false);
    expect(LogWholeDaySchema.safeParse({ dayOfWeek: 0, loggedDate: '2026-11-23' }).success).toBe(true);
  });
});
