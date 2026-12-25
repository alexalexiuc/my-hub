/**
 * Scanned receipts and the payments they belong to
 * - syncReceipts(userId, receipts) — stores what the receipt reader read, matches it, returns each receipt's payment by receipt id
 * - matchReceipts(budgetId, date) — links the day's receipts to payments where only one of each fits; runs after a receipt is read and after an expense is added
 * - getReceiptPaymentOptions(userId, receiptId) — payments without a receipt around the receipt's date, likeliest first
 * - setReceiptPayment(userId, receiptId, transactionId | null) — the user's own choice; null removes the link for good
 * - deleteAllUserReceipts(userId) — bulk delete
 * A receipt never creates a payment or changes its amount, category or payee: it only adds items to one that has none.
 * Types: ReceiptInput, ReceiptPayment
 */
import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq, exists, gte, inArray, isNull, lte, notExists, or, sql } from 'drizzle-orm';
import { db, type DbOrTx } from '../../db/client';
import {
  financeAccounts,
  financeBudgetMembers,
  financePayees,
  financeReceipts,
  financeTransactions,
} from '../../db/schema/finances';
import { ReceiptLinkSources, TransactionTypes } from '../../constants/finances';
import {
  addReceiptFields,
  dateToString,
  hasReceiptItems,
  isSamePurchase,
  onlyMatches,
  removeReceiptFields,
  shiftDateStr,
  UserInputError,
  type Purchase,
} from '../../utils';
import type { FinanceReceipt, ReceiptFields, TransactionDetails } from '../../types';
import { getUserActiveBudget, hasAccessToBudget } from './budgets';

export interface ReceiptInput {
  /** The reader's scan id. */
  id: string;
  date: string | null;
  time: string | null;
  total: number | null;
  currency: string | null;
  details: ReceiptFields;
}

/** A payment as shown next to a receipt. */
export interface ReceiptPayment {
  id: number;
  date: string;
  amount: number;
  currency: string;
  /** The payee, or the notes when there is none. */
  name: string | null;
}

const OPTION_DAYS = 7;
const OPTION_LIMIT = 15;

const paymentFields = {
  id: financeTransactions.id,
  date: financeTransactions.date,
  amount: financeTransactions.amount,
  currency: financeAccounts.currency,
  name: sql<string | null>`coalesce(${financePayees.name}, ${financeTransactions.notes})`,
};

/** An expense that can still get a receipt. */
const openPayment = (budgetId: number) =>
  and(
    eq(financeTransactions.budgetId, budgetId),
    eq(financeTransactions.type, TransactionTypes.Expense),
    eq(financeTransactions.isCorrection, false),
    // Other kinds (deposit interest) carry their own details.
    sql`coalesce(${financeTransactions.extras}->>'kind', 'base') in ('base', 'manual', 'receipt')`,
    notExists(
      db
        .select({ one: sql`1` })
        .from(financeReceipts)
        .where(eq(financeReceipts.transactionId, financeTransactions.id)),
    ),
  );

/** Receipts are the scanning user's own, and only while they can still see the budget. */
const ownReceipt = (userId: string) =>
  and(
    eq(financeReceipts.userId, userId),
    exists(
      db
        .select({ one: sql`1` })
        .from(financeBudgetMembers)
        .where(
          and(eq(financeBudgetMembers.budgetId, financeReceipts.budgetId), eq(financeBudgetMembers.userId, userId)),
        ),
    ),
  );

