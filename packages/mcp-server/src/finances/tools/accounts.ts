import { HandledError } from '../../shared/errors';
import { z } from 'zod';
import { ToolHandler } from '../../shared/types';
import { toolResponse } from '../../shared/toolsUtils';
import {
  getUserActiveBudget,
  createAccount,
  updateAccount,
  deleteAccount,
  getAccountById,
  addTransaction,
  addCorrectionTransaction,
  getMonthlyPayment,
  getLoanSummaryForAccount,
  buildLoanSummary,
  validateDepositDetails,
  getDepositSummaryForAccount,
} from '@my-hub/shared/services';
import { getAccountDetails } from '@my-hub/shared/types';
import type { AccountDetails } from '@my-hub/shared/constants';
import {
  AccountTypes,
  CARD_LAST_FOUR_PATTERN,
  DepositPayouts,
  DepositRateTypes,
  LentDirections,
  TransactionTypes,
} from '@my-hub/shared/constants';
import { omitUndefined, currentDateString } from '@my-hub/shared/utils';
import { supportedCurrencySchema } from '../../shared/schemas';

// ─── upsert_account ───────────────────────────────────────────────────────────

const bankIdentityFields = {
  bankName: z.string().trim().min(1).optional().describe('Bank that holds the account, e.g. "maib".'),
};

