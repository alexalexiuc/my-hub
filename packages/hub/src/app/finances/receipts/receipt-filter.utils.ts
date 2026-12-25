import { dateToString, monthToDateRange, omitUndefined, shiftMonthStr } from '@my-hub/shared/utils';
import type { ReceiptFilterState } from '@my-hub/shared/constants';

export const RECEIPT_PERIODS = {
  any: 'Any date',
  thisMonth: 'This month',
  lastMonth: 'Last month',
  threeMonths: 'Last 3 months',
  thisYear: 'This year',
} as const;
export type ReceiptPeriod = keyof typeof RECEIPT_PERIODS;

export type ReceiptFilter = { search: string; state: ReceiptFilterState | null; period: ReceiptPeriod };
export const NO_RECEIPT_FILTER: ReceiptFilter = { search: '', state: null, period: 'any' };

export type ReceiptQuery = { search?: string; state?: ReceiptFilterState; fromDate?: string; toDate?: string };

function periodDates(period: ReceiptPeriod, today: string): Pick<ReceiptQuery, 'fromDate' | 'toDate'> {
  const month = today.slice(0, 7);
  switch (period) {
    case 'any':
      return {};
    case 'thisMonth':
      return { fromDate: `${month}-01` };
    case 'lastMonth':
      return monthToDateRange(shiftMonthStr(month, -1));
    case 'threeMonths':
      return { fromDate: `${shiftMonthStr(month, -2)}-01` };
    case 'thisYear':
      return { fromDate: `${today.slice(0, 4)}-01-01` };
  }
}

/** The filter as the API takes it, without the parts that are not set. */
export function toReceiptQuery({ search, state, period }: ReceiptFilter, today = dateToString()): ReceiptQuery {
  return omitUndefined({
    search: search.trim() || undefined,
    state: state ?? undefined,
    ...periodDates(period, today),
  });
}
