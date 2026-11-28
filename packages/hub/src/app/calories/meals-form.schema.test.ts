import { describe, expect, it } from 'vitest';
import { MealFormSchema, defaultMealFormValues } from './meals-form.schema';

const form = { ...defaultMealFormValues, description: 'Oats' };
const issueFor = (values: object, field: string) =>
  MealFormSchema.safeParse({ ...form, ...values }).error?.issues.find(i => i.path[0] === field)?.message;

describe('MealFormSchema', () => {
  it('accepts an ordinary entry', () => {
    expect(MealFormSchema.safeParse({ ...form, kcal: '420', protein: '12.5' }).success).toBe(true);
  });

  // 100.5 used to be rounded to 101 on save without a word.
  it('refuses decimal calories with a message, but allows decimal macros', () => {
    expect(issueFor({ kcal: '100.5' }, 'kcal')).toBe('Calories must be a whole number');
    expect(issueFor({ protein: '12.5' }, 'protein')).toBeUndefined();
  });

  it('caps calories, macros, description and notes', () => {
    expect(issueFor({ kcal: '10000000' }, 'kcal')).toMatch(/can't be more than/);
    expect(issueFor({ fat: '5000' }, 'fat')).toMatch(/can't be more than/);
    expect(issueFor({ description: 'x'.repeat(501) }, 'description')).toMatch(/At most 500/);
    expect(issueFor({ notes: 'x'.repeat(2001) }, 'notes')).toMatch(/At most 2000/);
  });

  // Blank calories are saved as the macros' total, which each macro under its own cap can still push past the API's.
  it('refuses macros whose total would pass the kcal cap when calories are blank', () => {
    expect(issueFor({ carbs: '1000', fat: '2000' }, 'kcal')).toMatch(/add up to 22000 kcal/);
    expect(issueFor({ kcal: '900', carbs: '1000', fat: '2000' }, 'kcal')).toBeUndefined();
  });
});
