import { HandledError } from '../../shared/errors';
import { z } from 'zod';
import { ToolHandler } from '../../shared/types';
import { toolResponse } from '../../shared/toolsUtils';
import {
  getUserActiveBudget,
  addTransaction,
  updateTransaction,
  deleteTransaction,
  getTransactionListItems,
  countTransactions,
  checkDuplicateTransaction,
  findPayeeByNameOrAlias,
  upsertPayee,
  getAccountById,
  getCategories,
  getTransactionById,
  getBudgetProgress,
  syncLabels,
  getLoanBalanceSnapshotForAccount,
  getLoanDisplayBalance,
  transferToAmount,
  getOriginalInput,
} from '@my-hub/shared/services';
import { TransactionTypes, TransactionSources, PaymentLabels, AccountTypes } from '@my-hub/shared/constants';
import type { TransactionInsert } from '@my-hub/shared/services';
import type {
  FinanceAccount,
  FinanceTransaction,
  ReceiptTransactionDetails,
  TransactionDetails,
} from '@my-hub/shared/types';
import {
  currentDateString,
  isPayeeRequired,
  omitNullish,
  omitUndefined,
  quoteTransferRate,
  trimOrNull,
  logger,
} from '@my-hub/shared/utils';
import { supportedCurrencySchema } from '../../shared/schemas';

// Loan repayments are recorded as their total amount (principal + interest), so the raw ledger
// balance understates the true remaining principal once the loan carries any interest.
async function resolveDisplayBalance(
  userId: string,
  budgetId: number,
  account: FinanceAccount | null | undefined,
  rawBalance: number,
): Promise<number> {
  if (!account || account.type !== AccountTypes.Loan) return rawBalance;
  const loanSnapshot = await getLoanBalanceSnapshotForAccount(userId, budgetId, account);
  return getLoanDisplayBalance({ balance: rawBalance, details: account.details }, loanSnapshot);
}

function getAccountAvailable(
  acc: { type: string; balance: number; details: unknown } | null | undefined,
): number | null {
  if (!acc) return null;
  if (acc.type === AccountTypes.CreditCard) {
    const creditLimit = (acc.details as { creditLimit?: number } | null)?.creditLimit ?? 0;
    return creditLimit - acc.balance;
  }
  if (acc.type === AccountTypes.Goal) {
    const targetAmount = (acc.details as { targetAmount?: number } | null)?.targetAmount ?? 0;
    return targetAmount - acc.balance;
  }
  return null;
}

/** Account-id → currency lookup that fetches each account at most once per tool call. */
function accountCurrencyLookup(
  userId: string,
  budgetId: number,
  known: Array<Pick<FinanceAccount, 'id' | 'currency'> | null | undefined>,
): (accountId: number) => Promise<string | null> {
  const cache = new Map<number, Promise<string | null>>();
  for (const a of known) if (a) cache.set(a.id, Promise.resolve(a.currency));
  return accountId => {
    let currency = cache.get(accountId);
    if (!currency) {
      currency = getAccountById(userId, budgetId, accountId).then(a => a?.currency ?? null);
      cache.set(accountId, currency);
    }
    return currency;
  };
}

/**
 * Money fields for a tool response: the stored amount in the account currency, its frozen
 * budget-currency reporting value, the original input when it was converted, and both legs of a transfer.
 */
async function describeMoney(
  budgetCurrency: string,
  tx: FinanceTransaction,
  currencyOf: (accountId: number) => Promise<string | null>,
): Promise<Record<string, unknown>> {
  const currency = await currencyOf(tx.accountId);
  const original = getOriginalInput(tx.extras);
  const out: Record<string, unknown> = {
    amount: tx.amount,
    currency,
    reportingAmount: tx.reportingAmount,
    reportingCurrency: budgetCurrency,
    ...(original ? { original: omitNullish(original) } : {}),
  };
  if (tx.type === TransactionTypes.Transfer && tx.toAccountId != null) {
    const toCurrency = await currencyOf(tx.toAccountId);
    const toAmount = transferToAmount(tx);
    out.toAmount = toAmount;
    out.toCurrency = toCurrency;
    const quote =
      currency && toCurrency && currency !== toCurrency
        ? quoteTransferRate(tx.amount, currency, toAmount, toCurrency)
        : null;
    if (quote) out.effectiveRate = { rate: quote.rate, unit: `${quote.quote} per ${quote.base}` };
  }
  return out;
}

