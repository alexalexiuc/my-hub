import { z } from 'zod';
import { route, routeHttpError, created } from '@/lib/api/route';
import {
  getAccounts,
  getNetWorthHistory,
  getAvailabilityPreferences,
  isIncludedInAvailable,
  createAccount,
  addTransaction,
  getUserActiveBudget,
  getLoanCardBalance,
  getDepositSummaryForAccount,
  openDeposit,
  getAccountsCashflow,
  convertBalanceToDefaultCurrency,
} from '@my-hub/shared/services';
import {
  AccountTypes,
  CARD_LAST_FOUR_PATTERN,
  LentDirections,
  TransactionTypes,
  CASHFLOW_ACCOUNT_TYPES,
  DepositStatuses,
} from '@my-hub/shared/constants';
import type { AccountType } from '@my-hub/shared/constants';
import type {
  AccountDetails as StoredAccountDetails,
  BankAccountDetails,
  CreditCardAccountDetails,
  GoalAccountDetails,
  InvestmentAccountDetails,
  LoanAccountDetails,
  DepositAccountDetails,
  BorrowedLentAccountDetails,
  CashAccountDetails,
} from '@my-hub/shared/types';
import { getAccountDetails } from '@my-hub/shared/types';
import { monthToDateRange, dateToString, isLiabilityAccount } from '@my-hub/shared/utils';
import { supportedCurrencySchema } from '../currency.schema';
import { balanceConversionSchema } from '../money.schema';
import { depositDetailsFields, depositSummarySchema } from '../deposit.schema';

export const accountDetailsSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal(AccountTypes.Bank),
    interestRate: z.number().optional(),
    savingsGoal: z.number().optional(),
    cardLastFour: z.string().regex(CARD_LAST_FOUR_PATTERN).optional(),
    cardName: z.string().optional(),
    bankName: z.string().trim().optional(),
    accountNumber: z.string().trim().optional(),
  }),
  z.object({ type: z.literal(AccountTypes.Cash), savingsTarget: z.number().optional() }),
  z.object({
    type: z.literal(AccountTypes.CreditCard),
    creditLimit: z.number(),
    statementDay: z.number().int().min(1).max(31),
    cardLastFour: z.string().regex(CARD_LAST_FOUR_PATTERN).optional(),
    cardName: z.string().optional(),
    bankName: z.string().trim().optional(),
    accountNumber: z.string().trim().optional(),
  }),
  z.object({ type: z.literal(AccountTypes.Investment), deposited: z.number() }),
  z.object({
    type: z.literal(AccountTypes.Loan),
    principal: z.number(),
    interestRate: z.number(),
    termMonths: z.number().int(),
    firstPaymentDate: z.string(),
    linkedItemName: z.string().optional(),
  }),
  z.object({
    type: z.literal(AccountTypes.Deposit),
    ...depositDetailsFields,
    status: z.enum(DepositStatuses).optional(),
  }),
  z.object({
    type: z.literal(AccountTypes.BorrowedLent),
    counterpartyName: z.string(),
    direction: z.enum(LentDirections),
    dueDate: z.string().optional(),
    settled: z.boolean(),
  }),
  z.object({ type: z.literal(AccountTypes.Goal), targetAmount: z.number() }),
  z.object({ type: z.literal(AccountTypes.Tracking) }),
]);

export const accountItemSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    description: z.string().nullable().optional(),
    type: z.enum(AccountTypes),
    currency: supportedCurrencySchema,
    /** In the account's own currency. */
    balance: z.number(),
    /** Only for accounts not in the budget currency: balance at the current rate, with that rate and its date. */
    defaultCurrencyValue: balanceConversionSchema.optional(),
    archived: z.boolean(),
    creditLimit: z.number().optional(),
    statementDay: z.number().optional(),
    cardLastFour: z.string().optional(),
    cardName: z.string().optional(),
    bankName: z.string().optional(),
    accountNumber: z.string().optional(),
    targetAmount: z.number().optional(),
    deposited: z.number().optional(),
    principal: z.number().optional(),
    interestRate: z.number().optional(),
    termMonths: z.number().optional(),
    firstPaymentDate: z.string().optional(),
    linkedItemName: z.string().optional(),
    institution: z.string().optional(),
    productName: z.string().optional(),
    instrument: z.string().optional(),
    rateType: z.string().optional(),
    startDate: z.string().optional(),
    payout: z.string().optional(),
    payoutAccountId: z.number().int().optional(),
    returnAccountId: z.number().int().optional(),
    taxRate: z.number().optional(),
    tranches: z.number().int().optional(),
    guaranteeLimit: z.number().optional(),
    earlyExitRule: z.string().optional(),
    autoRenew: z.boolean().optional(),
    depositStatus: z.string().optional(),
    depositSummary: depositSummarySchema.optional(),
    counterpartyName: z.string().optional(),
    direction: z.enum(LentDirections).optional(),
    dueDate: z.string().optional(),
    settled: z.boolean().optional(),
    includedInAvailable: z.boolean(),
    showOnWidget: z.boolean(),
    widgetSortOrder: z.number().int(),
    monthIncome: z.number().optional(),
    monthExpenses: z.number().optional(),
    amortizationSummary: z
      .object({
        monthlyPayment: z.number(),
        paymentsMade: z.number().int(),
        paymentsRemaining: z.number().int(),
        remainingPrincipal: z.number(),
        totalInterestPaid: z.number(),
        totalInterestRemaining: z.number(),
        totalCost: z.number(),
        scheduledPayoffDate: z.string(),
      })
      .optional(),
  })
  .loose();

