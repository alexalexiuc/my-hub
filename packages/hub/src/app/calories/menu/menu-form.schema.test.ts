import { describe, expect, it } from 'vitest';
import { MenuMealFormSchema, existingMenuMealFormValues, menuMealFormToBody, sanitizeAmount } from './menu-form.schema';

const meal = {
  mealType: 'lunch' as const,
  description: 'Chicken salad',
  ingredients: ['200g chicken breast'],
  kcal: 520,
  protein: 45,
  carbs: null,
  fat: 18,
};

describe('existingMenuMealFormValues', () => {
  // Editing used to start with the dish name blank, so fixing only the calories meant retyping it.
  it('prefills the description along with every other field', () => {
    expect(existingMenuMealFormValues(meal)).toMatchObject({ description: 'Chicken salad', kcal: '520', carbs: '' });
  });
});

describe('MenuMealFormSchema', () => {
  // 321.7 used to be rounded to 322 on save without a word.
  it('refuses decimal calories rather than rounding them', () => {
    const values = { ...existingMenuMealFormValues(meal), kcal: '321.7' };
    expect(MenuMealFormSchema.safeParse(values).error?.issues[0]?.message).toBe('Calories must be a whole number');
  });

  // 0 g fat is a real plan (a fruit bowl); only a 0 kcal plan is a slot left unfilled.
  it('accepts 0 g of a macro but not 0 kcal', () => {
    const values = existingMenuMealFormValues(meal);
    expect(MenuMealFormSchema.safeParse({ ...values, fat: '0' }).success).toBe(true);
    expect(MenuMealFormSchema.safeParse({ ...values, kcal: '0' }).success).toBe(false);
  });

  it('sends whole calories through unchanged', () => {
    expect(menuMealFormToBody(existingMenuMealFormValues(meal)).kcal).toBe(520);
  });
});

describe('sanitizeAmount', () => {
  it('keeps the digits and the first decimal point of a gram amount', () => {
    expect(sanitizeAmount('protein', '32.5.1')).toBe('32.51');
    expect(sanitizeAmount('fat', '1a2b')).toBe('12');
    expect(sanitizeAmount('carbs', '.5')).toBe('.5');
  });

  it('keeps whole calories only', () => {
    expect(sanitizeAmount('kcal', '450.5')).toBe('4505');
    expect(sanitizeAmount('kcal', '1,200 kcal')).toBe('1200');
  });
});