export const UpsertAccountSchema = z.object({
  id: z.number().int().positive().optional().describe('Omit to create a new account.'),
  name: z.string().trim().min(1).optional().describe('Account display name. Required when creating.'),
  type: z
    .enum(AccountTypes)
    .optional()
    .describe(
      'Account type. Required when creating. One of: cash, bank, credit_card, investment, loan, deposit, borrowed_lent, tracking, goal.',
    ),
  currency: supportedCurrencySchema
    .optional()
    .describe(
      'Supported currency code (e.g. EUR, USD, MDL). Balances and transactions of the account are kept in it. ' +
        'Can only be changed while the account has no transactions.',
    ),
  openingBalance: z
    .number()
    .optional()
    .describe('Creates a balance-correction transaction on openingDate. Required together with openingDate.'),
  openingDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe('Date for the opening balance transaction (YYYY-MM-DD). Required when openingBalance is provided.'),
  archived: z.boolean().optional().describe('Archive or unarchive the account.'),
  details: z
    .discriminatedUnion('type', [
      z.object({
        type: z.literal('bank'),
        interestRate: z.number().min(0).optional().describe('Savings interest rate in percent.'),
        savingsGoal: z.number().optional().describe('Savings goal amount.'),
        cardLastFour: z
          .string()
          .regex(CARD_LAST_FOUR_PATTERN)
          .optional()
          .describe(
            'Last four digits of the card, and/or account numbers (IBAN or internal, no spaces) for accounts ' +
              'without a card. Never a full card number. If the card was added to Apple Pay/Google Pay, ' +
              'purchases made by phone can show a different last-4 on the statement — provide ' +
              'each value comma-separated, e.g. "1234,5678" or "1234,22500012345".',
          ),
        cardName: z.string().optional().describe('Card label or nickname.'),
        ...bankIdentityFields,
      }),
      z.object({
        type: z.literal('cash'),
        savingsTarget: z.number().optional().describe('Cash savings target amount.'),
      }),
      z.object({
        type: z.literal('credit_card'),
        creditLimit: z.number().positive().describe('Credit limit amount.'),
        statementDay: z.number().int().min(1).max(31).describe('Statement closing day of month (1–31).'),
        cardLastFour: z
          .string()
          .regex(CARD_LAST_FOUR_PATTERN)
          .optional()
          .describe(
            'Last four digits of the card, and/or account numbers (IBAN or internal, no spaces) for accounts ' +
              'without a card. Never a full card number. If the card was added to Apple Pay/Google Pay, ' +
              'purchases made by phone can show a different last-4 on the statement — provide ' +
              'each value comma-separated, e.g. "1234,5678" or "1234,22500012345".',
          ),
        cardName: z.string().optional().describe('Card label or nickname.'),
        ...bankIdentityFields,
      }),
      z.object({
        type: z.literal('investment'),
        deposited: z.number().describe('Total amount deposited into this investment account.'),
      }),
      z.object({
        type: z.literal('loan'),
        principal: z.number().positive().describe('Original loan principal amount.'),
        interestRate: z
          .number()
          .min(0)
          .describe('Annual interest rate in percent (0 for interest-free installment plans).'),
        termMonths: z.number().int().positive().describe('Loan term in months.'),
        firstPaymentDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe('Date of the first scheduled payment (YYYY-MM-DD); anchors the payment schedule.'),
        linkedItemName: z.string().optional().describe('Optional label for the purchased item.'),
      }),
      z.object({
        type: z.literal('borrowed_lent'),
        counterpartyName: z.string().min(1).describe('Name of the person you borrowed from or lent to.'),
        direction: z.enum(LentDirections).describe('"gave" = you lent money; "received" = you borrowed money.'),
        dueDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('Expected repayment date (YYYY-MM-DD).'),
        settled: z.boolean().optional().default(false).describe('Whether the debt has been settled.'),
      }),
      z.object({
        type: z.literal('goal'),
        targetAmount: z.number().positive().describe('Savings goal target amount.'),
      }),
      z.object({
        type: z.literal('tracking'),
      }),
      z.object({
        type: z.literal('deposit'),
        institution: z.string().trim().min(1).optional(),
        productName: z.string().optional(),
        interestRate: z.number().min(0).optional().describe('Annual nominal rate, percent.'),
        rateType: z.enum(DepositRateTypes).optional(),
        fixedMonths: z.number().int().positive().optional(),
        termMonths: z.number().int().positive().optional(),
        payout: z
          .enum(DepositPayouts)
          .optional()
          .describe('Not editable here — use finances_update_deposit to change payout mid-term.'),
        payoutAccountId: z.number().int().positive().optional(),
        returnAccountId: z.number().int().positive().optional(),
        taxRate: z.number().min(0).max(100).optional(),
        tranches: z.number().int().positive().optional(),
        earlyExitRule: z.string().optional(),
        autoRenew: z.boolean().optional(),
        guaranteeLimit: z.number().positive().optional(),
      }),
    ])
    .optional()
    .describe(
      'Type-specific account details. The "type" field must match the account type. ' +
        'Bank, credit card and deposit edits are partial: only the fields you pass change. ' +
        'Deposits are edit-only: create with finances_add_deposit. ' +
        'Required for: loan (principal, interestRate, termMonths, firstPaymentDate), ' +
        'credit_card (creditLimit, statementDay), ' +
        'borrowed_lent (counterpartyName, direction), ' +
        'goal (targetAmount), ' +
        'investment (deposited).',
    ),
});

