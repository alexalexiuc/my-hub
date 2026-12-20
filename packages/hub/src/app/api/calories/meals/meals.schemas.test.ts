import { describe, expect, it } from 'vitest';
import { CALORIES_MAX_RANGE_DAYS } from '@my-hub/shared/constants';
import { shiftDateStr } from '@my-hub/shared/utils';
import { MEAL_LIST_MAX_LIMIT, MealCreateSchema, MealQuerySchema, MealUpdateSchema } from './meals.schemas';

const meal = { description: 'Oats', mealType: 'breakfast', date: '2026-11-20' };

describe('MealCreateSchema', () => {
  it('accepts an ordinary meal', () => {
    expect(MealCreateSchema.safeParse({ ...meal, kcal: 420, protein: 12.5 }).success).toBe(true);
  });

  it.each([
    // 3e9 overflowed the integer column and came back as a 500.
    ['kcal over the cap', { kcal: 3e9 }],
    ['ten million kcal', { kcal: 10_000_000 }],
    ['decimal kcal', { kcal: 100.5 }],
    ['negative kcal', { kcal: -1 }],
    ['an absurd macro', { protein: 5_000 }],
    ['a 20,000-character description', { description: 'x'.repeat(20_000) }],
    ['a description of spaces', { description: '   ' }],
    ['an impossible date', { date: '2026-02-30' }],
    ['a future date', { date: '2099-01-01' }],
  ])('refuses %s', (_name, override) => {
    expect(MealCreateSchema.safeParse({ ...meal, ...override }).success).toBe(false);
  });
});

describe('MealUpdateSchema', () => {
  it('lets a field be cleared with null but keeps the caps', () => {
    expect(MealUpdateSchema.safeParse({ kcal: null }).success).toBe(true);
    expect(MealUpdateSchema.safeParse({ kcal: 3e9 }).success).toBe(false);
  });
});

describe('MealQuerySchema', () => {
  it('accepts one day, a quarter-long range and the largest list', () => {
    expect(MealQuerySchema.safeParse({ date: '2026-11-20', limit: '100' }).success).toBe(true);
    const longest = { dateFrom: '2026-01-01', dateTo: shiftDateStr('2026-01-01', CALORIES_MAX_RANGE_DAYS - 1) };
    expect(MealQuerySchema.safeParse(longest).success).toBe(true);
    expect(MealQuerySchema.safeParse({ limit: String(MEAL_LIST_MAX_LIMIT) }).success).toBe(true);
  });

  // Uncapped, a typo could pull the whole meal history in one request.
  it.each([
    ['a list over the cap', { limit: String(MEAL_LIST_MAX_LIMIT + 1) }],
    ['a range over the cap', { dateFrom: '2026-01-01', dateTo: shiftDateStr('2026-01-01', CALORIES_MAX_RANGE_DAYS) }],
    ['a range that ends before it starts', { dateFrom: '2026-02-01', dateTo: '2026-01-31' }],
  ])('refuses %s', (_name, query) => {
    expect(MealQuerySchema.safeParse(query).success).toBe(false);
  });
});
