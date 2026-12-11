'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiFetch } from '@/lib/utils';
import { TransactionTypes } from '@my-hub/shared/constants';
import { formatMoney, shiftDateStr } from '@my-hub/shared/utils';
import { FinancialDropdown } from '../../FinancialDropdown';
import type { TransactionsListResponse } from '@/app/api/finances/transactions/route';

/** How far back (days before the refund's date) the picker offers expenses. */
const LOOKBACK_DAYS = 180;

type RefundOfFieldProps = {
  /** The expense this income refunds; null = plain income. */
  value: number | null;
  onChange: (id: number | null) => void;
  /** The refund's date (YYYY-MM-DD); expenses up to it are offered. */
  date: string;
  inputClassName?: string;
  /** Wraps the dropdown in the layout's own field row/card. */
  renderField: (label: string, field: ReactNode) => ReactNode;
};

/**
 * "Refund of" picker for income: links the money to the expense it gives back, so reports subtract it from that
 * expense instead of counting it as income. Offers the expenses of the last 180 days, newest first.
 */
export function RefundOfField({ value, onChange, date, inputClassName, renderField }: RefundOfFieldProps) {
  const [expenses, setExpenses] = useState<TransactionsListResponse | null>(null);

  useEffect(() => {
    if (!date) return;
    let cancelled = false;
    apiFetch<TransactionsListResponse>('/api/finances/transactions', {
      query: {
        type: TransactionTypes.Expense,
        fromDate: shiftDateStr(date, -LOOKBACK_DAYS),
        toDate: date,
        limit: 200,
      },
      silentToast: true,
    })
      .then(result => {
        if (!cancelled) setExpenses(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [date]);

  const options = useMemo(() => {
    const list = (expenses?.transactions ?? [])
      .filter(t => !t.isCorrection)
      .map(t => ({
        id: t.id,
        value: [t.date, t.payeeName ?? t.categoryName ?? 'Expense', formatMoney(t.amount, t.accountCurrency), t.notes]
          .filter(Boolean)
          .join(' · '),
      }));
    // Keep a linked expense older than the window selectable, so editing does not drop the link.
    if (value != null && !list.some(o => o.id === value)) list.unshift({ id: value, value: `Transaction #${value}` });
    return list;
  }, [expenses, value]);

  return renderField(
    'Refund of',
    <FinancialDropdown
      options={options}
      value={value ?? undefined}
      onChange={item => onChange(item ? (item.id as number) : null)}
      clearable
      noResultsText="No expenses in the last 6 months."
      placeholder="Not a refund"
      inputClassName={inputClassName}
    />,
  );
}