// Surfaces the current receipt-item count on every transaction response so a missing
// itemization (e.g. a dropped extras write) is visible immediately instead of requiring
// a manual re-query to notice. Only nudges toward itemizing on expenses — transfers and
// income structurally never carry receipt line items.
function withItemsHint(
  extras: TransactionDetails | null | undefined,
  type: (typeof TransactionTypes)[keyof typeof TransactionTypes],
): { itemsCount: number; suggestion?: string } {
  const items = extras?.kind === 'receipt' ? (extras as ReceiptTransactionDetails).items : undefined;
  const itemsCount = items?.length ?? 0;

  if (itemsCount === 0 && type === TransactionTypes.Expense) {
    return {
      itemsCount,
      suggestion:
        'No itemized line data on this transaction yet. If a receipt is available, call finances_itemize_transaction ' +
        'with the line items to enable price checks, comparisons, and price-evolution tracking.',
    };
  }

  const missingPriceCount = items?.filter(item => item.unitPrice == null && item.totalPrice == null).length ?? 0;
  if (missingPriceCount > 0) {
    return {
      itemsCount,
      suggestion:
        `${missingPriceCount} of ${itemsCount} item(s) are missing price info. ` +
        'If available on the receipt or source, provide unitPrice (or totalPrice) and quantity per item via ' +
        'finances_itemize_transaction. If not available, ask the user whether they can provide it, or leave the items as-is.',
    };
  }

  return { itemsCount };
}

// ─── add_transactions ─────────────────────────────────────────────────────────

const BaseExtrasSchema = z.object({
  source: z.literal('mcp').optional(),
  autofillConfidence: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('0–1 confidence score when the AI auto-suggested a category or payee.'),
  rawInput: z
    .string()
    .optional()
    .describe('Original user message, receipt text, or OCR output this transaction was parsed from.'),
  cardHint: z
    .string()
    .optional()
    .describe('Card identifier from the source, e.g. "Visa *4242". Helps identify which account was charged.'),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .describe(
      'Time of the transaction in HH:MM 24-hour format (timezone-agnostic). Populate from the receipt when available.',
    ),
});

const ReceiptLineItemSchema = z.object({
  name: z.string().min(1),
  quantity: z.number().positive().optional(),
  unit: z.string().optional().describe('Unit of measure, e.g. "kg", "pcs", "l".'),
  unitPrice: z.number().positive().optional(),
  totalPrice: z.number().positive().optional(),
  categoryHint: z
    .string()
    .optional()
    .describe(
      'AI-suggested category for this line item; informational only — does not affect the transaction categoryId.',
    ),
});

// Optional structured metadata for AI-assisted inserts.
// The server infers kind: receipt when any receipt-specific fields are present,
// otherwise manual.
const TransactionExtrasSchema = BaseExtrasSchema.extend({
  payeeAddress: z.string().optional(),
  receiptNumber: z.string().optional(),
  taxAmount: z
    .number()
    .optional()
    .describe(
      'Tax amount in the same currency as the transaction amount (i.e. the receipt currency, not the account currency).',
    ),
  tipAmount: z
    .number()
    .optional()
    .describe(
      'Tip amount in the same currency as the transaction amount (i.e. the receipt currency, not the account currency).',
    ),
  deliveryAmount: z
    .number()
    .optional()
    .describe(
      'Delivery fee amount, when the receipt is for a delivery order (e.g. food delivery), in the same currency as the transaction amount (i.e. the receipt currency, not the account currency).',
    ),
  discountAmount: z
    .number()
    .optional()
    .describe(
      'Discount amount in the same currency as the transaction amount (i.e. the receipt currency, not the account currency).',
    ),
  items: z.array(ReceiptLineItemSchema).optional(),
  extra: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Freeform key-value bag for fields not covered by the schema above.'),
});

