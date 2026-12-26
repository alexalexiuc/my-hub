import { describe, expect, it } from 'vitest';
import { NO_RECEIPT_FILTER, toReceiptQuery } from './receipt-filter.utils';

describe('toReceiptQuery', () => {
  const dates = (period: Parameters<typeof toReceiptQuery>[0]['period']) =>
    toReceiptQuery({ ...NO_RECEIPT_FILTER, period }, '2027-01-15');

  it('leaves out what is not set', () => {
    expect(toReceiptQuery({ ...NO_RECEIPT_FILTER, search: '  ' })).toEqual({});
    expect(toReceiptQuery({ ...NO_RECEIPT_FILTER, search: ' kebab ', state: 'unpaid' })).toEqual({
      search: 'kebab',
      state: 'unpaid',
    });
  });

  it('turns a period into dates, also across a year', () => {
    expect(dates('thisMonth')).toEqual({ fromDate: '2027-01-01' });
    expect(dates('lastMonth')).toEqual({ fromDate: '2026-12-01', toDate: '2026-12-31' });
    expect(dates('threeMonths')).toEqual({ fromDate: '2026-11-01' });
    expect(dates('thisYear')).toEqual({ fromDate: '2027-01-01' });
  });
});
