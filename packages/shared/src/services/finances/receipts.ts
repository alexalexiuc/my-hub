/**
 * Scanned receipts: each one is linked to its payment, or adds one when there is none
 * - syncReceipts(userId, receipts) — stores what the receipt reader read, matches it, adds a cash payment that is missing; returns what is known about each receipt's payment by receipt id
 * - addDueReceiptPayments() — worker: adds payments for card receipts the bank never reported
 * - findReceipts(userId, filters, offset) — one page of the user's stored receipts that fit, newest first
 * - getReceiptPaymentOptions(userId, receiptId) — payments around its date, likeliest first, and the accounts a new payment can go to
 * - setReceiptPayment(userId, receiptId, transactionId | null) — the user's own choice; null removes the link for good
 * - addReceiptPayment(userId, receiptId, accountId) — adds a payment to the account the user chose, which is remembered
 * - deleteReceipts(userId, receiptIds) — forgets discarded receipts; a payment made from one is deleted, another payment only loses its items
 * - deleteAllUserReceipts(userId) — bulk delete
 * An existing payment never gets another amount, category or payee here: a receipt only adds items to one that has
 * none. The exception is a payment labelled "check" (check-payments.ts).
 * Types: ReceiptFilters, ReceiptInput, ReceiptPayment, ReceiptState, ReceiptPaymentOptions
 */
