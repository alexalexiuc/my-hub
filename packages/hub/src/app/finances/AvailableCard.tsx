'use client';

import { formatMoney, formatNumber } from '@my-hub/shared/utils';
import { useState, useEffect, useCallback } from 'react';
import { apiFetch, cn } from '@/lib/utils';
import { Card, Pill, ProgressBar, SubText } from '@/components';
import { computePlannedExpenses, type PlannedExpensesTotals } from './finances.utils';
import { ForeignBalanceLine } from './ForeignBalanceLine';
import type { CategoriesResponse } from '@/app/api/finances/categories/route';
import type { FinanceDashboardData } from '@/app/api/finances/dashboard/schema';

type AvailableCardProps = {
  availableBalance: number;
  /** Included accounts in another currency — already converted into availableBalance at the current rate. */
  foreignBalances?: FinanceDashboardData['availableForeign'];
  currency: string;
  month: string;
};

/**
 * Dashboard "Available" card. Fetches the same category rows the Categories page's "Planned
 * Expenses" card/sheet use and runs them through the shared `computePlannedExpenses` aggregation,
 * so the spent-toward-plan bar and spare/short badge here never drift from that screen's numbers.
 */
export function AvailableCard({ availableBalance, foreignBalances = [], currency, month }: AvailableCardProps) {
  const [planned, setPlanned] = useState<PlannedExpensesTotals | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await apiFetch<CategoriesResponse>('/api/finances/categories', {
        query: { month },
        silentToast: true,
      });
      setPlanned(computePlannedExpenses(result.allCategories));
    } catch {
      setPlanned(null);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPlanned = planned?.totalPlanned ?? 0;
  const spentTowardPlan = planned?.spentTowardPlan ?? 0;
  const spare = availableBalance - (planned?.remainingPlanned ?? 0);
  const overPlan = spentTowardPlan > totalPlanned;

  return (
    <Card className="p-[14px]">
      <SubText className="block mb-1.5 uppercase tracking-[0.08em]">Available</SubText>
      <div className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">
        {formatMoney(availableBalance, currency)}
      </div>

      {foreignBalances.length > 0 && (
        <div className="mt-1 flex flex-col gap-0.5">
          {foreignBalances.map(acc => (
            <div key={acc.accountId} className="flex flex-wrap items-baseline gap-x-1.5 text-[11px]">
              <span className="text-[var(--muted)]">{acc.name}</span>
              <span className="font-semibold tabular-nums text-[var(--text)]">
                {formatMoney(acc.balance, acc.currency)}
              </span>
              <ForeignBalanceLine value={acc} defaultCurrency={currency} className="inline text-[11px]" />
            </div>
          ))}
        </div>
      )}

      {totalPlanned > 0 && (
        <div className="mt-2.5">
          <ProgressBar
            value={spentTowardPlan}
            max={totalPlanned}
            color={overPlan ? 'var(--red)' : 'var(--blue)'}
            thresholds={false}
            height={5}
          />
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className={cn('text-[11px] tabular-nums', overPlan ? 'text-[var(--red)]' : 'text-[var(--muted)]')}>
              {formatNumber(spentTowardPlan)} / {formatNumber(totalPlanned)} {currency} max plan
            </span>
            <Pill
              label={spare >= 0 ? `+${formatNumber(spare)} spare` : `-${formatNumber(Math.abs(spare))} short`}
              color={spare >= 0 ? 'var(--green)' : 'var(--red)'}
              className="shrink-0"
            />
          </div>
        </div>
      )}
    </Card>
  );
}
