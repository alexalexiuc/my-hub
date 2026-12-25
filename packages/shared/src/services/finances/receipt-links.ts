/**
 * Links between scanned receipts and payments (the user-facing calls are in receipts.ts)
 * - matchReceipts(budgetId, date) — links the day's receipts to payments where only one of each fits; runs after a receipt is read and after an expense is added; returns payments made from a receipt that the bank's entry replaces
 * - link / unlink(tx, receipt, …) — write or remove one link, with the receipt's items on the payment
 * - moveOtherReceipts(tx, from, to), handOverItems(tx, transactionId) — keep the other receipts of a shared payment right
 * - lockBudget(tx, budgetId) — one change of a budget's links at a time
 * - paymentFields, receiptablePayment(budgetId), hasReceipt(), openPayment(budgetId), receiptPurchase, paymentPurchase — query and matching parts
 * Types: ReplacedPayment
 */
import { and, asc, eq, exists, isNull, not, or, sql } from 'drizzle-orm';
import { db, type DbOrTx } from '../../db/client';
import { financeAccounts, financePayees, financeReceipts, financeTransactions } from '../../db/schema/finances';
import { RECEIPT_EXTRAS_SOURCE, ReceiptLinkSources, TransactionTypes } from '../../constants/finances';
import {
  addReceiptFields,
  hasReceiptItems,
  isSamePurchase,
  onlyMatches,
  removeReceiptFields,
  type Purchase,
} from '../../utils';
import type { FinanceReceipt, TransactionDetails } from '../../types';

export const paymentFields = {
  id: financeTransactions.id,
  date: financeTransactions.date,
  amount: financeTransactions.amount,
  currency: financeAccounts.currency,
  name: sql<string | null>`coalesce(${financePayees.name}, ${financeTransactions.notes})`,
};

/** Whether any receipt is linked to the payment. */
export const hasReceipt = () =>
  exists(
    db
      .select({ one: sql`1` })
      .from(financeReceipts)
      .where(eq(financeReceipts.transactionId, financeTransactions.id)),
  );

/** An expense a receipt can belong to. */
export const receiptablePayment = (budgetId: number) =>
  and(
    eq(financeTransactions.budgetId, budgetId),
    eq(financeTransactions.type, TransactionTypes.Expense),
    eq(financeTransactions.isCorrection, false),
    // Other kinds (deposit interest) carry their own details.
    sql`coalesce(${financeTransactions.extras}->>'kind', 'base') in ('base', 'manual', 'receipt')`,
  );

/** An expense without a receipt; only the user can give a payment a second one. */
export const openPayment = (budgetId: number) => and(receiptablePayment(budgetId), not(hasReceipt()));

