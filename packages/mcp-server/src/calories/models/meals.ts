import type { MealLog } from '@my-hub/shared/types';
import { roundTo } from '@my-hub/shared/utils';
import { HandledError } from '../../shared/errors';
import type { MealEntry } from '../types';

export function rowToMealEntry(row: MealLog): MealEntry {
  return {
    mealId: row.mealId ?? '',
    date: row.date,
    mealType: row.mealType,
    description: row.description,
    calories: row.kcal ?? 0,
    proteinG: row.protein,
    carbsG: row.carbs,
    fatG: row.fat,
    notes: row.notes,
    eatenAt: row.loggedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/** One journal entry a `calories_log_meal` call writes. */
export interface MealEntryToLog {
  description: string;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

interface MealNumbers {
  calories?: number | undefined;
  proteinG?: number | undefined;
  carbsG?: number | undefined;
  fatG?: number | undefined;
}

interface MealTotalsInput extends MealNumbers {
  description: string;
  items?: (MealNumbers & { name: string; calories: number })[] | undefined;
}

/** Each number a top-level total may state, and how far it may sit from the items' sum. */
const TOTAL_CHECKS = [
  { field: 'calories', unit: 'kcal', tolerance: 5 },
  { field: 'proteinG', unit: 'g', tolerance: 1 },
  { field: 'carbsG', unit: 'g', tolerance: 1 },
  { field: 'fatG', unit: 'g', tolerance: 1 },
] as const;

function toEntry(description: string, kcal: number, numbers: MealNumbers): MealEntryToLog {
  return {
    description,
    kcal,
    protein: numbers.proteinG ?? null,
    carbs: numbers.carbsG ?? null,
    fat: numbers.fatG ?? null,
  };
}

/**
 * The entries one `calories_log_meal` call writes, and which numbers win. With `items`, each item is
 * an entry and its own numbers are what is stored; top-level totals are optional and, when given,
 * only checked against the items' sums: a total that disagrees, or a macro set only at the top
 * level, is refused rather than silently dropped. Without items, `calories` is required and the
 * meal is one entry.
 *
 * @throws HandledError - When the totals and the items disagree, or no calories were given.
 */
export function resolveMealEntries(input: MealTotalsInput): MealEntryToLog[] {
  const items = input.items ?? [];
  if (items.length === 0) {
    if (input.calories === undefined) throw new HandledError('calories is required when no items are given.');
    return [toEntry(input.description, input.calories, input)];
  }

  for (const { field, unit, tolerance } of TOTAL_CHECKS) {
    const total = input[field];
    if (total === undefined) continue;
    const given = items.filter(item => item[field] !== undefined);
    if (given.length === 0) {
      throw new HandledError(
        `${field} was given for the whole meal but on none of the items, and only item values are stored. ` +
          `Put ${field} on each item instead.`,
      );
    }
    const sum = roundTo(given.reduce((s, item) => s + (item[field] ?? 0), 0));
    if (Math.abs(total - sum) > tolerance) {
      throw new HandledError(
        `${field} (${total}) does not match the items, which add up to ${sum} ${unit}. ` +
          `Each item is logged with its own numbers: fix the items, or leave ${field} out.`,
      );
    }
  }

  return items.map(item => toEntry(item.name, item.calories, item));
}
