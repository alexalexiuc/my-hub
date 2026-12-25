'use client';

import { formatMoney } from '@my-hub/shared/utils';
import { FeatureTheme, IconButton } from '@/components';
import { SectionCard, ProgressBar } from '@/components';
import { EyeOffOutlineIcon, EyeOutlineIcon, SpinnerIcon } from '@/components/icons';
import { apiFetch } from '@/lib/utils';
import { useCachedResource } from '@/hooks/useCachedResource';
import { CategoryIcon, pct } from './ui';
import { ReceiptScanButton } from './receipts/ReceiptScanButton';
import { financeDashboardDataSchema } from '@/app/api/finances/dashboard/schema';
import type { DashboardResponse, FinanceDashboardData } from '@/app/api/finances/dashboard/schema';
import { useSession } from 'next-auth/react';
import Link from 'next/link';

const HIDDEN = '*** **';

const AVAILABLE_COLOR = 'var(--blue)';
const PORTFOLIO_COLOR = 'var(--green)';
const LOAN_COLOR = 'var(--amber)';

function metricCardStyle(color: string): React.CSSProperties {
  return {
    background: `color-mix(in srgb, ${color} 8%, transparent)`,
    border: `1px solid color-mix(in srgb, ${color} 20%, transparent)`,
  };
}

function MetricLinkCard({ href, color, children }: { href: string; color: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="rounded-lg px-2 py-1 transition hover:brightness-125" style={metricCardStyle(color)}>
      {children}
    </Link>
  );
}