/** One change of a budget's receipt links at a time, so two receipts can't take the same payment. */
export const lockBudget = (tx: DbOrTx, budgetId: number) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('finance_receipts'), ${budgetId}::int)`);

async function setExtras(tx: DbOrTx, transactionId: number, extras: TransactionDetails) {
  await tx
    .update(financeTransactions)
    .set({ extras, updatedAt: new Date() })
    .where(eq(financeTransactions.id, transactionId));
}

/** The payment's current extras; locked until the end of the transaction. */
export async function getExtras(tx: DbOrTx, transactionId: number): Promise<TransactionDetails | null> {
  const [row] = await tx
    .select({ extras: financeTransactions.extras })
    .from(financeTransactions)
    .where(eq(financeTransactions.id, transactionId))
    .for('update');
  return row?.extras ?? null;
}

export async function link(
  tx: DbOrTx,
  receipt: Pick<FinanceReceipt, 'id' | 'details'>,
  transactionId: number,
  linkedBy: FinanceReceipt['linkedBy'],
) {
  const extras = await getExtras(tx, transactionId);
  const itemsAdded = receipt.details.items.length > 0 && !hasReceiptItems(extras);
  if (itemsAdded) await setExtras(tx, transactionId, addReceiptFields(extras, receipt.details));
  await tx
    .update(financeReceipts)
    .set({ transactionId, linkedBy, itemsAdded, paymentAdded: false, updatedAt: new Date() })
    .where(eq(financeReceipts.id, receipt.id));
}

export async function unlink(tx: DbOrTx, receipt: FinanceReceipt, linkedBy: FinanceReceipt['linkedBy']) {
  if (receipt.transactionId !== null && receipt.itemsAdded) {
    const extras = await getExtras(tx, receipt.transactionId);
    await setExtras(tx, receipt.transactionId, removeReceiptFields(extras, receipt.details));
  }
  await tx
    .update(financeReceipts)
    .set({ transactionId: null, linkedBy, itemsAdded: false, updatedAt: new Date() })
    .where(eq(financeReceipts.id, receipt.id));
}

/** A payment made from a receipt gives way to another one: its other receipts are the same purchase and go along. */
export const moveOtherReceipts = (tx: DbOrTx, from: number, to: number) =>
  tx
    .update(financeReceipts)
    .set({ transactionId: to, updatedAt: new Date() })
    .where(eq(financeReceipts.transactionId, from));

/** After a receipt left a payment and took its items along, another receipt of that payment gives its own. */
export async function handOverItems(tx: DbOrTx, transactionId: number) {
  const others = await tx
    .select()
    .from(financeReceipts)
    .where(and(eq(financeReceipts.transactionId, transactionId), eq(financeReceipts.paymentAdded, false)))
    .orderBy(asc(financeReceipts.createdAt));
  const next = others.find(other => other.details.items.length > 0);
  if (next && !next.itemsAdded) await link(tx, next, transactionId, next.linkedBy);
}

export const receiptPurchase = (r: FinanceReceipt): Purchase => ({
  date: r.date,
  time: r.time,
  amounts: r.total !== null && r.currency ? [{ value: r.total, currency: r.currency }] : [],
});

export function paymentPurchase(p: {
  date: string;
  amount: number;
  currency: string;
  extras: TransactionDetails | null;
}): Purchase {
  const { originalAmount, originalCurrency } = p.extras?.conversion ?? {};
  const amounts = [{ value: p.amount, currency: p.currency }];
  if (originalAmount !== undefined && originalCurrency) {
    amounts.push({ value: originalAmount, currency: originalCurrency });
  }
  return { date: p.date, time: p.extras?.time ?? null, amounts };
}

/** A payment made from a receipt that gave way to the real entry; it has to be deleted. */
export interface ReplacedPayment {
  userId: string;
  transactionId: number;
}

/**
 * Links the day's receipts to its payments where exactly one of each fits. Nothing is guessed. A card receipt that made
 * its own payment moves to the bank's entry when that arrives after all.
 * @returns the payments made from receipts that must now be deleted (deleteReplacedPayments)
 */
export async function matchReceipts(budgetId: number, date: string): Promise<ReplacedPayment[]> {
  const open = and(
    eq(financeReceipts.budgetId, budgetId),
    eq(financeReceipts.date, date),
    or(
      isNull(financeReceipts.transactionId),
      and(eq(financeReceipts.paymentAdded, true), eq(financeReceipts.paidInCash, false)),
    ),
    or(isNull(financeReceipts.linkedBy), eq(financeReceipts.linkedBy, ReceiptLinkSources.Auto)),
    // A card slip has no items; the receipt of the same purchase should get the payment.
    sql`jsonb_array_length(${financeReceipts.details}->'items') > 0`,
  );
  const [any] = await db.select({ id: financeReceipts.id }).from(financeReceipts).where(open).limit(1);
  if (!any) return [];

  return db.transaction(async tx => {
    await lockBudget(tx, budgetId);
    const receipts = await tx.select().from(financeReceipts).where(open);
    const payments = await tx
      .select({
        id: financeTransactions.id,
        date: financeTransactions.date,
        amount: financeTransactions.amount,
        currency: financeAccounts.currency,
        extras: financeTransactions.extras,
      })
      .from(financeTransactions)
      .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
      .where(
        and(
          openPayment(budgetId),
          eq(financeTransactions.date, date),
          // Just made from a receipt and not linked to it yet.
          sql`coalesce(${financeTransactions.extras}->>'source', '') <> ${RECEIPT_EXTRAS_SOURCE}`,
        ),
      );
    const pairs = onlyMatches(receipts, payments, (r, p) => isSamePurchase(receiptPurchase(r), paymentPurchase(p)));
    for (const [receipt, payment] of pairs) {
      await link(tx, receipt, payment.id, ReceiptLinkSources.Auto);
      if (receipt.transactionId !== null) await moveOtherReceipts(tx, receipt.transactionId, payment.id);
    }
    return pairs.flatMap(([{ userId, transactionId }]) => (transactionId === null ? [] : [{ userId, transactionId }]));
  });
}