export const upsertAccountTool: ToolHandler<typeof UpsertAccountSchema.shape> = async (input, context) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget. Set an active budget in the Hub first.');

  if (input.openingBalance !== undefined && input.openingDate === undefined) {
    throw new HandledError('openingDate is required when openingBalance is provided');
  }
  if (input.openingDate !== undefined && input.openingBalance === undefined) {
    throw new HandledError('openingBalance is required when openingDate is provided');
  }
  if (input.details !== undefined && input.type !== undefined && input.details.type !== input.type) {
    throw new HandledError(`details.type "${input.details.type}" does not match account type "${input.type}"`);
  }

  const DETAILS_REQUIRED: string[] = ['credit_card', 'borrowed_lent', 'goal', 'investment'];

  let account;

  if (input.id !== undefined) {
    const existing = await getAccountById(userId, budget.id, input.id);
    if (!existing) throw new HandledError(`Account id ${input.id} not found`);

    // Partial deposit, bank and credit card details are merged onto the stored ones below; all others are complete.
    let details = input.details as AccountDetails | undefined;
    if (input.details?.type === AccountTypes.Deposit) {
      const current = getAccountDetails('deposit', existing.details);
      if (!current) throw new HandledError('This account is not a deposit — details.type "deposit" does not apply.');
      if (input.details.payout !== undefined) {
        throw new HandledError(
          'Change payout / capitalization with finances_update_deposit (it needs an effectiveDate and keeps earlier history).',
        );
      }
      // Partial edit: merge onto the stored deposit (principal, dates and status are not editable here).
      const merged = { ...current, ...omitUndefined(input.details) };
      await validateDepositDetails(userId, budget.id, merged);
      details = merged;
    } else if (input.details?.type === AccountTypes.Bank || input.details?.type === AccountTypes.CreditCard) {
      const current = getAccountDetails(input.details.type, existing.details);
      details = { ...current, ...omitUndefined(input.details) } as AccountDetails;
    }

    account = await updateAccount(userId, budget.id, input.id, {
      name: input.name,
      type: input.type,
      currency: input.currency,
      archived: input.archived,
      ...(details !== undefined ? { details } : {}),
    });
  } else {
    if (!input.name) throw new HandledError('name is required when creating an account');
    if (!input.type) throw new HandledError('type is required when creating an account');
    if (input.type === AccountTypes.Loan) {
      throw new HandledError(
        'Use the finances_add_loan tool to create loan accounts. ' +
          'It sets the opening balance from the principal automatically.',
      );
    }
    if (input.type === AccountTypes.Deposit) {
      throw new HandledError(
        'Use the finances_add_deposit tool to create deposit accounts. ' +
          'It records the funding transfer from the source account.',
      );
    }
    if (DETAILS_REQUIRED.includes(input.type) && !input.details) {
      throw new HandledError(
        `details is required when creating a "${input.type}" account. ` +
          `Provide a details object with type="${input.type}" and the required fields.`,
      );
    }

    account = await createAccount(userId, budget.id, {
      name: input.name,
      type: input.type,
      currency: input.currency ?? budget.defaultCurrency,
      balance: 0,
      archived: input.archived ?? false,
      details: (input.details ?? null) as AccountDetails | null, // deposit is rejected above
    });
  }

  let openingTx = null;
  if (input.openingBalance !== undefined && input.openingDate !== undefined) {
    const amount = Math.abs(input.openingBalance);
    const txType = input.openingBalance >= 0 ? 'income' : 'expense';
    const date = input.openingDate;

    let tx;
    try {
      tx = await addTransaction(userId, budget.id, {
        type: txType,
        amount,
        date,
        accountId: account.id,
        categoryId: null,
        payeeId: null,
        notes: 'Initial Balance',
        isCorrection: true,
        source: 'mcp',
      });
    } catch (err) {
      // Don't leave a half-created account behind when its opening balance can't be recorded.
      if (input.id === undefined) await deleteAccount(userId, budget.id, account.id);
      throw err;
    }

    openingTx = {
      transactionId: tx.id,
      type: txType,
      amount: input.openingBalance,
      date,
      balanceAfter: tx.fromAccountBalanceAfter,
    };
  }

  const finalAccount = openingTx != null ? await getAccountById(userId, budget.id, account.id) : account;

  const loanSummary =
    finalAccount!.type === AccountTypes.Loan ? await getLoanSummaryForAccount(userId, budget.id, finalAccount!) : null;

  const depositSummary =
    finalAccount!.type === AccountTypes.Deposit
      ? await getDepositSummaryForAccount(userId, budget.id, finalAccount!)
      : null;

  return toolResponse({
    id: finalAccount!.id,
    name: finalAccount!.name,
    type: finalAccount!.type,
    currency: finalAccount!.currency,
    balance: finalAccount!.balance,
    archived: finalAccount!.archived,
    ...(openingTx ? { openingTransaction: openingTx } : {}),
    ...(loanSummary ? { loanSummary } : {}),
    ...(depositSummary ? { depositSummary } : {}),
  });
};

// ─── add_loan ────────────────────────────────────────────────────────────────

