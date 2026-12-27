/**
 * Payments from parsed bank messages
 * - addBankPayments(userId, payments) — adds each one once to the account its card belongs to; says per payment whether it was added, was there already or could not be added
 * The category is the payee's usual one. A shop that is not known by name or alias gets a payee with the bank's spelling,
 * no category and the label "check"; merging that payee into the right one teaches the spelling.
 * Types: BankPaymentInput, BankPaymentResult
 */
import { and, eq, gte, lte, or } from 'drizzle-orm';
import { db } from '../../db/client';
import { financeAccounts, financeTransactions } from '../../db/schema/finances';
import {
  PaymentLabels,
  RECEIPT_EXTRAS_SOURCE,
  TransactionSources,
  TransactionTypes,
  type SupportedCurrency,
} from '../../constants/finances';
import { createQueue, findBankAccounts, omitNullish, shiftDateStr, UserInputError } from '../../utils';
import type { FinanceAccount, ManualTransactionDetails } from '../../types';
import { getAccounts } from './accounts';
import { getUserActiveBudget } from './budgets';
import { findPayeeByNameOrAlias, getUsualCategory, upsertPayee } from './payees';
import { paymentPurchase } from './receipt-links';
import { addTransaction } from './transactions';

interface BankMessage {
  /** Identifies the bank message, so it is never added twice. */
  id: string;
  bank: string;
  date: string;
  /** HH:MM */
  time: string;
  amount: number;
  currency: SupportedCurrency;
}

export type BankPaymentInput = BankMessage &
  (
    | {
        kind: 'card_purchase';
        /** Last four digits. */
        card: string;
        merchant: string;
        /** Shown only, e.g. "2.38 MDL": the amount is always the full price. */
        cashback?: string | undefined;
      }
    | { kind: 'transfer_to_card'; fromAccount: string; toCard: string }
    | {
        /** Collected cashback paid into the account: income. */
        kind: 'cashback_payout';
        account: string;
      }
  );

export interface BankPaymentResult {
  id: string;
  status: 'added' | 'exists' | 'failed';
  reason?: string;
}

const CASHBACK_PAYEE = 'Cashback';

const PaymentTypes = {
  card_purchase: TransactionTypes.Expense,
  transfer_to_card: TransactionTypes.Transfer,
  cashback_payout: TransactionTypes.Income,
} as const;

const inTurn = createQueue();

function oneAccount(accounts: FinanceAccount[], number: string, bank?: string): FinanceAccount {
  const [account, another] = findBankAccounts(accounts, number, bank);
  if (!account) throw new UserInputError(`No account has the number ${number}`);
  if (another) throw new UserInputError(`More than one account has the number ${number}`);
  return account;
}

/**
 * Whether the payment is in the account already: from the same message, or entered by hand. An entry by hand with
 * another known shop is another payment; when the shop is not known yet, the same amount is taken for the same one.
 */
async function isKnown(budgetId: number, p: BankPaymentInput, accountId: number, payeeId: number | null) {
  const type = PaymentTypes[p.kind];
  const rows = await db
    .select({
      type: financeTransactions.type,
      date: financeTransactions.date,
      amount: financeTransactions.amount,
      currency: financeAccounts.currency,
      payeeId: financeTransactions.payeeId,
      extras: financeTransactions.extras,
    })
    .from(financeTransactions)
    .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.accountId))
    .where(
      and(
        eq(financeTransactions.budgetId, budgetId),
        or(eq(financeTransactions.accountId, accountId), eq(financeTransactions.toAccountId, accountId)),
        gte(financeTransactions.date, shiftDateStr(p.date, -1)),
        lte(financeTransactions.date, shiftDateStr(p.date, 1)),
      ),
    );
  return rows.some(row => {
    const notificationId = row.extras?.extra?.notificationId;
    if (notificationId !== undefined) return notificationId === p.id;
    // One made from a receipt gives way to the bank's entry once this is added (matchReceipts).
    if (row.type !== type || row.extras?.source === RECEIPT_EXTRAS_SOURCE) return false;
    const sameAmount = paymentPurchase(row).amounts.some(
      a => a.currency === p.currency && Math.abs(a.value - p.amount) < 0.005,
    );
    return sameAmount && (payeeId === null || row.payeeId === null || row.payeeId === payeeId);
  });
}

async function addOne(userId: string, budgetId: number, accounts: FinanceAccount[], p: BankPaymentInput) {
  const extras = (card: string, extra: Record<string, string>): ManualTransactionDetails => ({
    kind: 'manual',
    source: TransactionSources.api,
    time: p.time,
    cardHint: `*${card}`,
    extra: { notificationId: p.id, ...extra },
  });
  const common = { amount: p.amount, amountCurrency: p.currency, date: p.date, source: TransactionSources.api };

  if (p.kind === 'transfer_to_card') {
    const from = oneAccount(accounts, p.fromAccount, p.bank);
    const to = oneAccount(accounts, p.toCard);
    if (await isKnown(budgetId, p, from.id, null)) return false;
    await addTransaction(userId, budgetId, {
      ...common,
      type: TransactionTypes.Transfer,
      accountId: from.id,
      toAccountId: to.id,
      notes: `Transfer ${from.name} to ${to.name}`,
      labels: [PaymentLabels.Auto],
      extras: extras(p.toCard, {}),
    });
    return true;
  }

  const isPurchase = p.kind === 'card_purchase';
  const number = isPurchase ? p.card : p.account;
  const payeeName = isPurchase ? p.merchant : CASHBACK_PAYEE;
  const type = PaymentTypes[p.kind];
  const account = oneAccount(accounts, number, p.bank);
  const known = await findPayeeByNameOrAlias(userId, budgetId, payeeName);
  if (await isKnown(budgetId, p, account.id, known?.id ?? null)) return false;
  const payee = known ?? (await upsertPayee(userId, budgetId, payeeName));
  const { categoryId, sure } = await getUsualCategory(budgetId, payee.id, type);
  await addTransaction(userId, budgetId, {
    ...common,
    type,
    accountId: account.id,
    payeeId: payee.id,
    categoryId,
    notes: payee.name,
    labels: sure ? [PaymentLabels.Auto] : [PaymentLabels.Auto, PaymentLabels.Check],
    extras: extras(number, isPurchase ? { merchant: p.merchant, ...omitNullish({ cashback: p.cashback }) } : {}),
  });
  return true;
}

/** Adds the payments to the user's active budget. One that can't be added doesn't stop the others. */
export async function addBankPayments(userId: string, payments: BankPaymentInput[]): Promise<BankPaymentResult[]> {
  // One at a time per user, so the same message sent twice at once is still added once.
  return inTurn(userId, async () => {
    const budget = await getUserActiveBudget(userId);
    if (!budget) throw new UserInputError('There is no active budget');
    const accounts = await getAccounts(userId, budget.id);
    const results: BankPaymentResult[] = [];
    for (const p of payments) {
      try {
        results.push({ id: p.id, status: (await addOne(userId, budget.id, accounts, p)) ? 'added' : 'exists' });
      } catch (err) {
        if (!(err instanceof UserInputError)) throw err;
        results.push({ id: p.id, status: 'failed', reason: err.message });
      }
    }
    return results;
  });
}