const TransactionItemSchema = z
  .object({
    type: z.enum(TransactionTypes),
    amount: z.number().positive(),
    currency: supportedCurrencySchema
      .optional()
      .describe(
        'Currency of `amount` when it differs from the account currency (e.g. "RON" paid from a EUR account, "USD" charged to an MDL card). ' +
          'Omit when the amount is already in the account currency. The stored amount is always converted into the account currency; ' +
          'the original amount, currency and rate are kept as metadata.',
      ),
    rate: z
      .number()
      .positive()
      .optional()
      .describe(
        'Exchange rate applied by the bank/exchange office: 1 unit of `currency` = rate units of the account currency ' +
          '(e.g. 17.4669 for "24 USD @ 17.4669" on an MDL account). Requires `currency`. ' +
          'Omit to use the market rate for the transaction date.',
      ),
    toAmount: z
      .number()
      .positive()
      .optional()
      .describe(
        'Transfers only: amount received by the destination account, in the destination account currency ' +
          '(e.g. 300 when 6033.03 MDL buys 300 EUR). Required when the two accounts have different currencies, ' +
          'unless `currency` equals the destination currency (then `amount` is what arrives). Omit for same-currency transfers.',
      ),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe('Transaction date in YYYY-MM-DD format. Defaults to today if omitted.'),
    toAccountId: z.number().int().positive().optional(),
    categoryId: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        'Optional category ID for this transaction. Supported for all transaction types including transfers. ' +
          'Use finances_list_context to find available category IDs.',
      ),
    payeeName: z.string().min(1).optional(),
    notes: z
      .string()
      .min(1)
      .describe(
        'Human-readable description shown in the UI. For AI-entered transactions, use a plain-language summary.',
      ),
    labels: z.array(z.string().min(1)).optional(),
    isCorrection: z
      .boolean()
      .optional()
      .describe(
        'Mark as a balance-correction entry (e.g. reconciliation adjustment). Corrections are excluded from spending and cashflow reports.',
      ),
    refundOfTransactionId: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        'Income only: id of the expense this money gives back (a friend paying their share, a shop refund). ' +
          'Reports then subtract it from that expense (its category and month) instead of counting it as income. ' +
          'Find the expense with finances_query_transactions first.',
      ),
    extras: TransactionExtrasSchema.optional().describe(
      'Structured AI metadata. kind (receipt vs manual) is inferred automatically: ' +
        'receipt when any of payeeAddress/receiptNumber/taxAmount/tipAmount/deliveryAmount/discountAmount/items is set, otherwise manual.',
    ),
  })
  .superRefine((item, ctx) => {
    if (item.type === TransactionTypes.Transfer && item.toAccountId == null) {
      ctx.addIssue({
        code: 'custom',
        path: ['toAccountId'],
        message: 'toAccountId is required for transfer transactions',
      });
    }

    if (item.type !== TransactionTypes.Transfer && item.toAccountId != null) {
      ctx.addIssue({
        code: 'custom',
        path: ['toAccountId'],
        message: 'toAccountId can only be set for transfer transactions',
      });
    }

    if (item.type !== TransactionTypes.Transfer && item.toAmount != null) {
      ctx.addIssue({
        code: 'custom',
        path: ['toAmount'],
        message: 'toAmount can only be set for transfer transactions',
      });
    }

    if (item.rate != null && item.currency == null) {
      ctx.addIssue({
        code: 'custom',
        path: ['rate'],
        message: 'rate requires currency (the currency the rate converts from)',
      });
    }
  });

export const AddTransactionsSchema = z.object({
  accountId: z
    .number()
    .int()
    .positive()
    .describe(
      'The account all transactions in this batch are recorded against. ' +
        'Use finances_list_context to find available account IDs.',
    ),
  transactions: z.array(TransactionItemSchema).min(1).max(50),
  createPayee: z
    .boolean()
    .optional()
    .describe(
      'When true, automatically create any payee that cannot be found by name or alias, ' +
        'instead of returning a payee_not_found error. ' +
        'The new payee is created using the exact payeeName provided in the transaction item.',
    ),
});