export const AddLoanSchema = z.object({
  name: z.string().trim().min(1).describe('Account display name (e.g. "Car loan", "iPhone installment").'),
  currency: supportedCurrencySchema
    .optional()
    .describe('Supported currency code (e.g. EUR, USD, MDL). Defaults to the budget default currency.'),
  principal: z.number().positive().describe('Original loan amount disbursed.'),
  interestRate: z
    .number()
    .min(0)
    .describe('Annual interest rate in percent. Use 0 for interest-free installment plans.'),
  termMonths: z.number().int().positive().describe('Total loan term in months.'),
  firstPaymentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe(
      'Date of the first scheduled payment (YYYY-MM-DD); anchors the payment schedule. ' +
        'Also used as the date of the initial-balance transaction.',
    ),
  linkedItemName: z.string().optional().describe('Optional label for the purchased item (e.g. "iPhone 15 Pro").'),
});

export const addLoanTool: ToolHandler<typeof AddLoanSchema.shape> = async (input, context) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget. Set an active budget in the Hub first.');

  const account = await createAccount(userId, budget.id, {
    name: input.name,
    type: AccountTypes.Loan,
    currency: input.currency ?? budget.defaultCurrency,
    balance: 0,
    archived: false,
    details: {
      type: 'loan',
      principal: input.principal,
      interestRate: input.interestRate,
      termMonths: input.termMonths,
      firstPaymentDate: input.firstPaymentDate,
      ...(input.linkedItemName !== undefined ? { linkedItemName: input.linkedItemName } : {}),
    },
  });

  await addTransaction(userId, budget.id, {
    type: TransactionTypes.Expense,
    amount: input.principal,
    date: input.firstPaymentDate,
    accountId: account.id,
    categoryId: null,
    payeeId: null,
    notes: 'Initial Balance',
    isCorrection: true,
    source: 'mcp',
  });

  const monthlyRate = input.interestRate / 100 / 12;
  const loanSummary = buildLoanSummary(getAccountDetails('loan', account.details), 0, currentDateString());
  return toolResponse(
    omitUndefined({
      id: account.id,
      name: account.name,
      type: account.type,
      currency: account.currency,
      principal: input.principal,
      interestRate: input.interestRate,
      termMonths: input.termMonths,
      firstPaymentDate: input.firstPaymentDate,
      monthlyPayment: Math.round(getMonthlyPayment(input.principal, monthlyRate, input.termMonths) * 100) / 100,
      linkedItemName: input.linkedItemName,
      loanSummary,
    }),
  );
};

// ─── correct_account_balance ──────────────────────────────────────────────────

export const CorrectAccountBalanceSchema = z.object({
  accountId: z
    .number()
    .int()
    .positive()
    .describe('ID of the account to correct. Use finances_list_context to look up the account ID.'),
  targetBalance: z
    .number()
    .describe(
      'The correct current balance the account should have. ' +
        'Do NOT pre-compute the delta — send the actual balance value and the system will derive the correction amount atomically from the live database balance.',
    ),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe('Date of the correction (YYYY-MM-DD).'),
  notes: z
    .string()
    .optional()
    .describe('Optional note to attach to the correction transaction. Defaults to "Balance Correction".'),
});

export const correctAccountBalanceTool: ToolHandler<typeof CorrectAccountBalanceSchema.shape> = async (
  input,
  context,
) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget. Set an active budget in the Hub first.');

  const result = await addCorrectionTransaction(userId, budget.id, {
    accountId: input.accountId,
    targetBalance: input.targetBalance,
    date: input.date,
    notes: input.notes ?? 'Balance Correction',
    source: 'mcp',
  });

  if (result == null) {
    throw new HandledError('The account balance already matches the target — no correction needed.');
  }

  return toolResponse({
    transactionId: result.transaction.id,
    currency: result.currency,
    correctionAmount: result.correctionAmount,
    type: result.type,
    targetBalance: input.targetBalance,
    balanceAfter: result.transaction.fromAccountBalanceAfter,
    // Signed, in the budget currency at the correction-date rate.
    correctionAmountInDefaultCurrency: result.correctionAmountInDefaultCurrency,
    defaultCurrency: budget.defaultCurrency,
    date: input.date,
  });
};
