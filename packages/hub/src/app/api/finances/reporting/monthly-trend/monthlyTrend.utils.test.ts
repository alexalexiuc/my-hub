import { describe, expect, it } from 'vitest';
import { buildMonthlyCumulativeTrend, trailingMonths } from './monthlyTrend.utils';

describe('trailingMonths', () => {
  it('returns the months ending at the given one, oldest first, across a year boundary', () => {
    expect(trailingMonths('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });
});

describe('buildMonthlyCumulativeTrend', () => {
  const txns = [
    { date: '2026-02-01', reportingAmount: 10 },
    { date: '2026-02-01', reportingAmount: 5 },
    { date: '2026-02-03', reportingAmount: 20.105 },
    { date: '2026-03-02', reportingAmount: 7 },
  ];

  it('accumulates per day and nulls days the month does not have', () => {
    const [feb] = buildMonthlyCumulativeTrend(txns, ['2026-02'], '2026-12-31');
    expect(feb!.values.slice(0, 4)).toEqual([15, 15, 35.11, 35.11]);
    expect(feb!.values[27]).toBe(35.11);
    expect(feb!.values.slice(28)).toEqual([null, null, null]);
    expect(feb!.total).toBe(35.11);
  });

  it('stops the current month at today', () => {
    const [mar] = buildMonthlyCumulativeTrend(txns, ['2026-03'], '2026-03-02');
    expect(mar!.values.slice(0, 3)).toEqual([0, 7, null]);
    expect(mar!.total).toBe(7);
  });

  it('gives a month with no transactions a flat zero line', () => {
    const [jan] = buildMonthlyCumulativeTrend(txns, ['2026-01'], '2026-12-31');
    expect(jan!.total).toBe(0);
    expect(jan!.values[30]).toBe(0);
  });
});
