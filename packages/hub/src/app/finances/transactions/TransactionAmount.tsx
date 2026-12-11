'use client';

import { formatMoney } from '@my-hub/shared/utils';
import { SubText } from '@/components';
import type { TransactionListItem } from '@/app/api/finances/transactions/route';

type TransactionAmountProps = {
  transaction: Pick<TransactionListItem, 'amount' | 'accountCurrency' | 'toAmount' | 'toAccountCurrency'> &
    Partial<Pick<TransactionListItem, 'refundedAmount' | 'refundOfTransactionId'>>;
  /** Budget currency: refundedAmount is in it. Without it the refund lines are not shown. */
  budgetCurrency?: string;
  className?: string;
};

/**
 * A ledger amount in its own account's currency. For a transfer between accounts in different
 * currencies it adds the received side underneath (e.g. "6.033,03 MDL" / "→ 300,00 €"). An expense with
 * refunds adds what came back ("↩ 7.200,00 MDL back"); a refund is marked as such.
 */
export function TransactionAmount({ transaction, budgetCurrency, className }: TransactionAmountProps) {
  const { amount, accountCurrency, toAmount, toAccountCurrency, refundedAmount, refundOfTransactionId } = transaction;
  const isCrossCurrency = toAmount != null && toAccountCurrency != null && toAccountCurrency !== accountCurrency;
  return (
    <>
      <div className={className}>{formatMoney(amount, accountCurrency)}</div>
      {isCrossCurrency && (
        <SubText className="block tabular-nums">→ {formatMoney(toAmount, toAccountCurrency)}</SubText>
      )}
      {budgetCurrency != null && refundedAmount != null && refundedAmount !== 0 && (
        <SubText className="block tabular-nums" title="Refunded so far; reports count only the rest">
          ↩ {formatMoney(refundedAmount, budgetCurrency)} back
        </SubText>
      )}
      {refundOfTransactionId != null && (
        <SubText className="block" title={`Refund of transaction #${refundOfTransactionId}`}>
          ↩ refund
        </SubText>
      )}
    </>
  );
}