export const addTransactionsTool: ToolHandler<typeof AddTransactionsSchema.shape> = async (input, context) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget. Set an active budget in the Hub first.');

  const account = await getAccountById(userId, budget.id, input.accountId);
  if (!account) throw new HandledError(`Account ${input.accountId} not found`);

  const results: Array<Record<string, unknown>> = [];
  const currencyOf = accountCurrencyLookup(userId, budget.id, [account]);
  let lastBalanceAfter: number | null = null;
  const categoryMonthsUsed = new Map<number, Set<string>>();
  let categoryTargetsById: Map<number, number | null> | null = null;

  const getCategoryTargetsById = async (): Promise<Map<number, number | null>> => {
    if (categoryTargetsById == null) {
      const categories = await getCategories(userId, budget.id);
      categoryTargetsById = new Map(categories.map(category => [category.id, category.monthlyTarget ?? null]));
    }

    return categoryTargetsById;
  };

  for (let i = 0; i < input.transactions.length; i++) {
    const item = input.transactions[i]!;

    try {
      const date = item.date ?? currentDateString();

      let payeeId: number | null = null;
      const trimmedPayeeName = item.payeeName?.trim();
      if (isPayeeRequired(item.type) && trimmedPayeeName) {
        const resolvedPayee = await findPayeeByNameOrAlias(userId, budget.id, trimmedPayeeName);
        if (resolvedPayee == null) {
          if (input.createPayee) {
            const newPayee = await upsertPayee(userId, budget.id, trimmedPayeeName);
            payeeId = newPayee.id;
          } else {
            return toolResponse({
              error: {
                code: 'payee_not_found',
                message: `Payee not found: ${trimmedPayeeName}`,
                normalizedName: trimmedPayeeName.toLowerCase(),
                requirePayeeCreation: true,
              },
            });
          }
        } else {
          payeeId = resolvedPayee.id;
        }
      }

      const resolvedCategoryId = item.categoryId ?? null;

      const amountCurrency = item.currency?.toUpperCase();

      const hasReceiptDetails =
        item.extras != null &&
        (item.extras.payeeAddress != null ||
          item.extras.receiptNumber != null ||
          item.extras.taxAmount != null ||
          item.extras.tipAmount != null ||
          item.extras.deliveryAmount != null ||
          item.extras.discountAmount != null ||
          item.extras.items != null);

      const hasBaseDetails =
        item.extras != null &&
        (item.extras.source != null ||
          item.extras.autofillConfidence != null ||
          item.extras.rawInput != null ||
          item.extras.cardHint != null ||
          item.extras.extra != null ||
          amountCurrency != null);

      let inferredExtras: TransactionInsert['extras'] = null;
      if ((item.extras != null && (hasReceiptDetails || hasBaseDetails)) || amountCurrency != null) {
        if (hasReceiptDetails) {
          inferredExtras = omitUndefined({
            kind: 'receipt',
            source: item.extras?.source ?? 'mcp',
            autofillConfidence: item.extras?.autofillConfidence,
            rawInput: item.extras?.rawInput,
            cardHint: item.extras?.cardHint,
            time: item.extras?.time,
            payeeAddress: item.extras?.payeeAddress,
            receiptNumber: item.extras?.receiptNumber,
            taxAmount: item.extras?.taxAmount,
            tipAmount: item.extras?.tipAmount,
            deliveryAmount: item.extras?.deliveryAmount,
            discountAmount: item.extras?.discountAmount,
            items: item.extras?.items,
            extra: item.extras?.extra,
          }) as TransactionInsert['extras'];
        } else {
          inferredExtras = omitUndefined({
            kind: 'manual',
            source: item.extras?.source ?? 'mcp',
            autofillConfidence: item.extras?.autofillConfidence,
            rawInput: item.extras?.rawInput,
            cardHint: item.extras?.cardHint,
            time: item.extras?.time,
            extra: item.extras?.extra,
          }) as TransactionInsert['extras'];
        }
      }

      const labels = item.labels ?? [];
      const tx = await addTransaction(userId, budget.id, {
        type: item.type,
        amount: item.amount,
        date,
        accountId: input.accountId,
        toAccountId: item.toAccountId ?? null,
        categoryId: resolvedCategoryId,
        payeeId,
        notes: item.notes,
        labels,
        isCorrection: item.isCorrection ?? false,
        refundOfTransactionId: item.refundOfTransactionId ?? null,
        source: 'mcp',
        amountCurrency,
        rate: item.rate,
        toAmount: item.toAmount,
        extras: inferredExtras,
      });

      // Checked after insert so the comparison uses the stored (account-currency) amount.
      const duplicate = await checkDuplicateTransaction(userId, budget.id, {
        accountId: input.accountId,
        date,
        amount: tx.amount,
        payeeId,
        excludeTransactionId: tx.id,
      });
      if (labels.length > 0) {
        syncLabels(userId, budget.id, labels).catch(err => logger.warn('[finances] label sync failed:', err));
      }

      lastBalanceAfter = tx.fromAccountBalanceAfter;

      if (resolvedCategoryId != null) {
        const month = date.slice(0, 7);
        const existing = categoryMonthsUsed.get(resolvedCategoryId);
        if (existing) existing.add(month);
        else categoryMonthsUsed.set(resolvedCategoryId, new Set([month]));
      }

      const result: Record<string, unknown> = {
        index: i,
        transactionId: tx.id,
        date,
        ...(await describeMoney(budget.defaultCurrency, tx, currencyOf)),
        balanceAfter: tx.fromAccountBalanceAfter,
        resolvedPayee: item.payeeName ?? null,
        ...withItemsHint(inferredExtras, item.type),
      };

      if (tx.toAccountBalanceAfter != null) {
        result.toAccountBalanceAfter = tx.toAccountBalanceAfter;
      }

      if (duplicate) {
        result.duplicate = {
          warning: 'possible_duplicate',
          matchedTransactionId: duplicate.id,
          matchedDate: duplicate.date,
          matchedAmount: duplicate.amount,
          matchedPayee: duplicate.payeeId === payeeId ? (item.payeeName ?? null) : null,
        };
      }

      results.push(result);
    } catch (err) {
      results.push({
        index: i,
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }

  const finalBalance = lastBalanceAfter ?? account.balance;
  const displayBalance = await resolveDisplayBalance(userId, budget.id, account, finalBalance);

  const accountSummary = {
    id: account.id,
    name: account.name,
    currency: account.currency,
    balance: displayBalance,
    availableAfter: getAccountAvailable({ type: account.type, balance: displayBalance, details: account.details }),
  };

  const categoryProgress: Array<{
    categoryId: number;
    categoryName: string;
    month: string;
    monthlyTarget: number;
    spentSoFar: number;
    remaining: number;
  }> = [];

  if (categoryMonthsUsed.size > 0) {
    const targetsById = await getCategoryTargetsById();

    const uniqueMonths = new Set<string>();
    for (const [catId, months] of categoryMonthsUsed) {
      if (targetsById.get(catId) != null) {
        for (const month of months) uniqueMonths.add(month);
      }
    }

    const progressByMonth = new Map<string, Awaited<ReturnType<typeof getBudgetProgress>>>();
    await Promise.all(
      Array.from(uniqueMonths).map(async month => {
        progressByMonth.set(month, await getBudgetProgress(userId, budget.id, month));
      }),
    );

    for (const [catId, months] of categoryMonthsUsed) {
      if (targetsById.get(catId) == null) continue;
      for (const month of months) {
        const catProgress = progressByMonth.get(month)?.categories.find(c => c.id === catId);
        if (catProgress?.monthlyTarget == null) continue;
        categoryProgress.push({
          categoryId: catId,
          categoryName: catProgress.name,
          month,
          monthlyTarget: catProgress.monthlyTarget,
          spentSoFar: catProgress.spent,
          remaining: catProgress.monthlyTarget - catProgress.spent,
        });
      }
    }
  }

  return toolResponse({ results, account: accountSummary, categoryProgress });
};

// ─── update_transaction ───────────────────────────────────────────────────────

export const UpdateTransactionSchema = z.object({
  transactionId: z.number().int().positive(),
  type: z.enum(TransactionTypes).optional(),
  amount: z
    .number()
    .positive()
    .optional()
    .describe('New amount, in `currency` when given, otherwise in the account currency.'),
  currency: supportedCurrencySchema
    .optional()
    .describe(
      'Currency of the amount when it differs from the account currency. When set without `amount`, the originally entered amount is re-read in this currency.',
    ),
  rate: z
    .number()
    .positive()
    .optional()
    .describe(
      '1 unit of the entered currency = rate units of the account currency. Omit to keep the stored rate ' +
        '(user-entered rates are always kept; market rates are re-looked-up when the date changes).',
    ),
  toAmount: z
    .number()
    .positive()
    .optional()
    .describe(
      'Transfers only: amount received in the destination account currency. Required when the sent amount changes on a cross-currency transfer.',
    ),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  accountId: z.number().int().positive().optional(),
  toAccountId: z.number().int().positive().optional(),
  categoryId: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .describe(
      'Category to assign. Supported for all transaction types including transfers. ' +
        'Pass null to explicitly clear an existing category.',
    ),
  payeeName: z.string().min(1).optional(),
  notes: z.string().min(1).optional(),
  labels: z.array(z.string().min(1)).optional(),
  isCorrection: z.boolean().optional(),
  refundOfTransactionId: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .describe(
      'Income only: link this income as a refund of that expense (reports net it from the expense). Pass null to unlink.',
    ),
});

export const updateTransactionTool: ToolHandler<typeof UpdateTransactionSchema.shape> = async (input, context) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget.');

  // Fetch existing to verify ownership
  const existing = await getTransactionById(userId, budget.id, input.transactionId);
  if (!existing) throw new HandledError('Transaction not found');
  if (existing.addedByUserId !== userId) throw new HandledError('You can only edit your own transactions');

  const nextType = input.type ?? existing.type;
  const nextToAccountId = input.toAccountId !== undefined ? input.toAccountId : existing.toAccountId;

  if (nextType === TransactionTypes.Transfer && nextToAccountId == null) {
    throw new HandledError('Transfer transactions require toAccountId');
  }

  if (nextType !== TransactionTypes.Transfer && input.toAccountId !== undefined) {
    throw new HandledError('toAccountId can only be set for transfer transactions');
  }

  const toAccountIdForUpdate =
    input.toAccountId !== undefined
      ? input.toAccountId
      : input.type !== undefined && input.type !== TransactionTypes.Transfer
        ? null
        : undefined;

  // Resolve payee if name provided
  let payeeId: number | null | undefined;
  if (!isPayeeRequired(nextType)) {
    payeeId = null;
  } else if (input.payeeName !== undefined) {
    if (input.payeeName.trim()) {
      const payee =
        (await findPayeeByNameOrAlias(userId, budget.id, input.payeeName)) ??
        (await upsertPayee(userId, budget.id, input.payeeName));
      payeeId = payee.id;
    } else {
      payeeId = undefined;
    }
  }

  const updateData = omitUndefined({
    type: input.type,
    amount: input.amount,
    amountCurrency: input.currency,
    rate: input.rate,
    toAmount: input.toAmount,
    date: input.date,
    accountId: input.accountId,
    toAccountId: toAccountIdForUpdate,
    categoryId: input.categoryId,
    payeeId,
    notes: input.notes,
    labels: input.labels,
    isCorrection: input.isCorrection,
    refundOfTransactionId: input.refundOfTransactionId,
  });

  const updated = await updateTransaction(userId, budget.id, input.transactionId, updateData);
  if (input.labels !== undefined && input.labels.length > 0) {
    syncLabels(userId, budget.id, input.labels).catch(err => logger.warn('[finances] label sync failed:', err));
  }
  const [resolvedAccount, toAccount] = await Promise.all([
    getAccountById(userId, budget.id, updated.accountId),
    updated.toAccountBalanceAfter != null ? getAccountById(userId, budget.id, updated.toAccountId!) : null,
  ]);
  const rawFromBalance = updated.fromAccountBalanceAfter ?? resolvedAccount?.balance ?? 0;
  const [fromDisplayBalance, toDisplayBalance] = await Promise.all([
    resolveDisplayBalance(userId, budget.id, resolvedAccount, rawFromBalance),
    resolveDisplayBalance(userId, budget.id, toAccount, updated.toAccountBalanceAfter ?? 0),
  ]);

  const responseData: Record<string, unknown> = {
    index: 0,
    transactionId: updated.id,
    ...(await describeMoney(
      budget.defaultCurrency,
      updated,
      accountCurrencyLookup(userId, budget.id, [resolvedAccount, toAccount]),
    )),
    fromAccountBalanceAfter: fromDisplayBalance,
    fromAccountAvailableAfter: getAccountAvailable(resolvedAccount),
    resolvedAccount: resolvedAccount?.name ?? String(updated.accountId),
    resolvedCategory: updated.categoryId != null ? String(updated.categoryId) : null,
    resolvedPayee: input.payeeName ?? null,
    ...withItemsHint(updated.extras, updated.type),
  };

  if (updated.toAccountBalanceAfter != null) {
    responseData.toAccountBalanceAfter = toDisplayBalance;
    if (toAccount) {
      responseData.toAccountAvailableAfter = getAccountAvailable(toAccount);
    }
  }

  // Add category budget progress if category is set
  if (updated.categoryId != null) {
    const categories = await getCategories(userId, budget.id);
    const category = categories.find(c => c.id === updated.categoryId);
    if (category?.monthlyTarget != null) {
      const month = updated.date.slice(0, 7);
      const budgetProgress = await getBudgetProgress(userId, budget.id, month);
      const categoryProgress = budgetProgress.categories.find(cp => cp.id === updated.categoryId);
      if (categoryProgress?.monthlyTarget != null) {
        responseData.categoryBudgetProgress = {
          month,
          monthlyTarget: categoryProgress.monthlyTarget,
          spentSoFar: categoryProgress.spent,
          remaining: categoryProgress.monthlyTarget - categoryProgress.spent,
        };
      }
    }
  }

  return toolResponse(responseData);
};

// ─── itemize_transaction ───────────────────────────────────────────────────────

const ITEMIZE_RECEIPT_FIELDS = [
  'payeeAddress',
  'receiptNumber',
  'taxAmount',
  'tipAmount',
  'deliveryAmount',
  'discountAmount',
  'items',
] as const;

export const ItemizeTransactionSchema = TransactionExtrasSchema.pick({
  payeeAddress: true,
  receiptNumber: true,
  taxAmount: true,
  tipAmount: true,
  deliveryAmount: true,
  discountAmount: true,
})
  .extend({
    transactionId: z.number().int().positive(),
    items: z
      .array(ReceiptLineItemSchema)
      .min(1)
      .optional()
      .describe(
        'Full list of receipt line items — replaces any existing items on the transaction, not a merge. ' +
          'Pass the complete set you want on the transaction, including any items already recorded.',
      ),
  })
  .superRefine((input, ctx) => {
    if (ITEMIZE_RECEIPT_FIELDS.every(field => input[field] === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message:
          'Provide at least one field to update (items, taxAmount, tipAmount, deliveryAmount, discountAmount, receiptNumber, payeeAddress).',
      });
    }
  });