export const accountCreateSchema = z.object({
  name: z.string().trim().min(1, 'name is required'),
  description: z.string().trim().optional(),
  type: z.enum(Object.values(AccountTypes) as [string, ...string[]], { error: 'Invalid account type' }),
  currency: supportedCurrencySchema,
  openingBalance: z.number().optional(),
  details: accountDetailsSchema.nullable().optional(),
  /** Deposits only: the account the principal is moved from on the start date. */
  fundingSourceAccountId: z.number().int().positive().optional(),
  /** Deposits only: amount leaving the source account in its own currency (required when currencies differ). */
  fundingSourceAmount: z.number().positive().optional(),
});

export const accountsListResponseSchema = z.object({
  currency: supportedCurrencySchema,
  availableBalance: z.number(),
  netWorth: z.number(),
  netWorthHistory: z.array(z.number()),
  accounts: z.array(accountItemSchema),
});

export const accountMutationResponseSchema = z.object({
  account: z.object({ id: z.number().int() }).loose(),
});

export type AccountItem = z.infer<typeof accountItemSchema>;
export type AccountsListData = z.infer<typeof accountsListResponseSchema>;
export type AccountCreateData = z.infer<typeof accountCreateSchema>;
export type AccountDetails = z.infer<typeof accountDetailsSchema>;
export type AccountMutationResponse = z.infer<typeof accountMutationResponseSchema>;

function flattenDetails(type: string, details: unknown): Partial<AccountItem> {
  if (!details || typeof details !== 'object') return {};
  switch (type) {
    case AccountTypes.Bank: {
      const d = details as BankAccountDetails;
      return {
        cardLastFour: d.cardLastFour,
        cardName: d.cardName,
        bankName: d.bankName,
        accountNumber: d.accountNumber,
      };
    }
    case AccountTypes.CreditCard: {
      const d = details as CreditCardAccountDetails;
      return {
        creditLimit: d.creditLimit,
        statementDay: d.statementDay,
        cardLastFour: d.cardLastFour,
        cardName: d.cardName,
        bankName: d.bankName,
        accountNumber: d.accountNumber,
      };
    }
    case AccountTypes.Goal: {
      const d = details as GoalAccountDetails;
      return { targetAmount: d.targetAmount };
    }
    case AccountTypes.Investment: {
      const d = details as InvestmentAccountDetails;
      return { deposited: d.deposited };
    }
    case AccountTypes.Loan: {
      const d = details as LoanAccountDetails;
      return {
        principal: d.principal,
        interestRate: d.interestRate,
        termMonths: d.termMonths,
        firstPaymentDate: d.firstPaymentDate,
        linkedItemName: d.linkedItemName,
      };
    }
    case AccountTypes.Deposit: {
      const d = details as DepositAccountDetails;
      return {
        institution: d.institution,
        productName: d.productName,
        instrument: d.instrument,
        principal: d.principal,
        interestRate: d.interestRate,
        rateType: d.rateType,
        termMonths: d.termMonths,
        startDate: d.startDate,
        payout: d.payout,
        payoutAccountId: d.payoutAccountId,
        returnAccountId: d.returnAccountId,
        taxRate: d.taxRate,
        tranches: d.tranches,
        guaranteeLimit: d.guaranteeLimit,
        earlyExitRule: d.earlyExitRule,
        autoRenew: d.autoRenew,
        depositStatus: d.status,
      };
    }
    case AccountTypes.BorrowedLent: {
      const d = details as BorrowedLentAccountDetails;
      return { counterpartyName: d.counterpartyName, direction: d.direction, dueDate: d.dueDate, settled: d.settled };
    }
    case AccountTypes.Cash: {
      const d = details as CashAccountDetails;
      return { targetAmount: d.savingsTarget };
    }
    default:
      return {};
  }
}

