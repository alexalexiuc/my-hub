import { describe, expect, it } from 'vitest';
import { MealCreateSchema, MealUpdateSchema } from './meals.schemas';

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