export const itemizeTransactionTool: ToolHandler<typeof ItemizeTransactionSchema.shape> = async (input, context) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget.');

  const existing = await getTransactionById(userId, budget.id, input.transactionId);
  if (!existing) throw new HandledError('Transaction not found');
  // Any budget member may itemize a transaction that has no line items yet (e.g. one imported from another
  // member's card statement); once items exist, only the member who added it can change them.
  if (existing.addedByUserId !== userId && withItemsHint(existing.extras, existing.type).itemsCount > 0) {
    throw new HandledError('This transaction already has line items; only the member who added it can change them');
  }

  const { transactionId, ...receiptFields } = input;
  const merged = {
    ...existing.extras,
    ...omitUndefined(receiptFields),
    kind: 'receipt',
  } as TransactionInsert['extras'];

  const updated = await updateTransaction(userId, budget.id, input.transactionId, { extras: merged });

  return toolResponse({
    transactionId: updated.id,
    ...withItemsHint(updated.extras, updated.type),
    ...(updated.labels.includes(PaymentLabels.Check) && {
      check: {
        labels: updated.labels,
        categoryId: updated.categoryId,
        instruction:
          'This payment is labelled "check": its category or payee was guessed or is missing. Decide now from the items. ' +
          'Call finances_update_transaction with the right categoryId (and payeeName if the payee is wrong) and with ' +
          'labels as listed here but without "check". If the payee is only the bank\'s spelling of a known shop, use ' +
          'finances_merge_payees instead of payeeName, so the spelling is recognised next time. If the items do not make it clear, ask the user.',
      },
    }),
  });
};

