'use client';

import { useEffect, useState } from 'react';
import { Card, SectionLabel, Toggle } from '@/components';
import { apiFetch } from '@/lib/utils';
import { SpendingTrendChart } from '../DashboardCharts';
import { AllMonthsTrendChart } from './AllMonthsTrendChart';
import type { TrendLine } from './AllMonthsTrendChart';
import type { MonthlyTrendData } from '@/app/api/finances/reporting/monthly-trend/route';
import type { DailySpendingPoint } from '@/app/api/finances/dashboard/route';
import type { SupportedCurrency } from '@my-hub/shared/constants';

/**
 * Older months' colours: the theme's hues, then lighter mixes of them for a second round. The selected month
 * uses the accent, so violet (close to the default accent) and the dark `-d` tokens (invisible on dark themes)
 * are left out.
 */
const MONTH_COLORS = [
  'var(--blue)',
  'var(--teal)',
  'var(--green)',
  'var(--amber)',
  'var(--orange)',
  'var(--red)',
  'var(--pink)',
  'color-mix(in srgb, var(--blue) 50%, var(--text))',
  'color-mix(in srgb, var(--green) 50%, var(--text))',
  'color-mix(in srgb, var(--amber) 50%, var(--text))',
  'color-mix(in srgb, var(--pink) 50%, var(--text))',
];

const shortMonth = (month: string) =>
  new Date(`${month}-15T00:00:00Z`).toLocaleDateString('en-IE', { month: 'short', year: '2-digit', timeZone: 'UTC' });

type SpendingTrendCardProps = {
  dailySpending: DailySpendingPoint[];
  currency: SupportedCurrency;
  month: string;
  periodLabel: string;
  prevLabel: string | null;
  /** The page's active filters, sent as-is to the all-months endpoint. */
  filterQuery: Record<string, string | number | undefined>;
};

/** Spending Trend: this month vs the previous one, or (toggled) each of the last 12 months in its own colour. */
export function SpendingTrendCard({
  dailySpending,
  currency,
  month,
  periodLabel,
  prevLabel,
  filterQuery,
}: SpendingTrendCardProps) {
  const [allMonths, setAllMonths] = useState(false);
  const [trend, setTrend] = useState<MonthlyTrendData | null>(null);
  const queryKey = JSON.stringify({ month, ...filterQuery });

  useEffect(() => {
    if (!allMonths) return;
    let cancelled = false;
    apiFetch<MonthlyTrendData>('/api/finances/reporting/monthly-trend', {
      silentToast: true,
      query: JSON.parse(queryKey) as Record<string, string | number | undefined>,
    })
      .then(d => !cancelled && setTrend(d))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [allMonths, queryKey]);

  // Months with nothing spent (e.g. before tracking started) are left out; the selected month always shows.
  const visible = (trend?.series ?? []).filter(s => s.month === month || s.total > 0);
  const older = visible.filter(s => s.month !== month);
  const lines: TrendLine[] = [
    ...older.map((s, i) => ({
      ...s,
      label: shortMonth(s.month),
      color: MONTH_COLORS[i % MONTH_COLORS.length]!,
      highlighted: false,
    })),
    ...visible
      .filter(s => s.month === month)
      .map(s => ({ ...s, label: shortMonth(s.month), color: 'var(--accent)', highlighted: true })),
  ];

  return (
    <Card className="p-[14px]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <SectionLabel className="mb-0">Spending Trend</SectionLabel>
        <div className="flex items-center gap-3 text-[9px] text-[var(--muted)]">
          {!allMonths && (
            <>
              <span className="flex items-center gap-1">
                <span className="inline-block h-[2px] w-4 bg-[var(--accent)]" />
                {periodLabel}
              </span>
              {prevLabel && (
                <span className="flex items-center gap-1">
                  <span className="inline-block h-[2px] w-4 border-t border-dashed border-[var(--subtle)]" />
                  {prevLabel}
                </span>
              )}
            </>
          )}
          <label className="flex items-center gap-2 text-[11px]">
            Last 12 months
            <Toggle checked={allMonths} onChange={setAllMonths} />
          </label>
        </div>
      </div>
      <div className="h-[200px]">
        {allMonths ? (
          trend ? (
            <AllMonthsTrendChart lines={lines} currency={currency} />
          ) : (
            <div className="flex h-full items-center justify-center text-[12px] text-[var(--muted)]">Loading…</div>
          )
        ) : (
          <SpendingTrendChart
            dailySpending={dailySpending}
            currency={currency}
            monthLabel={periodLabel}
            prevLabel={prevLabel ?? undefined}
          />
        )}
      </div>
      {allMonths && lines.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-[var(--muted)]">
          {lines.map(line => (
            <span key={line.month} className="flex items-center gap-1">
              <span
                className="inline-block w-3 rounded-full"
                style={{ backgroundColor: line.color, height: line.highlighted ? 3 : 2 }}
              />
              {line.label}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
