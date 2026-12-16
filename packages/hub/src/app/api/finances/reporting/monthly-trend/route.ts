import { z } from 'zod';
import { route, routeHttpError } from '@/lib/api/route';
import { isoMonthSchema } from '@/lib/schemas/common';
import { getUserActiveBudget, getTransactions, getAccounts } from '@my-hub/shared/services';
import { AccountTypes, TransactionTypes } from '@my-hub/shared/constants';
import { dateToString, monthToDateRange } from '@my-hub/shared/utils';
import { supportedCurrencySchema } from '../../currency.schema';
import { buildMonthlyCumulativeTrend, trailingMonths } from './monthlyTrend.utils';

const MONTH_COUNT = 12;
const TXN_LIMIT = 20000;

const seriesSchema = z.object({
  month: z.string(),
  total: z.number(),
  values: z.array(z.number().nullable()),
});

export const monthlyTrendResponseSchema = z.object({
  currency: supportedCurrencySchema,
  series: z.array(seriesSchema),
});

export type MonthlyTrendData = z.infer<typeof monthlyTrendResponseSchema>;
export type MonthlyTrendSeries = z.infer<typeof seriesSchema>;

const QuerySchema = z.object({
  month: isoMonthSchema.optional(),
  type: z.enum(TransactionTypes).optional(),
  accountId: z.coerce.number().int().optional(),
  categoryId: z.coerce.number().int().optional(),
  label: z.string().optional(),
  amountGte: z.coerce.number().optional(),
  amountLte: z.coerce.number().optional(),
  search: z.string().optional(),
});

/**
 * Cumulative daily spending for the 12 months ending at `month`, one series per month — the
 * "all months" view of the reporting page's Spending Trend. Uses the same filters and the same
 * rule as `/api/finances/reporting` (loan repayments count as spending) so the lines match.
 */
export const GET = route({ query: QuerySchema, response: monthlyTrendResponseSchema })(async ({ user, query }) => {
  const budget = await getUserActiveBudget(user.id);
  if (!budget) routeHttpError(404, { error: 'No budget found' });

  const budgetId = budget.id;
  const today = dateToString();
  const lastMonth = query.month ?? today.slice(0, 7);
  const months = trailingMonths(lastMonth, MONTH_COUNT);
  const fromDate = `${months[0]}-01`;
  const monthEnd = monthToDateRange(lastMonth).toDate;
  const toDate = monthEnd > today ? today : monthEnd;

  const filterOpts = {
    netRefunds: true,
    accountId: query.accountId,
    categoryId: query.categoryId,
    label: query.label || undefined,
    amountGte: query.amountGte,
    amountLte: query.amountLte,
    search: query.search || undefined,
    fromDate,
    toDate,
    limit: TXN_LIMIT,
  };

  const breakdownType = query.type === TransactionTypes.Income ? TransactionTypes.Income : TransactionTypes.Expense;
  const includeTransfers = breakdownType === TransactionTypes.Expense;

  const [txns, transfers, accounts] = await Promise.all([
    getTransactions(user.id, budgetId, { ...filterOpts, type: query.type ?? breakdownType }),
    includeTransfers
      ? getTransactions(user.id, budgetId, { ...filterOpts, type: TransactionTypes.Transfer })
      : Promise.resolve([]),
    includeTransfers ? getAccounts(user.id, budgetId) : Promise.resolve([]),
  ]);

  // Only categorized transfers into a Loan account (loan repayments) count as spending.
  const loanAccountIds = new Set(accounts.filter(a => a.type === AccountTypes.Loan).map(a => a.id));
  const loanRepayments = transfers.filter(
    t => t.categoryId != null && t.toAccountId != null && loanAccountIds.has(t.toAccountId),
  );

  const series = buildMonthlyCumulativeTrend(
    [...txns, ...loanRepayments].map(t => ({ date: t.date, reportingAmount: Number(t.reportingAmount) })),
    months,
    today,
  );

  return { currency: budget.defaultCurrency, series };
});