/** One change of a budget's receipt links at a time, so two receipts can't take the same payment. */
const lockBudget = (tx: DbOrTx, budgetId: number) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('finance_receipts'), ${budgetId}::int)`);

async function setExtras(tx: DbOrTx, transactionId: number, extras: TransactionDetails) {
  await tx
    .update(financeTransactions)
    .set({ extras, updatedAt: new Date() })
    .where(eq(financeTransactions.id, transactionId));
}

/** The payment's current extras; locked until the end of the transaction. */
async function getExtras(tx: DbOrTx, transactionId: number): Promise<TransactionDetails | null> {
  const [row] = await tx
    .select({ extras: financeTransactions.extras })
    .from(financeTransactions)
    .where(eq(financeTransactions.id, transactionId))
    .for('update');
  return row?.extras ?? null;
}

async function link(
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
    .set({ transactionId, linkedBy, itemsAdded, updatedAt: new Date() })
    .where(eq(financeReceipts.id, receipt.id));
}

async function unlink(tx: DbOrTx, receipt: FinanceReceipt, linkedBy: FinanceReceipt['linkedBy']) {
  if (receipt.transactionId !== null && receipt.itemsAdded) {
    const extras = await getExtras(tx, receipt.transactionId);
    await setExtras(tx, receipt.transactionId, removeReceiptFields(extras, receipt.details));
  }
  await tx
    .update(financeReceipts)
    .set({ transactionId: null, linkedBy, itemsAdded: false, updatedAt: new Date() })
    .where(eq(financeReceipts.id, receipt.id));
}

const receiptPurchase = (r: FinanceReceipt): Purchase => ({
  date: r.date,
  time: r.time,
  amounts: r.total !== null && r.currency ? [{ value: r.total, currency: r.currency }] : [],
});

function paymentPurchase(p: {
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

/** Links the day's receipts to its payments where exactly one of each fits. Nothing is guessed. */
export async function matchReceipts(budgetId: number, date: string): Promise<void> {
  const open = and(
    eq(financeReceipts.budgetId, budgetId),
    eq(financeReceipts.date, date),
    isNull(financeReceipts.transactionId),
    or(isNull(financeReceipts.linkedBy), eq(financeReceipts.linkedBy, ReceiptLinkSources.Auto)),
    // A card slip has no items; the receipt of the same purchase should get the payment.
    sql`jsonb_array_length(${financeReceipts.details}->'items') > 0`,
  );
  const [any] = await db.select({ id: financeReceipts.id }).from(financeReceipts).where(open).limit(1);
  if (!any) return;

  await db.transaction(async tx => {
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
      .where(and(openPayment(budgetId), eq(financeTransactions.date, date)));
    const pairs = onlyMatches(receipts, payments, (r, p) => isSamePurchase(receiptPurchase(r), paymentPurchase(p)));
    for (const [receipt, payment] of pairs) await link(tx, receipt, payment.id, ReceiptLinkSources.Auto);
  });
}

/** Stores one reading. A receipt read again (another part was added) replaces what it wrote to its payment before. */
async function saveReceipt(
  userId: string,
  input: ReceiptInput,
  old: FinanceReceipt | undefined,
  activeBudgetId: number,
) {
  const { id, ...reading } = input;
  const budgetId = old?.budgetId ?? activeBudgetId;
  if (!(await hasAccessToBudget(userId, budgetId))) return;
  await db.transaction(async tx => {
    await lockBudget(tx, budgetId);
    if (!old) {
      await tx
        .insert(financeReceipts)
        .values({ id, userId, budgetId, ...reading })
        .onConflictDoNothing();
      return;
    }
    const [current] = await tx.select().from(financeReceipts).where(eq(financeReceipts.id, id));
    if (!current) return;
    await unlink(tx, current, current.linkedBy);
    await tx.update(financeReceipts).set(reading).where(eq(financeReceipts.id, id));
    if (current.transactionId !== null && current.linkedBy === ReceiptLinkSources.User) {
      await link(tx, { id, details: reading.details }, current.transactionId, ReceiptLinkSources.User);
    }
  });
  if (reading.date) await matchReceipts(budgetId, reading.date);
}

/**
 * Stores the user's finished readings and matches the new or changed ones.
 * @returns the payment of each receipt that has one, by receipt id
 */
export async function syncReceipts(userId: string, receipts: ReceiptInput[]): Promise<Map<string, ReceiptPayment>> {
  if (receipts.length === 0) return new Map();
  const ids = receipts.map(r => r.id);
  const stored = await db.select().from(financeReceipts).where(inArray(financeReceipts.id, ids));
  const byId = new Map(stored.map(r => [r.id, r]));
  const changed = receipts.filter(({ id, ...reading }) => {
    const old = byId.get(id);
    if (!old) return true;
    const { date, time, total, currency, details } = old;
    return old.userId === userId && !isDeepStrictEqual({ date, time, total, currency, details }, reading);
  });
  if (changed.length > 0) {
    const budget = await getUserActiveBudget(userId);
    if (budget) for (const receipt of changed) await saveReceipt(userId, receipt, byId.get(receipt.id), budget.id);
  }

  const rows = await db
    .select({ receiptId: financeReceipts.id, ...paymentFields })
    .from(financeReceipts)
    .innerJoin(financeTransactions, eq(financeTransactions.id, financeReceipts.transactionId))
    .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
    .leftJoin(financePayees, eq(financePayees.id, financeTransactions.payeeId))
    .where(and(ownReceipt(userId), inArray(financeReceipts.id, ids)));
  return new Map(rows.map(({ receiptId, ...payment }) => [receiptId, payment]));
}

async function requireReceipt(userId: string, receiptId: string): Promise<FinanceReceipt> {
  const [receipt] = await db
    .select()
    .from(financeReceipts)
    .where(and(eq(financeReceipts.id, receiptId), ownReceipt(userId)));
  if (!receipt) throw new UserInputError('Receipt not found');
  return receipt;
}

/** Payments the receipt may belong to: the same amount first, then the closest in date and amount. */
export async function getReceiptPaymentOptions(userId: string, receiptId: string): Promise<ReceiptPayment[]> {
  const receipt = await requireReceipt(userId, receiptId);
  const day = receipt.date ?? dateToString(receipt.createdAt);
  const difference = sql`abs(${financeTransactions.amount} - ${receipt.total ?? 0}::numeric)`;
  return db
    .select(paymentFields)
    .from(financeTransactions)
    .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
    .leftJoin(financePayees, eq(financePayees.id, financeTransactions.payeeId))
    .where(
      and(
        openPayment(receipt.budgetId),
        gte(financeTransactions.date, shiftDateStr(day, -OPTION_DAYS)),
        lte(financeTransactions.date, shiftDateStr(day, OPTION_DAYS)),
      ),
    )
    .orderBy(
      sql`${difference} >= 0.005`,
      sql`abs(${financeTransactions.date} - ${day}::date)`,
      difference,
      asc(financeTransactions.id),
    )
    .limit(OPTION_LIMIT);
}

/** Links the receipt to the payment the user chose, or removes the link; it is never matched automatically again. */
export async function setReceiptPayment(
  userId: string,
  receiptId: string,
  transactionId: number | null,
): Promise<ReceiptPayment | null> {
  const { budgetId } = await requireReceipt(userId, receiptId);
  return db.transaction(async tx => {
    await lockBudget(tx, budgetId);
    const [receipt] = await tx.select().from(financeReceipts).where(eq(financeReceipts.id, receiptId));
    if (!receipt) throw new UserInputError('Receipt not found');
    await unlink(tx, receipt, ReceiptLinkSources.User);
    if (transactionId === null) return null;
    const [payment] = await tx
      .select(paymentFields)
      .from(financeTransactions)
      .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
      .leftJoin(financePayees, eq(financePayees.id, financeTransactions.payeeId))
      .where(and(eq(financeTransactions.id, transactionId), openPayment(budgetId)));
    if (!payment) throw new UserInputError('This payment is gone or already has a receipt');
    await link(tx, receipt, payment.id, ReceiptLinkSources.User);
    return payment;
  });
}

/** Deletes the user's stored receipts. Items already added to payments stay with the payments. */
export async function deleteAllUserReceipts(userId: string): Promise<number> {
  const deleted = await db
    .delete(financeReceipts)
    .where(eq(financeReceipts.userId, userId))
    .returning({ id: financeReceipts.id });
  return deleted.length;
}