import { isDeepStrictEqual } from 'node:util';
import { and, asc, desc, eq, exists, gte, ilike, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import {
  financeAccounts,
  financeBudgetMembers,
  financePayees,
  financeReceipts,
  financeTransactions,
} from '../../db/schema/finances';
import {
  AccountTypes,
  PaymentLabels,
  RECEIPT_AUTO_ADD_MAX_DAYS,
  RECEIPT_BANK_WAIT_MINUTES,
  RECEIPT_EXTRAS_SOURCE,
  RECEIPT_MAYBE_KNOWN_MINUTES,
  ReceiptFilterStates,
  ReceiptLinkSources,
  TransactionSources,
  TransactionTypes,
  type ReceiptFilterState,
} from '../../constants/finances';
import {
  addMinutes,
  createQueue,
  dateToString,
  escapeLike,
  isSamePurchase,
  logger,
  omitNullish,
  shiftDateStr,
  UserInputError,
} from '../../utils';
import type { FinanceReceipt, ReceiptFields, ReceiptTransactionDetails } from '../../types';
import { getUserActiveBudget, hasAccessToBudget } from './budgets';
import { findPayeeByNameOrAlias, getUsualCategory, upsertPayee } from './payees';
import {
  handOverItems,
  hasReceipt,
  link,
  lockBudget,
  matchReceipts,
  moveOtherReceipts,
  paymentFields,
  paymentPurchase,
  receiptablePayment,
  receiptPurchase,
  unlink,
} from './receipt-links';
import { addTransaction, deleteReplacedPayments, deleteTransaction, updateTransaction } from './transactions';

export interface ReceiptInput {
  /** The reader's scan id. */
  id: string;
  date: string | null;
  time: string | null;
  total: number | null;
  currency: string | null;
  shop: string | null;
  company: string | null;
  paidInCash: boolean;
  needsReview: boolean;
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

export interface ReceiptState {
  payment: ReceiptPayment | null;
  /** The payment was made from this receipt, so removing the link deletes it. */
  paymentAdded: boolean;
  /** No payment yet, but one is added by itself if the bank doesn't report it. */
  waiting: boolean;
}

export interface ReceiptPaymentOptions {
  /** `hasReceipt`: another receipt is linked to it; this one can be too. */
  payments: (ReceiptPayment & { hasReceipt: boolean })[];
  accounts: { id: number; name: string }[];
  /** Where a new payment would go by itself. */
  accountId: number | null;
}

export interface ReceiptFilters {
  /** Part of the shop, company, payee or an item's name. */
  search?: string;
  state?: ReceiptFilterState;
  /** The date on the receipt, or the day it was scanned when that could not be read. */
  fromDate?: string;
  toDate?: string;
}

const PAGE_SIZE = 20;
const OPTION_DAYS = 7;
const OPTION_LIMIT = 15;
const syncInTurn = createQueue();
const PAYING_ACCOUNTS = [AccountTypes.Bank, AccountTypes.Cash, AccountTypes.CreditCard];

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

/** Whether a missing payment may be added without asking: the receipt is complete, recent and not decided about. */
function canAddByItself(r: FinanceReceipt): boolean {
  const scanned = dateToString(r.createdAt);
  return (
    r.transactionId === null &&
    !r.paymentAdded &&
    r.linkedBy !== ReceiptLinkSources.User &&
    // A card slip has no items: the receipt of the same purchase is probably scanned too.
    r.details.items.length > 0 &&
    r.total !== null &&
    r.total > 0 &&
    r.currency !== null &&
    r.date !== null &&
    r.date >= shiftDateStr(scanned, -RECEIPT_AUTO_ADD_MAX_DAYS) &&
    r.date <= shiftDateStr(scanned, 1)
  );
}

/** The account the user chose last for cash or card; for cash also the only cash account in that currency. */
async function findAccountId(r: FinanceReceipt): Promise<number | null> {
  const [member] = await db
    .select({ card: financeBudgetMembers.receiptCardAccountId, cash: financeBudgetMembers.receiptCashAccountId })
    .from(financeBudgetMembers)
    .where(and(eq(financeBudgetMembers.budgetId, r.budgetId), eq(financeBudgetMembers.userId, r.userId)));
  const chosen = r.paidInCash ? member?.cash : member?.card;
  const accounts = await db
    .select({ id: financeAccounts.id, type: financeAccounts.type, currency: financeAccounts.currency })
    .from(financeAccounts)
    .where(and(eq(financeAccounts.budgetId, r.budgetId), eq(financeAccounts.archived, false)));
  if (r.paidInCash) {
    const [only, another] = accounts.filter(a => a.type === AccountTypes.Cash && a.currency === r.currency);
    if (only && !another) return only.id;
  }
  return accounts.find(a => a.id === chosen)?.id ?? null;
}

/** Whether something in the budget may already be this purchase; then a new payment could count it twice. */
async function mayBeKnown(r: FinanceReceipt): Promise<boolean> {
  if (!r.date) return true;
  const purchase = receiptPurchase(r);
  const payments = await db
    .select({
      date: financeTransactions.date,
      amount: financeTransactions.amount,
      currency: financeAccounts.currency,
      extras: financeTransactions.extras,
    })
    .from(financeTransactions)
    .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
    .where(
      and(
        eq(financeTransactions.budgetId, r.budgetId),
        eq(financeTransactions.date, r.date),
        eq(financeTransactions.type, TransactionTypes.Expense),
      ),
    );
  if (payments.some(p => isSamePurchase(purchase, paymentPurchase(p), RECEIPT_MAYBE_KNOWN_MINUTES))) return true;
  const receipts = await db
    .select()
    .from(financeReceipts)
    .where(
      and(eq(financeReceipts.budgetId, r.budgetId), eq(financeReceipts.date, r.date), ne(financeReceipts.id, r.id)),
    );
  return receipts.some(other => isSamePurchase(purchase, receiptPurchase(other), RECEIPT_MAYBE_KNOWN_MINUTES));
}

/** The shop as a payee, and the category most of its payments have. */
async function findPayeeAndCategory(r: FinanceReceipt) {
  const names = [r.shop, r.company].flatMap(name => name?.trim() || []);
  let payeeId: number | null = null;
  for (const name of names) payeeId ??= (await findPayeeByNameOrAlias(r.userId, r.budgetId, name))?.id ?? null;
  if (payeeId === null && names[0]) payeeId = (await upsertPayee(r.userId, r.budgetId, names[0])).id;
  if (payeeId === null) return { payeeId, categoryId: null, sure: false };
  return { payeeId, ...(await getUsualCategory(r.budgetId, payeeId)) };
}

const newExtras = (r: Pick<FinanceReceipt, 'time' | 'details'>): ReceiptTransactionDetails => ({
  kind: 'receipt',
  source: RECEIPT_EXTRAS_SOURCE,
  ...omitNullish({ time: r.time }),
  ...r.details,
});

/** Adds the receipt's payment. Returns false when it got one meanwhile. */
async function addPayment(r: FinanceReceipt, accountId: number): Promise<boolean> {
  if (r.total === null || r.total <= 0 || !r.currency || !r.date) {
    throw new UserInputError('The date or the total of this receipt could not be read');
  }
  const { payeeId, categoryId, sure } = await findPayeeAndCategory(r);
  // Taken before the payment exists, so the Hub and the worker can't both add one.
  const claimed = await db
    .update(financeReceipts)
    .set({ paymentAdded: true, updatedAt: new Date() })
    .where(
      and(
        eq(financeReceipts.id, r.id),
        isNull(financeReceipts.transactionId),
        eq(financeReceipts.paymentAdded, r.paymentAdded),
      ),
    )
    .returning({ id: financeReceipts.id });
  if (claimed.length === 0) return false;
  try {
    const { id } = await addTransaction(r.userId, r.budgetId, {
      type: TransactionTypes.Expense,
      accountId,
      amount: r.total,
      amountCurrency: r.currency,
      date: r.date,
      payeeId,
      categoryId,
      notes: r.shop ?? r.company,
      labels: sure && !r.needsReview ? [PaymentLabels.Auto] : [PaymentLabels.Auto, PaymentLabels.Check],
      source: TransactionSources.automation,
      extras: newExtras(r),
    });
    await db
      .update(financeReceipts)
      .set({ transactionId: id, linkedBy: ReceiptLinkSources.Auto, itemsAdded: true, updatedAt: new Date() })
      .where(eq(financeReceipts.id, r.id));
    return true;
  } catch (err) {
    await db.update(financeReceipts).set({ paymentAdded: false }).where(eq(financeReceipts.id, r.id));
    throw err;
  }
}

/** Adds a missing payment without asking, unless anything about it is unclear. */
async function addMissingPayment(receiptId: string): Promise<void> {
  const [receipt] = await db.select().from(financeReceipts).where(eq(financeReceipts.id, receiptId));
  if (!receipt || !canAddByItself(receipt) || (await mayBeKnown(receipt))) return;
  const accountId = await findAccountId(receipt);
  if (accountId !== null) await addPayment(receipt, accountId);
}

/** Worker: card receipts whose payment the bank has not reported in time, and cash ones that failed before. */
export async function addDueReceiptPayments(): Promise<void> {
  const now = new Date();
  const due = await db
    .select({ id: financeReceipts.id, userId: financeReceipts.userId, budgetId: financeReceipts.budgetId })
    .from(financeReceipts)
    .where(
      and(
        isNull(financeReceipts.transactionId),
        isNull(financeReceipts.linkedBy),
        eq(financeReceipts.paymentAdded, false),
        lte(financeReceipts.createdAt, addMinutes(now, -RECEIPT_BANK_WAIT_MINUTES)),
        gte(financeReceipts.createdAt, addMinutes(now, -RECEIPT_AUTO_ADD_MAX_DAYS * 24 * 60)),
      ),
    );
  for (const { id, userId, budgetId } of due) {
    try {
      if (await hasAccessToBudget(userId, budgetId)) await addMissingPayment(id);
    } catch (err) {
      logger.error(`Adding a payment for receipt ${id} failed:`, err);
    }
  }
}

function readingOf(receipt: FinanceReceipt): Omit<ReceiptInput, 'id'> {
  const { date, time, total, currency, shop, company, paidInCash, needsReview, details } = receipt;
  return { date, time, total, currency, shop, company, paidInCash, needsReview, details };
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
  const ownPaymentId = await db.transaction(async tx => {
    await lockBudget(tx, budgetId);
    if (!old) {
      await tx
        .insert(financeReceipts)
        .values({ id, userId, budgetId, ...reading })
        .onConflictDoNothing();
      return null;
    }
    const [current] = await tx.select().from(financeReceipts).where(eq(financeReceipts.id, id));
    if (!current) return null;
    // The user only said it is right: the payment stays as it is, with their own edits.
    if (isDeepStrictEqual({ ...readingOf(current), needsReview: false }, { ...reading, needsReview: false })) {
      await tx.update(financeReceipts).set(reading).where(eq(financeReceipts.id, id));
      return null;
    }
    const own = current.paymentAdded ? current.transactionId : null;
    if (own === null) await unlink(tx, current, current.linkedBy);
    await tx
      .update(financeReceipts)
      .set({ ...reading, checkTriedAt: null })
      .where(eq(financeReceipts.id, id));
    // The match still holds when only the items changed.
    const samePurchase = isDeepStrictEqual(
      [current.date, current.time, current.total, current.currency],
      [reading.date, reading.time, reading.total, reading.currency],
    );
    const keep = current.linkedBy === ReceiptLinkSources.User || samePurchase;
    if (own === null && current.transactionId !== null) {
      if (keep) await link(tx, { id, details: reading.details }, current.transactionId, current.linkedBy);
      else await handOverItems(tx, current.transactionId);
    }
    return own;
  });
  if (ownPaymentId !== null) {
    const { total, currency, date } = reading;
    const amount = total && currency ? { amount: total, amountCurrency: currency } : {};
    await updateTransaction(userId, budgetId, ownPaymentId, {
      ...amount,
      ...omitNullish({ date }),
      extras: newExtras(reading),
    });
  }
  if (reading.date) await deleteReplacedPayments(budgetId, await matchReceipts(budgetId, reading.date));
  if (!reading.paidInCash) return;
  try {
    await addMissingPayment(id);
  } catch (err) {
    logger.error(`Adding a cash payment for receipt ${id} failed, the worker tries again:`, err);
  }
}

/**
 * Stores the user's finished readings, matches the new or changed ones and adds missing cash payments.
 * @returns what is known about each receipt's payment, by receipt id
 */
export async function syncReceipts(userId: string, receipts: ReceiptInput[]): Promise<Map<string, ReceiptState>> {
  if (receipts.length === 0) return new Map();
  const ids = receipts.map(r => r.id);
  // One at a time per user: a page and the background both ask for a scan that was just read, and the second of them
  // should see the payment the first one adds. Not a database lock: each one waiting for it would hold a connection
  // while the one that has it needs more of them, so a dozen receipts read together would freeze the whole Hub.
  await syncInTurn(userId, async () => {
    const stored = await db.select().from(financeReceipts).where(inArray(financeReceipts.id, ids));
    const byId = new Map(stored.map(r => [r.id, r]));
    const changed = receipts.filter(({ id, ...reading }) => {
      const old = byId.get(id);
      if (!old) return true;
      return old.userId === userId && !isDeepStrictEqual(readingOf(old), reading);
    });
    if (changed.length === 0) return;
    const budget = await getUserActiveBudget(userId);
    if (budget) for (const receipt of changed) await saveReceipt(userId, receipt, byId.get(receipt.id), budget.id);
  });

  const rows = await db
    .select({ receipt: financeReceipts, payment: paymentFields })
    .from(financeReceipts)
    .leftJoin(financeTransactions, eq(financeTransactions.id, financeReceipts.transactionId))
    .leftJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
    .leftJoin(financePayees, eq(financePayees.id, financeTransactions.payeeId))
    .where(and(ownReceipt(userId), inArray(financeReceipts.id, ids)));
  // The worker looks every few minutes, so a little longer than the wait itself.
  const waitingSince = addMinutes(new Date(), -RECEIPT_BANK_WAIT_MINUTES - 10);
  const states = new Map<string, ReceiptState>();
  for (const { receipt, payment } of rows) {
    const mayWait = !receipt.paidInCash && receipt.createdAt > waitingSince && canAddByItself(receipt);
    states.set(receipt.id, {
      payment: receipt.transactionId === null ? null : (payment as ReceiptPayment),
      paymentAdded: receipt.paymentAdded && receipt.transactionId !== null,
      waiting: mayWait && (await findAccountId(receipt)) !== null,
    });
  }
  return states;
}

/** One page of the user's receipts that fit all the filters, newest first. Ones not read yet are not stored here. */
export async function findReceipts(
  userId: string,
  { search, state, fromDate, toDate }: ReceiptFilters,
  offset = 0,
): Promise<{ receipts: { id: string; createdAt: Date }[]; more: boolean }> {
  const text = search?.trim();
  const pattern = text ? `%${escapeLike(text)}%` : null;
  const day = sql`coalesce(${financeReceipts.date}, ${financeReceipts.createdAt}::date)`;
  const rows = await db
    .select({ id: financeReceipts.id, createdAt: financeReceipts.createdAt })
    .from(financeReceipts)
    .leftJoin(financeTransactions, eq(financeTransactions.id, financeReceipts.transactionId))
    .leftJoin(financePayees, eq(financePayees.id, financeTransactions.payeeId))
    .where(
      and(
        ownReceipt(userId),
        state === ReceiptFilterStates.Check ? eq(financeReceipts.needsReview, true) : undefined,
        state === ReceiptFilterStates.Unpaid ? isNull(financeReceipts.transactionId) : undefined,
        fromDate ? sql`${day} >= ${fromDate}::date` : undefined,
        toDate ? sql`${day} <= ${toDate}::date` : undefined,
        pattern
          ? or(
              ilike(financeReceipts.shop, pattern),
              ilike(financeReceipts.company, pattern),
              ilike(financePayees.name, pattern),
              sql`exists (select 1 from jsonb_array_elements(${financeReceipts.details}->'items') item where item->>'name' ilike ${pattern})`,
            )
          : undefined,
      ),
    )
    .orderBy(desc(financeReceipts.createdAt), desc(financeReceipts.id))
    .limit(PAGE_SIZE + 1)
    .offset(offset);
  return { receipts: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
}

async function requireReceipt(userId: string, receiptId: string): Promise<FinanceReceipt> {
  const [receipt] = await db
    .select()
    .from(financeReceipts)
    .where(and(eq(financeReceipts.id, receiptId), ownReceipt(userId)));
  if (!receipt) throw new UserInputError('Receipt not found');
  return receipt;
}

/** Payments the receipt may belong to (the same amount first, then the closest in date and amount), and accounts for a new one. */
export async function getReceiptPaymentOptions(userId: string, receiptId: string): Promise<ReceiptPaymentOptions> {
  const receipt = await requireReceipt(userId, receiptId);
  const day = receipt.date ?? dateToString(receipt.createdAt);
  const difference = sql`abs(${financeTransactions.amount} - ${receipt.total ?? 0}::numeric)`;
  const [payments, accounts, accountId] = await Promise.all([
    db
      .select({ ...paymentFields, hasReceipt: sql<boolean>`${hasReceipt()}` })
      .from(financeTransactions)
      .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
      .leftJoin(financePayees, eq(financePayees.id, financeTransactions.payeeId))
      .where(
        and(
          receiptablePayment(receipt.budgetId),
          receipt.transactionId === null ? undefined : ne(financeTransactions.id, receipt.transactionId),
          gte(financeTransactions.date, shiftDateStr(day, -OPTION_DAYS)),
          lte(financeTransactions.date, shiftDateStr(day, OPTION_DAYS)),
        ),
      )
      .orderBy(
        sql`${difference} >= 0.005`,
        sql`abs(${financeTransactions.date} - ${day}::date)`,
        hasReceipt(),
        difference,
        asc(financeTransactions.id),
      )
      .limit(OPTION_LIMIT),
    db
      .select({ id: financeAccounts.id, name: financeAccounts.name })
      .from(financeAccounts)
      .where(
        and(
          eq(financeAccounts.budgetId, receipt.budgetId),
          eq(financeAccounts.archived, false),
          inArray(financeAccounts.type, PAYING_ACCOUNTS),
        ),
      )
      .orderBy(asc(financeAccounts.name)),
    findAccountId(receipt),
  ]);
  return { payments, accounts, accountId };
}

async function getPayment(userId: string, receiptId: string): Promise<ReceiptPayment | null> {
  const [payment] = await db
    .select(paymentFields)
    .from(financeReceipts)
    .innerJoin(financeTransactions, eq(financeTransactions.id, financeReceipts.transactionId))
    .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
    .leftJoin(financePayees, eq(financePayees.id, financeTransactions.payeeId))
    .where(and(eq(financeReceipts.id, receiptId), ownReceipt(userId)));
  return payment ?? null;
}

/**
 * Links the receipt to the payment the user chose, or removes the link; it is never matched automatically again. A
 * payment that was made from the receipt is deleted, as nothing else stands behind it.
 */
export async function setReceiptPayment(
  userId: string,
  receiptId: string,
  transactionId: number | null,
): Promise<ReceiptPayment | null> {
  const { budgetId } = await requireReceipt(userId, receiptId);
  const own = await db.transaction(async tx => {
    await lockBudget(tx, budgetId);
    const [receipt] = await tx.select().from(financeReceipts).where(eq(financeReceipts.id, receiptId));
    if (!receipt) throw new UserInputError('Receipt not found');
    if (transactionId !== null) {
      const [payment] = await tx
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(and(eq(financeTransactions.id, transactionId), receiptablePayment(budgetId)));
      if (!payment) throw new UserInputError('This payment is gone or cannot have a receipt');
    }
    await unlink(tx, receipt, ReceiptLinkSources.User);
    if (transactionId !== null) await link(tx, receipt, transactionId, ReceiptLinkSources.User);
    const before = receipt.transactionId;
    if (before === null || before === transactionId) return null;
    if (receipt.paymentAdded) {
      if (transactionId !== null) await moveOtherReceipts(tx, before, transactionId);
      return before;
    }
    if (receipt.itemsAdded) await handOverItems(tx, before);
    return null;
  });
  if (own !== null) await deleteTransaction(userId, budgetId, own);
  return getPayment(userId, receiptId);
}

/** Adds a payment made from the receipt to an account the user chose, and uses that account for the next ones. */
export async function addReceiptPayment(
  userId: string,
  receiptId: string,
  accountId: number,
): Promise<ReceiptPayment | null> {
  const receipt = await requireReceipt(userId, receiptId);
  const { accounts } = await getReceiptPaymentOptions(userId, receiptId);
  if (!accounts.some(a => a.id === accountId)) throw new UserInputError('Account not found');
  if (!(await addPayment(receipt, accountId))) throw new UserInputError('This receipt already has a payment');
  await db
    .update(financeBudgetMembers)
    .set(receipt.paidInCash ? { receiptCashAccountId: accountId } : { receiptCardAccountId: accountId })
    .where(and(eq(financeBudgetMembers.budgetId, receipt.budgetId), eq(financeBudgetMembers.userId, userId)));
  return getPayment(userId, receiptId);
}

/**
 * Forgets receipts the user discarded. A payment made from one is deleted; another payment stays, without the items the
 * receipt gave it.
 */
export async function deleteReceipts(userId: string, receiptIds: string[]): Promise<void> {
  // In turn with syncReceipts, which may be storing one of them right now.
  await syncInTurn(userId, async () => {
    const own = and(eq(financeReceipts.userId, userId), inArray(financeReceipts.id, receiptIds));
    const receipts = await db.select().from(financeReceipts).where(own);
    for (const { id, budgetId, transactionId } of receipts) {
      if (transactionId !== null && (await hasAccessToBudget(userId, budgetId))) {
        await setReceiptPayment(userId, id, null);
      }
    }
    await db.delete(financeReceipts).where(own);
  });
}

/** Deletes the user's stored receipts. Payments and the items on them stay. */
export async function deleteAllUserReceipts(userId: string): Promise<number> {
  const deleted = await db
    .delete(financeReceipts)
    .where(eq(financeReceipts.userId, userId))
    .returning({ id: financeReceipts.id });
  return deleted.length;
}