export function FinancesWidget() {
  const { data: session, status: sessionStatus } = useSession();
  const { data, setData, isRefreshing } = useCachedResource<FinanceDashboardData>({
    // null while the session is still resolving — the hook waits rather than fetching under a
    // throwaway key first, since useSession() only knows the real user's email after that resolves.
    cacheKey: sessionStatus === 'loading' ? null : `finances-dashboard:${session?.user?.email ?? 'anon'}`,
    fetcher: async () => {
      const result = await apiFetch<DashboardResponse>('/api/finances/dashboard', { silentToast: true });
      return result.hasBudget ? result : undefined;
    },
    isValid: (v): v is FinanceDashboardData => financeDashboardDataSchema.safeParse(v).success,
  });
  const revealed = data ? !data.amountsHidden : false;

  async function toggleRevealed() {
    if (!data) return;
    const amountsHidden = !data.amountsHidden;
    setData({ ...data, amountsHidden });
    await apiFetch('/api/finances/budget', { method: 'PATCH', body: { amountsHidden }, silentToast: true });
  }

  return (
    <FeatureTheme feature="finances">
      <SectionCard
        title="Finances"
        titleHref="/finances"
        titleHoverClass="hover:text-[var(--accent)]"
        className="border-[var(--border)] bg-linear-to-br from-[var(--card2)] to-[var(--card)]"
        action={
          data && (
            <div className="flex items-center gap-1.5">
              {isRefreshing && (
                <span className="inline-flex items-center" role="status">
                  <SpinnerIcon className="size-3 text-zinc-500" />
                  <span className="sr-only">Refreshing</span>
                </span>
              )}
              <ReceiptScanButton />
              <IconButton
                variant="ghost"
                onClick={toggleRevealed}
                label={revealed ? 'Hide amounts' : 'Show amounts'}
                icon={revealed ? <EyeOutlineIcon className="size-3.5" /> : <EyeOffOutlineIcon className="size-3.5" />}
              />
            </div>
          )
        }
      >
        {!data && isRefreshing ? (
          <div className="grid grid-cols-2 gap-2 mt-2 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 rounded-lg bg-zinc-800" />
            ))}
          </div>
        ) : !data ? (
          <p className="text-sm text-zinc-500 mt-2">
            <Link href="/finances" className="text-[var(--accent)] hover:underline">
              Set up a budget
            </Link>{' '}
            to get started.
          </p>
        ) : (
          <div className="mt-1 flex flex-col gap-2.5">
            {/* Budget bar */}
            {data.budgetTotal > 0 && (
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Budget</span>
                  <span className="tabular-nums text-zinc-300">
                    {revealed
                      ? `${formatMoney(data.budgetSpent, data.currency)} / ${formatMoney(data.budgetTotal, data.currency)}`
                      : HIDDEN}
                  </span>
                </div>
                <ProgressBar value={data.budgetSpent} max={data.budgetTotal} height={5} />
                {data.excludedBudgetCategoriesCount > 0 && (
                  <p className="mt-1 text-[10px] text-zinc-500">
                    {data.excludedBudgetCategoriesCount} categor{data.excludedBudgetCategoriesCount === 1 ? 'y' : 'ies'}{' '}
                    shown separately, not counted here.
                  </p>
                )}
              </div>
            )}

            {/* Metric grid: Available balance, Portfolio */}
            <div className="grid grid-cols-2 gap-2">
              <MetricLinkCard href="/finances/accounts" color={AVAILABLE_COLOR}>
                <div className="flex items-center gap-1.5">
                  <CategoryIcon color={AVAILABLE_COLOR} size="sm">
                    🏦
                  </CategoryIcon>
                  <span className="text-[10px] uppercase tracking-wide text-zinc-500">Available</span>
                </div>
                <div className="mt-1 text-sm font-semibold tabular-nums text-zinc-100">
                  {revealed ? formatMoney(data.availableBalance, data.currency) : HIDDEN}
                </div>
                {data.budgetTotal > data.budgetSpent && (
                  <div className="text-[10px] text-zinc-500">
                    {revealed
                      ? `${formatMoney(data.budgetTotal - data.budgetSpent, data.currency)} still planned`
                      : HIDDEN}
                  </div>
                )}
              </MetricLinkCard>
              <MetricLinkCard href="/finances/portfolio" color={PORTFOLIO_COLOR}>
                <div className="flex items-center gap-1.5">
                  <CategoryIcon color={PORTFOLIO_COLOR} size="sm">
                    📈
                  </CategoryIcon>
                  <span className="text-[10px] uppercase tracking-wide text-zinc-500">Portfolio</span>
                </div>
                <div className="mt-1 text-sm font-semibold tabular-nums text-zinc-100">
                  {!data.portfolio || data.portfolio.value === null
                    ? '—'
                    : revealed
                      ? formatMoney(data.portfolio.value, data.portfolio.currency)
                      : HIDDEN}
                </div>
                {data.portfolio?.returnPct != null && (
                  <div
                    className="text-[10px] tabular-nums"
                    style={{ color: data.portfolio.returnPct >= 0 ? 'var(--green)' : 'var(--red)' }}
                  >
                    {pct(data.portfolio.returnPct, true)}
                  </div>
                )}
              </MetricLinkCard>
            </div>

            {/* Loans — config-driven, 0..N cards */}
            {data.loans.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {data.loans.map(loan => (
                  <MetricLinkCard key={loan.id} href={`/finances/accounts/${loan.id}`} color={LOAN_COLOR}>
                    <div className="flex items-center gap-1.5">
                      <CategoryIcon color={LOAN_COLOR} size="sm">
                        🏷
                      </CategoryIcon>
                      <span className="truncate text-[10px] uppercase tracking-wide text-zinc-500">{loan.name}</span>
                    </div>
                    <div className="mt-1 text-sm font-semibold tabular-nums text-zinc-100">
                      {revealed ? formatMoney(loan.balance, loan.currency) : HIDDEN}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {loan.monthsRemaining} mo left · payoff {loan.payoffDate}
                    </div>
                  </MetricLinkCard>
                ))}
              </div>
            )}

            {/* Needs attention — unbudgeted categories with spend this month */}
            {data.needsAttention.length > 0 && (
              <div>
                <div className="mb-1.5 text-[10px] uppercase tracking-wide text-zinc-500">Needs attention</div>
                <div className="space-y-1.5">
                  {data.needsAttention.map(cat => (
                    <div key={cat.id} className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <CategoryIcon color={cat.color} icon={cat.icon} size="sm" />
                        <span className="text-xs text-zinc-300 truncate">{cat.name}</span>
                      </div>
                      <span className="text-xs tabular-nums ml-2 shrink-0 text-zinc-200">
                        {revealed ? formatMoney(cat.spent, data.currency) : HIDDEN}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </SectionCard>
    </FeatureTheme>
  );
}
