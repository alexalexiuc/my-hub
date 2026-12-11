/**
 * Refunds: an income transaction linked to the expense it gives back (refundOfTransactionId).
 * Reporting rule: a linked refund is not income. It is subtracted from its expense, so it counts in that
 * expense's category, payee, account and month, whatever its own category or date. Unlinked income stays income.
 * Account balances and per-account flows are untouched: the money really arrived on the refund's account.
 * - refundedAmountSql — SQL: reporting-currency total refunded against the financeTransactions row in scope
 * - spendingAmountSql — SQL: reportingAmount with refunds netted (expenses: amount − refunds; others: unchanged)
 * - notRefundSql — SQL condition: the row is not a linked refund (use with spendingAmountSql in every spending sum)
 * - assertValidRefundLink(tx, budgetId, refund, refundOfTransactionId) — checks a link before it is written
 * - assertNoRefundsLinked(tx, budgetId, transactionId, action) — blocks deleting / retyping an expense with refunds
 * Types: RefundLinkError
 */
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client';
import { financeTransactions } from '../../db/schema/finances';
import { TransactionTypes, type TransactionType } from '../../constants/finances';
import { UserInputError } from '../../utils/errors';

/** A refund link that cannot be written — the message is written for the end user. */
export class RefundLinkError extends UserInputError {
  constructor(message: string) {
    super(message);
    this.name = 'RefundLinkError';
  }
}

/**
 * Total refunded (budget default currency) against the `finance_transactions` row in the outer query. Correction
 * rows never count. Only meaningful for expenses; 0 for anything without linked refunds.
 */
export const refundedAmountSql = sql<number>`coalesce((
  select sum(r.reporting_amount) from finance_transactions r
  where r.refund_of_transaction_id = ${financeTransactions.id} and r.is_correction = false
), 0)`.mapWith(Number);

/**
 * The reporting amount a spending/cashflow sum should use: expenses minus their linked refunds, every other row
 * unchanged. Pair it with `notRefundSql` so the refunds themselves are not counted again as income.
 */
export const spendingAmountSql = sql<number>`(case when ${financeTransactions.type} = ${TransactionTypes.Expense}
  then ${financeTransactions.reportingAmount} - ${refundedAmountSql}
  else ${financeTransactions.reportingAmount} end)`.mapWith(Number);

/** Condition: the row is not a refund linked to an expense. */
export const notRefundSql = isNull(financeTransactions.refundOfTransactionId);

/**
 * Validates a refund link before it is written: only income can be a refund, and it must point to a
 * non-correction expense in the same budget. Throws RefundLinkError otherwise. A null/undefined link is always valid.
 */
export async function assertValidRefundLink(
  tx: DbOrTx,
  budgetId: number,
  refund: { type: TransactionType; isCorrection: boolean },
  refundOfTransactionId: number | null | undefined,
): Promise<void> {
  if (refundOfTransactionId == null) return;
  if (refund.type !== TransactionTypes.Income) {
    throw new RefundLinkError('Only an income transaction can be a refund of an expense.');
  }
  if (refund.isCorrection) {
    throw new RefundLinkError('A balance correction cannot be a refund.');
  }
  const [original] = await tx
    .select({ type: financeTransactions.type, isCorrection: financeTransactions.isCorrection })
    .from(financeTransactions)
    .where(and(eq(financeTransactions.id, refundOfTransactionId), eq(financeTransactions.budgetId, budgetId)));
  if (!original) {
    throw new RefundLinkError(`Transaction ${refundOfTransactionId} (the refunded expense) was not found.`);
  }
  if (original.type !== TransactionTypes.Expense || original.isCorrection) {
    throw new RefundLinkError(`Transaction ${refundOfTransactionId} is not an expense, so it cannot be refunded.`);
  }
}

/**
 * Throws RefundLinkError when refunds point at this transaction. Called before deleting an expense or changing it
 * into something other than an expense, so a refund never ends up linked to nothing.
 */
export async function assertNoRefundsLinked(
  tx: DbOrTx,
  budgetId: number,
  transactionId: number,
  action: 'delete' | 'retype',
): Promise<void> {
  const [row] = await tx
    .select({ n: count() })
    .from(financeTransactions)
    .where(
      and(eq(financeTransactions.budgetId, budgetId), eq(financeTransactions.refundOfTransactionId, transactionId)),
    );
  const n = row?.n ?? 0;
  if (n === 0) return;
  const verb = action === 'delete' ? 'deleted' : 'changed from an expense';
  throw new RefundLinkError(
    `This expense has ${n} linked refund${n === 1 ? '' : 's'}, so it cannot be ${verb}. Unlink ${n === 1 ? 'it' : 'them'} first.`,
  );
}