// ─── delete_transaction ───────────────────────────────────────────────────────

export const DeleteTransactionSchema = z.object({
  transactionId: z.number().int().positive(),
});

export const deleteTransactionTool: ToolHandler<typeof DeleteTransactionSchema.shape> = async (input, context) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget.');

  const existing = await getTransactionById(userId, budget.id, input.transactionId);
  if (!existing) throw new HandledError('Transaction not found');
  if (existing.addedByUserId !== userId) throw new HandledError('You can only delete your own transactions');

  const result = await deleteTransaction(userId, budget.id, input.transactionId);

  const affectedAccount = await getAccountById(userId, budget.id, existing.accountId);
  const accountBalanceAfter = await resolveDisplayBalance(
    userId,
    budget.id,
    affectedAccount,
    result.accountBalanceAfter,
  );

  return toolResponse({ deleted: true, accountBalanceAfter });
};

// ─── query_transactions ───────────────────────────────────────────────────────

export const QueryTransactionsSchema = z.object({
  accountId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'Filter by account. Matches transactions where this account is either the source or destination (for transfers).',
    ),
  categoryId: z
    .number()
    .int()
    .positive()
    .optional()
    .nullable()
    .describe('Filter by category. Pass null to find transactions with no category.'),
  payeeName: z
    .string()
    .optional()
    .nullable()
    .describe(
      "Filter by payee name. Performs a case-insensitive exact match against the payee's canonical name or any of its aliases. Pass null to find transactions with no payee.",
    ),
  label: z
    .string()
    .optional()
    .nullable()
    .describe('Filter by label (exact match, case-sensitive). Pass null to find transactions with no labels.'),
  type: z.enum(TransactionTypes).optional().describe('Filter by transaction type.'),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe('Start date in YYYY-MM-DD format (inclusive). Example: "2024-01-01".'),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe('End date in YYYY-MM-DD format (inclusive). Example: "2024-01-31".'),
  amountGte: z
    .number()
    .optional()
    .describe('Filter transactions with amount greater than or equal to this value (in account currency).'),
  amountLte: z
    .number()
    .optional()
    .describe('Filter transactions with amount less than or equal to this value (in account currency).'),
  includeCorrections: z
    .boolean()
    .optional()
    .describe('When true, include balance-correction transactions. Excluded by default.'),
  addedByUserId: z.string().optional().describe('Filter by the user who added the transaction.'),
  source: z
    .enum(TransactionSources)
    .optional()
    .describe(
      'Filter by where it was added: "hub" (web app), "mcp" (Claude), "api" (API key, e.g. bank messages), "automation" (receipts), "import" (CSV).',
    ),
  search: z.string().optional().describe('Partial (case-insensitive substring) match against transaction notes.'),
  itemName: z
    .string()
    .optional()
    .describe(
      'Partial (case-insensitive substring) match against receipt line item names captured in extras, e.g. "Carlsberg" to find transactions where a receipt item name contains that text. Only matches transactions with parsed receipt items.',
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .default(50)
    .describe('Maximum number of transactions to return (default 50, max 200).'),
  offset: z.number().int().min(0).default(0).describe('Number of transactions to skip for pagination (default 0).'),
  includeExtras: z
    .boolean()
    .optional()
    .describe(
      'When true, include the extras field (structured MCP/AI metadata) on each transaction. Omitted by default to keep responses compact.',
    ),
});

