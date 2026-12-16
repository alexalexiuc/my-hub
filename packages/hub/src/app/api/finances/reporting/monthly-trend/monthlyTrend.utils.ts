import { monthToDateRange, shiftMonthStr } from '@my-hub/shared/utils';

export type MonthTrendSeries = {
  month: string;
  total: number;
  /** Cumulative spending by day of month (index 0 = day 1); null past the month's end or after today. */
  values: (number | null)[];
};

/** The `count` months ending at `lastMonth`, oldest first. */
export function trailingMonths(lastMonth: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonthStr(lastMonth, i - count + 1));
}

/**
 * Cumulative day-by-day spending for each month, so months can be laid over each other on a
 * 1–31 day axis. Every series has 31 slots; days a month doesn't have, and days after `today`,
 * are null so the line stops there.
 */
export function buildMonthlyCumulativeTrend(
  txns: { date: string; reportingAmount: number }[],
  months: string[],
  today: string,
): MonthTrendSeries[] {
  const byMonthDay = new Map<string, number>();
  for (const t of txns) {
    const key = t.date.slice(0, 10);
    byMonthDay.set(key, (byMonthDay.get(key) ?? 0) + t.reportingAmount);
  }

  return months.map(month => {
    const lastDay = Number(monthToDateRange(month).toDate.slice(8, 10));
    const values: (number | null)[] = [];
    let cumulative = 0;
    for (let d = 1; d <= 31; d++) {
      const date = `${month}-${String(d).padStart(2, '0')}`;
      if (d > lastDay || date > today) {
        values.push(null);
        continue;
      }
      cumulative += byMonthDay.get(date) ?? 0;
      values.push(Math.round(cumulative * 100) / 100);
    }
    return { month, total: Math.round(cumulative * 100) / 100, values };
  });
}
