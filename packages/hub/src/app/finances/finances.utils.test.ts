import { describe, expect, it } from 'vitest';
import {
  formatFxRateLabel,
  formatTransferRate,
  sortBudgets,
  sortBySpentDesc,
  sortTransactionsByDateDesc,
  currentMonthString,
  normalizeYearMonth,
  getCategoryFallbackLetter,
  computePlannedExpenses,
} from './finances.utils';
import { CreateBudgetSchema } from './finances-form.schema';
import type { BudgetInfo } from '@/app/api/finances/budget/budget.schema';
import type { CategoryRow } from '@/app/api/finances/categories/route';

function makeCategoryRow(overrides: Partial<CategoryRow> & { id: number }): CategoryRow {
  return {
    name: 'Category',
    icon: null,
    color: null,
    notes: null,
    monthlyTarget: null,
    includeInSpendingBudget: true,
    spent: 0,
    groupId: null,
    sortOrder: 0,
    ...overrides,
  };
}

function makeBudget(overrides: Partial<BudgetInfo> & { id: number; name: string }): BudgetInfo {
  return {
    defaultCurrency: 'EUR',
    amountsHidden: false,
    createdByUserId: 'user-1',
    isOwner: true,
    isActive: false,
    ...overrides,
  };
}

describe('sortBudgets', () => {
  it('places the active budget first', () => {
    const budgets = [
      makeBudget({ id: 1, name: 'Alpha', isActive: false }),
      makeBudget({ id: 2, name: 'Beta', isActive: true }),
    ];
    const result = sortBudgets(budgets);
    expect(result[0]!.id).toBe(2);
  });

  it('sorts remaining budgets alphabetically by name', () => {
    const budgets = [
      makeBudget({ id: 1, name: 'Zebra', isActive: false }),
      makeBudget({ id: 2, name: 'Alpha', isActive: false }),
      makeBudget({ id: 3, name: 'Mango', isActive: false }),
    ];
    const result = sortBudgets(budgets);
    expect(result.map(b => b.name)).toEqual(['Alpha', 'Mango', 'Zebra']);
  });

  it('returns active first then remaining sorted alphabetically', () => {
    const budgets = [
      makeBudget({ id: 1, name: 'Zebra', isActive: false }),
      makeBudget({ id: 2, name: 'Alpha', isActive: false }),
      makeBudget({ id: 3, name: 'Middle', isActive: true }),
    ];
    const result = sortBudgets(budgets);
    expect(result[0]!.name).toBe('Middle');
    expect(result.slice(1).map(b => b.name)).toEqual(['Alpha', 'Zebra']);
  });

  it('does not mutate the original array', () => {
    const budgets = [
      makeBudget({ id: 1, name: 'B', isActive: true }),
      makeBudget({ id: 2, name: 'A', isActive: false }),
    ];
    const original = [...budgets];
    sortBudgets(budgets);
    expect(budgets).toEqual(original);
  });

  it('returns empty array for empty input', () => {
    expect(sortBudgets([])).toEqual([]);
  });
});