export const GET = route({ response: accountsListResponseSchema })(async ({ user }) => {
  const budget = await getUserActiveBudget(user.id);
  if (!budget) routeHttpError(404, { error: 'No budget found' });

  const budgetId = budget.id;

  const [rawAccounts, nwHistory, prefs] = await Promise.all([
    getAccounts(user.id, budgetId, { includeArchived: true }),
    getNetWorthHistory(user.id, budgetId, 6),
    getAvailabilityPreferences(user.id, budgetId),
  ]);

  const cashflowAccountIds = rawAccounts
    .filter(account => !account.archived && CASHFLOW_ACCOUNT_TYPES.has(account.type))
    .map(account => account.id);
  const { fromDate: monthStart, toDate: monthEnd } = monthToDateRange(dateToString().slice(0, 7));
  const cashflowPromise = getAccountsCashflow(user.id, budgetId, monthStart, monthEnd, cashflowAccountIds);

  let netWorth = 0;
  let availableBalance = 0;
  const [accountsBase, cashflowByAccount] = await Promise.all([
    Promise.all(
      rawAccounts.map(async account => {
        const isLoan = account.type === AccountTypes.Loan;
        const loanCard = isLoan ? await getLoanCardBalance(user.id, budgetId, account) : null;
        const depositSummary =
          account.type === AccountTypes.Deposit ? await getDepositSummaryForAccount(user.id, budgetId, account) : null;
        const direction = getAccountDetails(AccountTypes.BorrowedLent, account.details)?.direction;
        const isOtherLiability = !isLoan && isLiabilityAccount(account.type, direction);
        // Money borrowed is shown as the positive amount owed, like a loan's remaining principal.
        const isBorrowed = account.type === AccountTypes.BorrowedLent && isOtherLiability;
        const bal = loanCard ? loanCard.balance : isBorrowed ? Math.abs(account.balance) : account.balance;
        const includedInAvailable = isIncludedInAvailable(account.type, prefs.get(account.id) ?? null);
        const isForeign = account.currency !== budget.defaultCurrency;
        // Totals are in the budget currency: foreign balances are converted at the current rate.
        const conversion =
          isForeign && !account.archived
            ? await convertBalanceToDefaultCurrency(bal, account.currency, budget.defaultCurrency, {
                accountId: account.id,
              })
            : null;
        // No rate known at all → left out of the totals (the row still shows its native balance).
        const balDefault = conversion ? (conversion.balanceInDefaultCurrency ?? 0) : bal;
        if (!account.archived) {
          // Loans: positive remaining principal must be subtracted from net worth (it's a liability).
          // Other liabilities and assets keep the existing sign convention.
          netWorth += isLoan || isOtherLiability ? -balDefault : balDefault;
          if (includedInAvailable) availableBalance += isLoan || isOtherLiability ? -balDefault : balDefault;
        }
        return {
          id: account.id,
          name: account.name,
          description: account.description ?? null,
          type: account.type,
          currency: account.currency,
          balance: bal,
          ...(conversion
            ? {
                defaultCurrencyValue: conversion,
              }
            : {}),
          archived: account.archived,
          includedInAvailable,
          showOnWidget: account.showOnWidget,
          widgetSortOrder: account.widgetSortOrder,
          ...flattenDetails(account.type, account.details),
          ...(loanCard ? { amortizationSummary: loanCard.amortizationSummary } : {}),
          ...(depositSummary ? { depositSummary } : {}),
        };
      }),
    ),
    cashflowPromise,
  ]);

  const accounts: AccountItem[] = accountsBase.map(account => {
    const cashflow = cashflowByAccount.get(account.id);
    return {
      ...account,
      ...(cashflow ? { monthIncome: cashflow.income, monthExpenses: cashflow.expenses } : {}),
    };
  });

  const netWorthHistory = nwHistory.length > 0 ? nwHistory.map(s => s.netWorth) : [netWorth];

  const data: AccountsListData = {
    currency: budget.defaultCurrency,
    availableBalance,
    netWorth,
    netWorthHistory,
    accounts,
  };

  return data;
});

export const POST = route({ body: accountCreateSchema, response: accountMutationResponseSchema })(async ({
  user,
  body,
}) => {
  const budget = await getUserActiveBudget(user.id);
  if (!budget) routeHttpError(404, { error: 'No budget found' });

  if (body.type === AccountTypes.Deposit) {
    const details = body.details?.type === AccountTypes.Deposit ? body.details : null;
    if (!details) routeHttpError(400, { error: 'Deposit details are required' });
    if (body.fundingSourceAccountId == null) {
      routeHttpError(400, { error: 'Pick the account the deposit is funded from' });
    }

    const { type: _type, status: _status, ...rest } = details;
    const { account } = await openDeposit(user.id, budget.id, {
      name: body.name.trim(),
      description: body.description,
      currency: body.currency,
      details: rest,
      sourceAccountId: body.fundingSourceAccountId,
      sourceAmount: body.fundingSourceAmount,
    });
    return created({ account });
  }

  const isLoan = body.type === AccountTypes.Loan;
  const openingBal = isLoan ? -((body.details as LoanAccountDetails).principal ?? 0) : (body.openingBalance ?? 0);

  const account = await createAccount(user.id, budget.id, {
    name: body.name.trim(),
    description: body.description?.trim() || null,
    type: body.type as AccountType,
    currency: body.currency,
    balance: 0,
    archived: false,
    details: (body.details ?? null) as StoredAccountDetails | null, // deposits return above
  });

  if (openingBal !== 0) {
    await addTransaction(user.id, budget.id, {
      type: openingBal > 0 ? TransactionTypes.Income : TransactionTypes.Expense,
      accountId: account.id,
      toAccountId: null,
      amount: Math.abs(openingBal),
      date: new Date().toISOString().slice(0, 10),
      categoryId: null,
      payeeId: null,
      notes: 'Initial Balance',
      isCorrection: true,
      extras: null,
    });
  }

  return created({ account });
});