export const queryTransactionsTool: ToolHandler<typeof QueryTransactionsSchema> = async (input, context) => {
  const { userId } = context;

  const budget = await getUserActiveBudget(userId);
  if (!budget) throw new HandledError('No active budget.');

  // Resolve payee name to ID if provided
  let payeeId: number | null | undefined = undefined;
  if (input.payeeName === null) {
    payeeId = null;
  } else {
    const payeeNameTrimmed = trimOrNull(input.payeeName);
    if (payeeNameTrimmed != null) {
      const match = await findPayeeByNameOrAlias(userId, budget.id, payeeNameTrimmed);
      if (!match) return toolResponse({ transactions: [], total: 0 });
      payeeId = match.id;
    }
  }

  const opts = omitUndefined({
    accountId: input.accountId,
    categoryId: input.categoryId,
    payeeId,
    label: input.label,
    type: input.type as (typeof TransactionTypes)[keyof typeof TransactionTypes] | undefined,
    fromDate: input.fromDate,
    toDate: input.toDate,
    amountGte: input.amountGte,
    amountLte: input.amountLte,
    includeCorrections: input.includeCorrections,
    addedByUserId: input.addedByUserId,
    source: input.source,
    search: input.search,
    itemName: input.itemName,
    limit: input.limit,
    offset: input.offset,
  });

  const [txns, total] = await Promise.all([
    getTransactionListItems(userId, budget.id, opts),
    countTransactions(userId, budget.id, opts),
  ]);

  const transactions = txns.map(tx => {
    return {
      id: tx.id,
      type: tx.type,
      // In account.currency; reportingAmount is the frozen budget-currency value.
      amount: tx.amount,
      reportingAmount: tx.reportingAmount,
      ...(tx.toAmount != null && tx.toAccountCurrency !== tx.accountCurrency ? { toAmount: tx.toAmount } : {}),
      date: tx.date,
      notes: tx.notes,
      labels: tx.labels,
      isCorrection: tx.isCorrection,
      source: tx.source,
      account: { id: tx.accountId, name: tx.accountName, currency: tx.accountCurrency },
      ...(tx.toAccountId != null
        ? { toAccount: { id: tx.toAccountId, name: tx.toAccountName, currency: tx.toAccountCurrency } }
        : {}),
      ...(tx.categoryId != null
        ? {
            category: {
              id: tx.categoryId,
              name: tx.categoryName,
              displayName: tx.groupName ? `${tx.groupName} > ${tx.categoryName}` : tx.categoryName,
            },
          }
        : {}),
      ...(tx.payeeId != null ? { payee: { id: tx.payeeId, name: tx.payeeName } } : {}),
      addedByUserId: tx.addedByUserId,
      addedByInitials: tx.addedByInitials,
      createdAt: tx.createdAt,
      fromAccountBalanceAfter: tx.fromAccountBalanceAfter,
      toAccountBalanceAfter: tx.toAccountBalanceAfter,
      ...(tx.refundOfTransactionId != null ? { refundOfTransactionId: tx.refundOfTransactionId } : {}),
      ...(tx.refundedAmount !== 0
        ? { refundedAmount: tx.refundedAmount, netReportingAmount: tx.reportingAmount - tx.refundedAmount }
        : {}),
      ...(input.includeExtras && tx.extras != null ? { extras: tx.extras } : {}),
    };
  });

  return toolResponse({ transactions, total });
};
