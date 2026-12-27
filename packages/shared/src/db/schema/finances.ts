import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';
import { numericCasted } from './numeric-casted';
import { DEFAULT_CADENCE_TOLERANCE_PCT, ExchangeRateProviders } from '../../constants/finances';
import type {
  AccountType,
  TransactionType,
  CategoryIcon,
  TransactionSource,
  ImportBatchStatus,
  SupportedCurrency,
  PortfolioSupplyLineType,
  PortfolioNoteKind,
  TickerPriceSource,
  ExchangeRateProvider,
  ReceiptLinkSource,
} from '../../constants/finances';
import type { ReceiptFields, TransactionDetails } from '../../types/transaction-details';
import type { AccountDetails } from '../../types/account-details';

// ─── Budget (household) ───────────────────────────────────────────────────

export const financeBudgets = pgTable('finance_budgets', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  defaultCurrency: text('default_currency').$type<SupportedCurrency>().notNull().default('MDL'),
  // Controls whether the Finances widget masks currency amounts behind the eye toggle.
  amountsHidden: boolean('amounts_hidden').notNull().default(false),
  // The user who created the budget — informational, does not imply elevated permissions.
  // All permission logic is driven by financeBudgetMembers.
  createdByUserId: uuid('created_by_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const financeBudgetMembers = pgTable(
  'finance_budget_members',
  {
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: timestamp('joined_at').notNull().defaultNow(),
    isActive: boolean('is_active').notNull().default(false),
    /** Where this member's scanned receipts are added when there is no payment yet; the last account they chose. */
    receiptCardAccountId: integer('receipt_card_account_id').references((): AnyPgColumn => financeAccounts.id, {
      onDelete: 'set null',
    }),
    receiptCashAccountId: integer('receipt_cash_account_id').references((): AnyPgColumn => financeAccounts.id, {
      onDelete: 'set null',
    }),
  },
  table => [
    primaryKey({ columns: [table.budgetId, table.userId] }),
    index('idx_finance_budget_members_budget').on(table.budgetId),
    index('idx_finance_budget_members_user').on(table.userId),
  ],
);

// ─── Accounts ─────────────────────────────────────────────────────────────

export const financeAccounts = pgTable(
  'finance_accounts',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    type: text('type').$type<AccountType>().notNull(),
    currency: text('currency').$type<SupportedCurrency>().notNull(),
    // Running balance — updated on every transaction insert/update/delete.
    // For Investment/Tracking: manually-overridden current value.
    balance: numericCasted('balance', { precision: 18, scale: 4 }).notNull().default(0),
    archived: boolean('archived').notNull().default(false),
    // Type-specific fields — see account-details.ts for the full discriminated union
    details: jsonb('details').$type<AccountDetails>(),
    // Loan-type accounts only: whether this loan gets a dedicated card on the finances widget.
    // Default false — a newly added/imported loan doesn't appear until explicitly opted in.
    showOnWidget: boolean('show_on_widget').notNull().default(false),
    // Left-to-right / top-to-bottom order among accounts flagged showOnWidget.
    widgetSortOrder: integer('widget_sort_order').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [index('idx_finance_accounts_budget').on(table.budgetId), index('idx_finance_accounts_type').on(table.type)],
);

// ─── Groups (replaces parentId on categories) ────────────────────────────

export const financeGroups = pgTable(
  'finance_groups',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    notes: text('notes'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [index('idx_finance_groups_budget').on(table.budgetId)],
);

// ─── Categories ───────────────────────────────────────────────────────────

export const financeCategories = pgTable(
  'finance_categories',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // null = ungrouped
    groupId: integer('group_id').references(() => financeGroups.id, { onDelete: 'set null' }),
    color: text('color'),
    // Icon key — maps to a UI component via CategoryIcons constant in the Hub package
    icon: text('icon').$type<CategoryIcon>(),
    notes: text('notes'),
    // Optional monthly spending target — nullable, no envelope-style allocation
    monthlyTarget: numericCasted('monthly_target', { precision: 18, scale: 4 }),
    // Whether this category's target/spend rolls into the aggregate "Budget" total on the
    // widget and Budget page. Default true; categories with their own dedicated widget card
    // (e.g. loan repayment categories) are typically excluded to avoid double-counting.
    includeInSpendingBudget: boolean('include_in_spending_budget').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: timestamp('archived_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    index('idx_finance_categories_budget').on(table.budgetId),
    index('idx_finance_categories_group').on(table.groupId),
  ],
);

// ─── Payees ───────────────────────────────────────────────────────────────
// Normalised payee list — powers autofill suggestions and spending-by-payee reports.
// Unique by (budgetId, normalizedName) for case-insensitive duplicate prevention.

export const financePayees = pgTable(
  'finance_payees',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Array of alternative names/aliases for fast lookup. Example: ["H&M", "H&M Romania", "HM"].
    // Searched case-insensitively in findPayeeByNameOrAlias(). Updated via updatePayee().
    aliases: jsonb('aliases').$type<string[]>().notNull().default([]),
    // lower(trim(name)) — used for case-insensitive uniqueness check
    normalizedName: text('normalized_name').notNull(),
    // Optional context for AI — e.g. "Main grocery supermarket", "Landlord — rent"
    description: text('description'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [
    uniqueIndex('uq_finance_payees_budget_norm').on(table.budgetId, table.normalizedName),
    index('idx_finance_payees_budget').on(table.budgetId),
  ],
);

// ─── Labels ───────────────────────────────────────────────────────────────────
// Stores known label strings per budget for autocomplete suggestions only.
// Labels are stored directly on transaction rows as a jsonb string array — no FK.

export const financeLabels = pgTable(
  'finance_labels',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
  },
  table => [
    uniqueIndex('uq_finance_labels_budget_label').on(table.budgetId, table.label),
    index('idx_finance_labels_budget').on(table.budgetId),
  ],
);

// ─── Import batches ──────────────────────────────────────────────────────
// One row per CSV import; transactions link back via importBatchId.
// Enables durable undo and import history.

export const financeImportBatches = pgTable(
  'finance_import_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    filename: text('filename').notNull(),
    rowCount: integer('row_count').notNull(),
    importedCount: integer('imported_count').notNull().default(0),
    status: text('status').$type<ImportBatchStatus>().notNull().default('completed'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [
    index('idx_finance_import_batches_budget').on(table.budgetId),
    index('idx_finance_import_batches_user').on(table.userId),
  ],
);

// ─── Transactions ─────────────────────────────────────────────────────────

export const financeTransactions = pgTable(
  'finance_transactions',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    type: text('type').$type<TransactionType>().notNull(),

    // For expense/income: the account. For transfer: the source account.
    accountId: integer('account_id')
      .notNull()
      .references(() => financeAccounts.id, { onDelete: 'restrict' }),
    // Transfer destination — null for expense/income.
    toAccountId: integer('to_account_id').references(() => financeAccounts.id, { onDelete: 'restrict' }),

    // Always in the source account's currency — the source of truth for balances.
    amount: numericCasted('amount', { precision: 18, scale: 4 }).notNull(),
    // Reporting rate: source account currency → budget default currency. 1.0 if same.
    // Kept consistent with reportingAmount (reportingAmount / amount); prefer reportingAmount for sums.
    exchangeRate: numericCasted('exchange_rate', { precision: 18, scale: 8 }).notNull().default(1),
    // Transfer FX rate: source account currency → destination account currency (toAmount / amount).
    // Derived and informational — the destination leg is toAmount. Null for expense/income.
    toExchangeRate: numericCasted('to_exchange_rate', { precision: 18, scale: 8 }),
    // Transfers only: amount credited to the destination account, in the destination account's
    // currency. Equal to amount for same-currency transfers. Null for expense/income.
    toAmount: numericCasted('to_amount', { precision: 18, scale: 4 }),
    // Value in the budget's default currency, frozen when the transaction's money fields are written
    // (transaction-date rate) and never revalued. Every cross-account spending/cashflow/budget sum
    // uses this column; it is never the source of truth for balances. Equals amount when the account
    // is in the default currency.
    reportingAmount: numericCasted('reporting_amount', { precision: 18, scale: 4 }).notNull(),

    date: date('date').notNull(), // YYYY-MM-DD, user-visible date
    categoryId: integer('category_id').references(() => financeCategories.id, { onDelete: 'set null' }),
    payeeId: integer('payee_id').references(() => financePayees.id, { onDelete: 'set null' }),

    // Human-readable note — shown in UI, indexed for search.
    // AI entries are encouraged to populate this with a plain-language summary.
    notes: text('notes'),

    // User-defined string tags stored directly on the row for fast read access.
    // financeLabels table stores the known values for autocomplete (no FK relationship).
    labels: jsonb('labels').$type<string[]>().notNull().default([]),

    // Structured metadata — optionally populated by MCP/AI at insert time.
    // See TransactionDetails in src/types/transaction-details.ts for typed shapes.
    // Human-entered transactions will typically leave this null.
    extras: jsonb('extras').$type<TransactionDetails>(),

    // Marks balance-correction entries (e.g. reconciliation adjustments).
    // Corrections are excluded from spending reports and cashflow summaries
    // but are visible in the account ledger view.
    isCorrection: boolean('is_correction').notNull().default(false),

    // Ledger snapshots — balance of the account immediately after this transaction.
    fromAccountBalanceAfter: numericCasted('from_account_balance_after', { precision: 18, scale: 4 }),
    toAccountBalanceAfter: numericCasted('to_account_balance_after', { precision: 18, scale: 4 }),

    // Tracks which surface created this transaction: 'hub', 'mcp', 'automation', 'import', 'api'.
    source: text('source').$type<TransactionSource>().notNull().default('hub'),

    // Owner — always assigned from session in the service layer, never from client input.
    addedByUserId: uuid('added_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    // Income only: the expense this money gives back (a friend's share, a shop refund). Reports subtract it from
    // that expense (its category, payee and month) and leave it out of income. Null = plain income.
    refundOfTransactionId: integer('refund_of_transaction_id').references((): AnyPgColumn => financeTransactions.id),

    // Set when the transaction was created via a CSV import batch.
    importBatchId: uuid('import_batch_id').references(() => financeImportBatches.id, { onDelete: 'set null' }),

    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    index('idx_finance_txns_budget').on(table.budgetId),
    index('idx_finance_txns_account').on(table.accountId),
    index('idx_finance_txns_to_account').on(table.toAccountId),
    index('idx_finance_txns_refund_of').on(table.refundOfTransactionId),
    index('idx_finance_txns_date').on(table.date),
    index('idx_finance_txns_category').on(table.categoryId),
    index('idx_finance_txns_payee').on(table.payeeId),
    index('idx_finance_txns_added_by').on(table.addedByUserId),
    index('idx_finance_txns_import_batch').on(table.importBatchId),
    // Composite — most common query pattern: budget + date range
    index('idx_finance_txns_budget_date').on(table.budgetId, table.date),
    // Composite — payee detail page: summary aggregates + transaction list, both filtered
    // by budget + payee and the list ordered by date.
    index('idx_finance_txns_budget_payee_date').on(table.budgetId, table.payeeId, table.date),
    // Composite — reporting queries: budget + type (expense/income/transfer) + date range.
    index('idx_finance_txns_budget_type_date').on(table.budgetId, table.type, table.date),
    index('idx_finance_txns_is_correction')
      .on(table.isCorrection)
      .where(sql`${table.isCorrection} IS TRUE`),
  ],
);

// ─── Scanned receipts ─────────────────────────────────────────────────────
// What the receipt reader read, kept here so it can be matched to its payment whichever of the two comes first.
// The photos stay with the reader.

export const financeReceipts = pgTable(
  'finance_receipts',
  {
    /** The reader's scan id. */
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    date: date('date'), // YYYY-MM-DD as printed
    time: text('time'), // HH:MM as printed
    total: numericCasted('total', { precision: 18, scale: 4 }),
    currency: text('currency'),
    shop: text('shop'),
    company: text('company'),
    paidInCash: boolean('paid_in_cash').notNull(),
    /** The reading has something doubtful in it. */
    needsReview: boolean('needs_review').notNull(),
    /** What is added to the payment. */
    details: jsonb('details').$type<ReceiptFields>().notNull(),
    /** Several receipts can share a payment (an order bill and the fiscal receipt), but only when the user says so. */
    transactionId: integer('transaction_id').references(() => financeTransactions.id, { onDelete: 'set null' }),
    /** 'user' without a transaction: the user removed the link, so it is never matched automatically again. */
    linkedBy: text('linked_by').$type<ReceiptLinkSource>(),
    /** Whether `details` were written to the payment, which then had no items of its own. */
    itemsAdded: boolean('items_added').notNull().default(false),
    /** The payment was made from this receipt. Stays true when the user deletes that payment, so it isn't made again. */
    paymentAdded: boolean('payment_added').notNull().default(false),
    /** When its items were used to settle a payment labelled "check"; tried once per reading. */
    checkTriedAt: timestamp('check_tried_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    index('idx_finance_receipts_transaction').on(table.transactionId),
    index('idx_finance_receipts_user').on(table.userId),
    index('idx_finance_receipts_budget_date').on(table.budgetId, table.date),
  ],
);

// ─── Currency rates cache ─────────────────────────────────────────────────
// Cache-first: same (from, to, date) triple is fetched once; a row from the fallback API is replaced
// by the official rate when the pair has an official source (see officialRates.ts).

export const financeCurrencyRates = pgTable(
  'finance_currency_rates',
  {
    fromCurrency: text('from_currency').$type<SupportedCurrency>().notNull(),
    toCurrency: text('to_currency').$type<SupportedCurrency>().notNull(),
    date: date('date').notNull(), // YYYY-MM-DD
    rate: numericCasted('rate', { precision: 18, scale: 8 }).notNull(),
    // Rows from before official sources existed default to the fallback API, which is where they came from.
    source: text('source').$type<ExchangeRateProvider>().notNull().default(ExchangeRateProviders.CurrencyApi),
    fetchedAt: timestamp('fetched_at').notNull().defaultNow(),
  },
  table => [primaryKey({ columns: [table.fromCurrency, table.toCurrency, table.date] })],
);

// ─── Monthly plan ─────────────────────────────────────────────────────────
// One row per budget per month. The availableAmount field is the income figure used for
// that specific month's plan, stored here so the plan is self-contained.

export const financeMonthlyPlans = pgTable(
  'finance_monthly_plans',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    month: text('month').notNull(), // YYYY-MM
    availableAmount: numericCasted('available_amount', { precision: 18, scale: 4 }).notNull(),
    // Optional account used to auto-add monthly available funds from income transactions.
    incomeAccountId: integer('income_account_id').references(() => financeAccounts.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    uniqueIndex('uq_finance_monthly_plan_budget_month').on(table.budgetId, table.month),
    index('idx_finance_monthly_plans_budget').on(table.budgetId),
  ],
);

// One planned expense/transfer/savings line per row within a monthly plan.

export const financeMonthlyPlanItems = pgTable(
  'finance_monthly_plan_items',
  {
    id: serial('id').primaryKey(),
    planId: integer('plan_id')
      .notNull()
      .references(() => financeMonthlyPlans.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Planned amount in `currency` below.
    amount: numericCasted('amount', { precision: 18, scale: 4 }).notNull(),
    currency: text('currency').$type<SupportedCurrency>().notNull(),
    // Category link — drives auto-match: when an expense transaction with this
    // categoryId is recorded in the same month, assignedAmount increases by the
    // transaction amount. Cosmetic if linkedAccountId is also set (both must match).
    categoryId: integer('category_id').references(() => financeCategories.id, { onDelete: 'set null' }),
    // Informational payee link — no longer used for auto-matching.
    merchantId: integer('merchant_id').references(() => financePayees.id, { onDelete: 'set null' }),
    // Account link — drives auto-match: when a transfer transaction with
    // toAccountId = this value is recorded in the same month, assignedAmount increases.
    linkedAccountId: integer('linked_account_id').references(() => financeAccounts.id, {
      onDelete: 'set null',
    }),
    // Accumulated amount paid/transferred this month across all matching transactions.
    // When assignedAmount >= amount the item is automatically marked done.
    assignedAmount: numericCasted('assigned_amount', { precision: 18, scale: 4 }).notNull().default(0),
    // Manual done flag — also auto-set true when assignedAmount >= amount.
    isAssigned: boolean('is_assigned').notNull().default(false),
    // Last matching transaction that contributed to assignedAmount (informational).
    assignedTransactionId: integer('assigned_transaction_id').references(() => financeTransactions.id, {
      onDelete: 'set null',
    }),
    sortOrder: integer('sort_order').notNull().default(0),
    notes: text('notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    index('idx_finance_plan_items_plan').on(table.planId),
    index('idx_finance_plan_items_linked_account').on(table.linkedAccountId),
  ],
);

// Stores explicit per-user inclusion preferences for available-balance calculation.
// Only rows for non-default preferences are kept (default: bank+cash included, all others excluded).
// If a row exists: use its `include` value. No row: fall back to the default.
export const financeAccountAvailability = pgTable(
  'finance_account_availability',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: integer('account_id')
      .notNull()
      .references(() => financeAccounts.id, { onDelete: 'cascade' }),
    include: boolean('include').notNull(),
  },
  table => [primaryKey({ columns: [table.userId, table.accountId] })],
);

// ─── Net worth snapshots ──────────────────────────────────────────────────
// Written by a nightly/weekly job. One row per budget per month.
export const financeNetWorthSnapshots = pgTable(
  'finance_net_worth_snapshots',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    month: text('month').notNull(), // YYYY-MM
    totalAssets: numericCasted('total_assets', { precision: 18, scale: 4 }).notNull(),
    totalLiabilities: numericCasted('total_liabilities', { precision: 18, scale: 4 }).notNull(),
    netWorth: numericCasted('net_worth', { precision: 18, scale: 4 }).notNull(),
    // Full per-account breakdown for history drilldown
    breakdown: jsonb('breakdown').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [
    uniqueIndex('uq_finance_net_worth_budget_month').on(table.budgetId, table.month),
    index('idx_finance_net_worth_budget').on(table.budgetId),
  ],
);

// ─── Investment portfolio ─────────────────────────────────────────────────
// Standalone ETF tracking. Does NOT feed financeAccounts / net worth (v1).
// Multiple portfolios per budget are allowed at schema level; the UI assumes one.

export const financePortfolios = pgTable(
  'finance_portfolios',
  {
    id: serial('id').primaryKey(),
    budgetId: integer('budget_id')
      .notNull()
      .references(() => financeBudgets.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default('Portfolio'),
    baseCurrency: text('base_currency').$type<SupportedCurrency>().notNull().default('EUR'),
    // Projection assumptions — annual return as a percentage (7 = 7%)
    pessimisticAnnualReturnPct: numericCasted('pessimistic_annual_return_pct', { precision: 8, scale: 4 })
      .notNull()
      .default(4),
    expectedAnnualReturnPct: numericCasted('expected_annual_return_pct', { precision: 8, scale: 4 })
      .notNull()
      .default(7),
    optimisticAnnualReturnPct: numericCasted('optimistic_annual_return_pct', { precision: 8, scale: 4 })
      .notNull()
      .default(10),
    plannedMonthlyContribution: numericCasted('planned_monthly_contribution', { precision: 18, scale: 4 })
      .notNull()
      .default(0),
    // Optional goal amount, in the portfolio base currency. Null = no target set.
    targetAmount: numericCasted('target_amount', { precision: 18, scale: 4 }),
    // Contribution cadence — first month (YYYY-MM) the monthly plan accrues from.
    // Null = derive from the earliest supply's month.
    cadenceAnchorMonth: text('cadence_anchor_month'),
    // How far a contribution may drift from the planned amount and still count
    // as on schedule, as a percentage of one monthly contribution.
    cadenceTolerancePct: numericCasted('cadence_tolerance_pct', { precision: 8, scale: 4 })
      .notNull()
      .default(DEFAULT_CADENCE_TOLERANCE_PCT),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [index('idx_finance_portfolios_budget').on(table.budgetId)],
);

export const financePortfolioPositions = pgTable(
  'finance_portfolio_positions',
  {
    id: serial('id').primaryKey(),
    portfolioId: integer('portfolio_id')
      .notNull()
      .references(() => financePortfolios.id, { onDelete: 'cascade' }),
    symbol: text('symbol').notNull(), // display ticker, e.g. 'SPYL'
    name: text('name'), // e.g. 'SPDR S&P 500 UCITS ETF'
    yahooSymbol: text('yahoo_symbol').notNull(), // e.g. 'SPYL.DE' — canonical key into financeTickerPrices
    stooqSymbol: text('stooq_symbol'), // e.g. 'spyl.de' — null disables the Stooq fallback
    // Listing currency hint — Stooq responses carry no currency field, and Yahoo's
    // currency is validated against SupportedCurrencies with this as the fallback.
    currency: text('currency').$type<SupportedCurrency>().notNull().default('EUR'),
    targetAllocationPct: numericCasted('target_allocation_pct', { precision: 8, scale: 4 }).notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    uniqueIndex('uq_finance_portfolio_positions_symbol').on(table.portfolioId, table.symbol),
    index('idx_finance_portfolio_positions_portfolio').on(table.portfolioId),
  ],
);

// One supply event = one date where cash was contributed and invested, with
// N per-ticker buy lines below. Header+lines (not flat) so the contributed
// total exists exactly once and edit/delete operate on the whole event.

export const financePortfolioSupplies = pgTable(
  'finance_portfolio_supplies',
  {
    id: serial('id').primaryKey(),
    portfolioId: integer('portfolio_id')
      .notNull()
      .references(() => financePortfolios.id, { onDelete: 'cascade' }),
    date: date('date').notNull(), // YYYY-MM-DD
    // Cash contributed on this date, in the portfolio base currency.
    // May differ from Σ lines (units×price + fee) — leftover stays as broker cash.
    totalAmount: numericCasted('total_amount', { precision: 18, scale: 4 }).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [index('idx_finance_portfolio_supplies_portfolio_date').on(table.portfolioId, table.date)],
);

export const financePortfolioSupplyLines = pgTable(
  'finance_portfolio_supply_lines',
  {
    id: serial('id').primaryKey(),
    supplyId: integer('supply_id')
      .notNull()
      .references(() => financePortfolioSupplies.id, { onDelete: 'cascade' }),
    // restrict: a position with recorded buys cannot be deleted
    positionId: integer('position_id')
      .notNull()
      .references(() => financePortfolioPositions.id, { onDelete: 'restrict' }),
    type: text('type').$type<PortfolioSupplyLineType>().notNull().default('buy'),
    units: numericCasted('units', { precision: 18, scale: 8 }).notNull(),
    pricePerUnit: numericCasted('price_per_unit', { precision: 18, scale: 6 }).notNull(),
    fee: numericCasted('fee', { precision: 18, scale: 4 }).notNull().default(0),
  },
  table => [
    index('idx_finance_portfolio_supply_lines_supply').on(table.supplyId),
    index('idx_finance_portfolio_supply_lines_position').on(table.positionId),
  ],
);

// Free-form journal entries about the portfolio (decisions, lessons, market context).
// Read by the MCP so the assistant can recall them when the user asks about the portfolio.

export const financePortfolioNotes = pgTable(
  'finance_portfolio_notes',
  {
    id: serial('id').primaryKey(),
    portfolioId: integer('portfolio_id')
      .notNull()
      .references(() => financePortfolios.id, { onDelete: 'cascade' }),
    date: date('date').notNull(), // YYYY-MM-DD the note is about
    kind: text('kind').$type<PortfolioNoteKind>().notNull().default('note'),
    title: text('title'),
    body: text('body').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [index('idx_finance_portfolio_notes_portfolio_date').on(table.portfolioId, table.date)],
);

// ─── Ticker EOD price cache ───────────────────────────────────────────────
// Global cache (not budget-scoped), modeled on financeCurrencyRates: the same
// (symbol, date) pair is never fetched twice. symbol = positions.yahooSymbol.
// Only actual trading days get rows — weekends/holidays are forward-filled at
// read time, never fabricated here.

export const financeTickerPrices = pgTable(
  'finance_ticker_prices',
  {
    symbol: text('symbol').notNull(),
    date: date('date').notNull(), // YYYY-MM-DD trading day
    close: numericCasted('close', { precision: 18, scale: 6 }).notNull(),
    currency: text('currency').$type<SupportedCurrency>().notNull(),
    source: text('source').$type<TickerPriceSource>().notNull(),
    fetchedAt: timestamp('fetched_at').notNull().defaultNow(),
  },
  table => [primaryKey({ columns: [table.symbol, table.date] })],
);
