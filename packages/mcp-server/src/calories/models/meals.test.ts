import { describe, expect, it } from 'vitest';
import { resolveMealEntries } from './meals';

const PLACINTE = [
  { name: 'Plăcintă cu cartofi', calories: 420, proteinG: 9, carbsG: 50, fatG: 20.1 },
  { name: 'Plăcintă cu brânză', calories: 480, proteinG: 16, carbsG: 45, fatG: 25 },
];

describe('resolveMealEntries', () => {
  it('logs a meal without items as one entry with its top-level numbers', () => {
    expect(resolveMealEntries({ description: 'Snickers 50 g', calories: 245, carbsG: 30 })).toEqual([
      { description: 'Snickers 50 g', kcal: 245, protein: null, carbs: 30, fat: null },
    ]);
  });

  it('needs calories when there are no items', () => {
    expect(() => resolveMealEntries({ description: 'Kebab' })).toThrow(/calories is required/);
  });

  it('stores each item with its own numbers, and needs no top-level totals', () => {
    const entries = resolveMealEntries({ description: 'Plăcinte', items: PLACINTE });
    expect(entries.map(e => [e.description, e.kcal, e.fat])).toEqual([
      ['Plăcintă cu cartofi', 420, 20.1],
      ['Plăcintă cu brânză', 480, 25],
    ]);
  });

  it('accepts totals that match the items, within the tolerance', () => {
    expect(resolveMealEntries({ description: 'Plăcinte', items: PLACINTE, calories: 903, fatG: 45.5 })).toHaveLength(2);
  });

  it('refuses totals that disagree with the items, instead of dropping them', () => {
    expect(() => resolveMealEntries({ description: 'Plăcinte', items: PLACINTE, calories: 1000 })).toThrow(
      /calories \(1000\) does not match the items, which add up to 900 kcal/,
    );
    expect(() => resolveMealEntries({ description: 'Plăcinte', items: PLACINTE, proteinG: 40 })).toThrow(
      /proteinG \(40\) does not match the items, which add up to 25 g/,
    );
  });

  it('refuses a macro given only at the top level, which no entry would store', () => {
    const items = [{ name: 'Kebab', calories: 700 }];
    expect(() => resolveMealEntries({ description: 'Kebab', items, proteinG: 35 })).toThrow(
      /proteinG was given for the whole meal but on none of the items/,
    );
  });
});
