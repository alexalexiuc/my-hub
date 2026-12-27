/**
 * Payments labelled "check" (a guessed or missing category, or a shop known only by the bank's spelling) are settled
 * with the items of their receipt
 * - takePaymentsToCheck(userId) — what to ask about the user's payments that got a receipt; each receipt is taken once
 * - settleCheckedPayment(userId, question, answer) — sets the category, merges the payee into the right one, removes the label
 * - returnPaymentToCheck(receiptId) — it could not be asked now, so it is taken again later
 * Types: CheckQuestion, CheckAnswer
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import {
  financeCategories,
  financeGroups,
  financePayees,
  financeReceipts,
  financeTransactions,
} from '../../db/schema/finances';
import { PaymentLabels, TransactionTypes } from '../../constants/finances';
import type { ReceiptLineItem } from '../../types';
import { hasAccessToBudget } from './budgets';
import { getCategories } from './categories';
import { mergePayees } from './payees';
import { getTransactionById, updateTransaction } from './transactions';

/** Asked at once; more wait for the next time. */
const BATCH = 5;
const MAX_PAYEES = 40;

export interface CheckQuestion {
  receiptId: string;
  transactionId: number;
  budgetId: number;
  shop: string | null;
  company: string | null;
  /** As the bank writes it. */
  merchant: string | null;
  items: ReceiptLineItem[];
  /** The guess, if there is one. */
  category: string | null;
  categories: { id: number; name: string }[];
  /** Payees the shop could be; empty when its payee is not in doubt. */
  payees: { id: number; name: string }[];
}

export interface CheckAnswer {
  categoryId: number | null;
  payeeId: number | null;
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];

/** Payees that share a word with one of the names, the ones sharing most first. */
async function similarPayees(budgetId: number, names: (string | null)[], exceptId: number) {
  const wanted = new Set(names.flatMap(name => words(name ?? '')));
  const payees = await db
    .select({ id: financePayees.id, name: financePayees.name, aliases: financePayees.aliases })
    .from(financePayees)
    .where(eq(financePayees.budgetId, budgetId));
  return payees
    .filter(p => p.id !== exceptId)
    .map(p => ({
      id: p.id,
      name: p.name,
      n: new Set(words([p.name, ...p.aliases].join(' '))).intersection(wanted).size,
    }))
    .filter(p => p.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, MAX_PAYEES)
    .map(({ id, name }) => ({ id, name }));
}

/** The user's payments labelled "check" that have a receipt with items. Taking one marks its receipt as tried. */
export async function takePaymentsToCheck(userId: string): Promise<CheckQuestion[]> {
  const open = await db
    .select({ id: financeReceipts.id })
    .from(financeReceipts)
    .innerJoin(financeTransactions, eq(financeTransactions.id, financeReceipts.transactionId))
    .where(
      and(
        eq(financeReceipts.userId, userId),
        isNull(financeReceipts.checkTriedAt),
        sql`jsonb_array_length(${financeReceipts.details}->'items') > 0`,
        eq(financeTransactions.type, TransactionTypes.Expense),
        sql`${financeTransactions.labels} @> ${JSON.stringify([PaymentLabels.Check])}::jsonb`,
      ),
    )
    .limit(BATCH);
  if (open.length === 0) return [];
  const taken = await db
    .update(financeReceipts)
    .set({ checkTriedAt: new Date() })
    .where(
      and(
        inArray(
          financeReceipts.id,
          open.map(r => r.id),
        ),
        isNull(financeReceipts.checkTriedAt),
      ),
    )
    .returning();

  const questions: CheckQuestion[] = [];
  for (const receipt of taken) {
    const { budgetId, transactionId } = receipt;
    if (transactionId === null || !(await hasAccessToBudget(userId, budgetId))) continue;
    const payment = await getTransactionById(userId, budgetId, transactionId);
    if (!payment) continue;
    const [payee] = payment.payeeId
      ? await db.select().from(financePayees).where(eq(financePayees.id, payment.payeeId))
      : [];
    const merchant = payment.extras?.extra?.merchant;
    const bankName = typeof merchant === 'string' ? merchant : null;
    const categories = await db
      .select({ id: financeCategories.id, name: financeCategories.name, group: financeGroups.name })
      .from(financeCategories)
      .leftJoin(financeGroups, eq(financeGroups.id, financeCategories.groupId))
      .where(and(eq(financeCategories.budgetId, budgetId), isNull(financeCategories.archivedAt)));
    questions.push({
      receiptId: receipt.id,
      transactionId,
      budgetId,
      shop: receipt.shop,
      company: receipt.company,
      merchant: bankName,
      items: receipt.details.items,
      category: categories.find(c => c.id === payment.categoryId)?.name ?? null,
      categories: categories.map(c => ({ id: c.id, name: c.group ? `${c.group} > ${c.name}` : c.name })),
      payees:
        payee && same(payee.name, bankName)
          ? await similarPayees(budgetId, [receipt.shop, receipt.company, bankName], payee.id)
          : [],
    });
  }
  return questions;
}

/**
 * Writes the answer to the payment, unless the user removed the label meanwhile. Without a category the label stays.
 * The payee is merged only while it is still the one made from the bank's spelling, which becomes an alias.
 */
export async function settleCheckedPayment(userId: string, q: CheckQuestion, answer: CheckAnswer): Promise<void> {
  const payment = await getTransactionById(userId, q.budgetId, q.transactionId);
  if (!payment?.labels.includes(PaymentLabels.Check)) return;

  if (payment.payeeId !== null && q.payees.some(p => p.id === answer.payeeId)) {
    const [current] = await db.select().from(financePayees).where(eq(financePayees.id, payment.payeeId));
    if (current && current.id !== answer.payeeId && same(current.name, q.merchant)) {
      await mergePayees(userId, q.budgetId, answer.payeeId!, [current.id]);
    }
  }

  const categories = await getCategories(userId, q.budgetId);
  const category = categories.find(c => c.id === answer.categoryId);
  if (!category) return;
  const extras = payment.extras ?? { kind: 'manual' };
  await updateTransaction(userId, q.budgetId, q.transactionId, {
    categoryId: category.id,
    labels: payment.labels.filter(label => label !== PaymentLabels.Check),
    // Tells a category chosen from the items apart from the user's own, for a later review.
    extras: { ...extras, extra: { ...extras.extra, categoryFrom: 'receipt' } },
  });
}

/** Lets a payment be asked about again, after the question could not be sent. */
export async function returnPaymentToCheck(receiptId: string): Promise<void> {
  await db.update(financeReceipts).set({ checkTriedAt: null }).where(eq(financeReceipts.id, receiptId));
}