describe('CreateBudgetSchema', () => {
  it('accepts a valid budget name and currency', () => {
    const result = CreateBudgetSchema.safeParse({ name: 'Household', defaultCurrency: 'EUR' });
    expect(result.success).toBe(true);
  });

  it('rejects an empty name', () => {
    const result = CreateBudgetSchema.safeParse({ name: '', defaultCurrency: 'EUR' });
    expect(result.success).toBe(false);
  });

  it('rejects a whitespace-only name', () => {
    const result = CreateBudgetSchema.safeParse({ name: '   ', defaultCurrency: 'EUR' });
    expect(result.success).toBe(false);
  });

  it('rejects an empty currency', () => {
    const result = CreateBudgetSchema.safeParse({ name: 'Household', defaultCurrency: '' });
    expect(result.success).toBe(false);
  });

  it('trims whitespace from name before validation', () => {
    const result = CreateBudgetSchema.safeParse({ name: '  My Budget  ', defaultCurrency: 'USD' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe('My Budget');
    }
  });
});

describe('sortBySpentDesc', () => {
  it('sorts rows by spent descending', () => {
    const rows = [
      { id: 1, spent: 30 },
      { id: 2, spent: 120 },
      { id: 3, spent: 45 },
    ];
    expect(sortBySpentDesc(rows).map(row => row.id)).toEqual([2, 3, 1]);
  });

  it('does not mutate the original array', () => {
    const rows = [
      { id: 1, spent: 30 },
      { id: 2, spent: 120 },
    ];
    const original = [...rows];
    sortBySpentDesc(rows);
    expect(rows).toEqual(original);
  });
});

describe('sortTransactionsByDateDesc', () => {
  it('sorts by date desc then id desc', () => {
    const rows = [
      { id: 1, date: '2026-05-10' },
      { id: 3, date: '2026-05-11' },
      { id: 2, date: '2026-05-11' },
    ];
    expect(sortTransactionsByDateDesc(rows).map(row => row.id)).toEqual([3, 2, 1]);
  });

  it('does not mutate the original array', () => {
    const rows = [
      { id: 1, date: '2026-05-10' },
      { id: 2, date: '2026-05-11' },
    ];
    const original = [...rows];
    sortTransactionsByDateDesc(rows);
    expect(rows).toEqual(original);
  });
});

describe('currentMonthString', () => {
  it('formats dates as YYYY-MM', () => {
    expect(currentMonthString(new Date('2026-05-13T00:00:00Z'))).toBe('2026-05');
  });
});

describe('normalizeYearMonth', () => {
  it('returns valid YYYY-MM strings unchanged', () => {
    expect(normalizeYearMonth('2026-11', '2026-01')).toBe('2026-11');
  });

  it('falls back when value is invalid', () => {
    expect(normalizeYearMonth('2026-1', '2026-01')).toBe('2026-01');
  });
});

describe('computePlannedExpenses', () => {
  it('sums target and spent only across included categories', () => {
    const categories = [
      makeCategoryRow({ id: 1, monthlyTarget: 500, spent: 300, includeInSpendingBudget: true }),
      makeCategoryRow({ id: 2, monthlyTarget: 200, spent: 250, includeInSpendingBudget: true }),
      makeCategoryRow({ id: 3, monthlyTarget: 1000, spent: 1000, includeInSpendingBudget: false }),
    ];
    expect(computePlannedExpenses(categories)).toEqual({
      totalPlanned: 700,
      spentTowardPlan: 550,
      remainingPlanned: 200,
    });
  });

  it('treats a null monthlyTarget as 0 for the planned total but still counts its spend', () => {
    const categories = [makeCategoryRow({ id: 1, monthlyTarget: null, spent: 120, includeInSpendingBudget: true })];
    expect(computePlannedExpenses(categories)).toEqual({
      totalPlanned: 0,
      spentTowardPlan: 120,
      remainingPlanned: 0,
    });
  });

  it('floors remainingPlanned at 0 per category, so overspending never adds to it', () => {
    const categories = [
      makeCategoryRow({ id: 1, monthlyTarget: 1000, spent: 5000, includeInSpendingBudget: true }),
      makeCategoryRow({ id: 2, monthlyTarget: 400, spent: 100, includeInSpendingBudget: true }),
    ];
    expect(computePlannedExpenses(categories).remainingPlanned).toBe(300);
  });

  it('returns zero totals for an empty or fully excluded category list', () => {
    expect(computePlannedExpenses([])).toEqual({ totalPlanned: 0, spentTowardPlan: 0, remainingPlanned: 0 });
    expect(
      computePlannedExpenses([
        makeCategoryRow({ id: 1, monthlyTarget: 500, spent: 100, includeInSpendingBudget: false }),
      ]),
    ).toEqual({ totalPlanned: 0, spentTowardPlan: 0, remainingPlanned: 0 });
  });
});

describe('getCategoryFallbackLetter', () => {
  it('returns uppercase first character', () => {
    expect(getCategoryFallbackLetter('groceries')).toBe('G');
  });

  it('returns ? for empty names', () => {
    expect(getCategoryFallbackLetter('')).toBe('?');
  });
});

describe('formatTransferRate', () => {
  it('quotes the effective rate as sent units per received unit when that is ≥ 1', () => {
    expect(formatTransferRate(6033.03, 'MDL', 300, 'EUR')).toBe('20.1101 MDL/EUR');
  });

  it('flips the quote when the sent currency is the stronger one', () => {
    expect(formatTransferRate(92, 'EUR', 100, 'USD')).toBe('1.0870 USD/EUR');
  });

  it('returns null when a side is missing or zero', () => {
    expect(formatTransferRate(0, 'MDL', 300, 'EUR')).toBeNull();
    expect(formatTransferRate(100, 'MDL', Number.NaN, 'EUR')).toBeNull();
  });
});

describe('formatFxRateLabel', () => {
  it('shows the rate with 4 decimals and the day it applies to', () => {
    expect(formatFxRateLabel(20.11, '2026-10-03')).toBe('20.1100 · 03 Oct');
  });
});
