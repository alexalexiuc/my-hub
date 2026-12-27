import { McpServer } from '@modelcontextprotocol/server';
import { defineTool, registerTools } from '../../shared/toolsUtils';
import {
  AddTransactionsSchema,
  UpdateTransactionSchema,
  DeleteTransactionSchema,
  QueryTransactionsSchema,
  ItemizeTransactionSchema,
  addTransactionsTool,
  updateTransactionTool,
  deleteTransactionTool,
  queryTransactionsTool,
  itemizeTransactionTool,
} from './transactions';
import {
  GetBudgetProgressSchema,
  GetCashflowSummarySchema,
  GetSpendingByPayeeSchema,
  GetSpendingAggregatesSchema,
  GetComparisonSchema,
  GetNetWorthSummarySchema,
  GetAccountFlowsSchema,
  GetSavingsContributionsSchema,
  getBudgetProgressTool,
  getCashflowSummaryTool,
  getSpendingByPayeeTool,
  getSpendingAggregatesTool,
  getComparisonTool,
  getNetWorthSummaryTool,
  getAccountFlowsTool,
  getSavingsContributionsTool,
} from './reporting';
import { ListContextSchema, listContextTool } from './context';
import {
  UpsertAccountSchema,
  upsertAccountTool,
  AddLoanSchema,
  addLoanTool,
  CorrectAccountBalanceSchema,
  correctAccountBalanceTool,
} from './accounts';
import {
  AddDepositSchema,
  addDepositTool,
  RecordDepositInterestSchema,
  recordDepositInterestTool,
  CloseDepositSchema,
  closeDepositTool,
  UpdateDepositSchema,
  updateDepositTool,
} from './deposits';
import {
  ListPayeesSchema,
  listPayeesTool,
  MergePayeesSchema,
  mergePayeesTool,
  UpsertPayeeSchema,
  upsertPayeeTool,
} from './payees';
import { UpsertCategorySchema, upsertCategoryTool } from './categories';
import { ListLabelsSchema, listLabelsTool } from './labels';
import { GetMonthlyPlanSchema, getMonthlyPlanTool } from './monthly-plan';
import {
  GetPortfolioSchema,
  getPortfolioTool,
  RecordPortfolioSupplySchema,
  recordPortfolioSupplyTool,
  UpdatePortfolioSchema,
  updatePortfolioTool,
  DeletePortfolioSupplySchema,
  deletePortfolioSupplyTool,
  GetPortfolioNotesSchema,
  getPortfolioNotesTool,
  SavePortfolioNoteSchema,
  savePortfolioNoteTool,
  DeletePortfolioNoteSchema,
  deletePortfolioNoteTool,
} from './portfolio';

/** Finances has no server instructions, so the receipt tools carry the link to the shopping lists. */
const CHECK_OFF_BOUGHT_ITEMS =
  'After a shop purchase (a receipt, or a groceries / household expense), also check off what was bought on the ' +
  "user's shopping list when the Shopping & Deals connector is available: shopping_list_get, then " +
  'shopping_list_update_items with action check for the items that match; leave items you are unsure about open.';

const financeTools = [
  defineTool({
    name: 'finances_list_context',
    description:
      'Returns all accounts, categories (with icon and color), and groups in a single call. ' +
      'Call this first before using any other finances tool that requires an accountId or categoryId. ' +
      'Use account IDs for transaction tools and category IDs for budget tools. ' +
      'Accounts carry bankName and cardLastFour (card endings and account numbers, comma-separated) when set: use them to match a bank message, statement or receipt to its account. ' +
      'Archived accounts are excluded by default; pass includeArchived: true to include them.',
    inputSchema: ListContextSchema.shape,
    annotations: { readOnlyHint: true },
    callback: listContextTool,
  }),
  defineTool({
    name: 'finances_upsert_account',
    description:
      'Create a new account or update an existing one. ' +
      'Omit id to create; provide id to update only the fields you supply. ' +
      'Use openingBalance + openingDate to record a starting balance as a correction transaction — ' +
      'this does not overwrite existing transaction history. ' +
      'To create a loan account use finances_add_loan instead; for a term deposit use finances_add_deposit.',
    inputSchema: UpsertAccountSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: upsertAccountTool,
  }),
  defineTool({
    name: 'finances_correct_account_balance',
    description:
      "Reconcile an account by setting it to its correct real-world balance, in the account's own currency. " +
      'Provide the actual balance the account should have — the tool computes and records the correction amount atomically ' +
      'from the live database balance, so you must NOT pre-compute or pass a delta. ' +
      'The correction is recorded as a marked transaction (excluded from spending reports and cashflow) ' +
      'and is visible in the account ledger. ' +
      'Use this after importing statements, syncing with a bank, or spotting a discrepancy.',
    inputSchema: CorrectAccountBalanceSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: correctAccountBalanceTool,
  }),
  defineTool({
    name: 'finances_add_loan',
    description:
      'Create a loan account from the key loan parameters. ' +
      'The opening balance is set automatically from the principal — do not use finances_upsert_account for loans. ' +
      'Record each repayment as a transfer from your bank/cash account to this loan account using finances_add_transactions. ' +
      'The amortization schedule (remaining principal, monthly payment, payoff date) is computed automatically and ' +
      'visible in the Hub under the account detail view.',
    inputSchema: AddLoanSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: addLoanTool,
  }),
  defineTool({
    name: 'finances_add_deposit',
    description:
      'Create a fixed-term deposit (or bond) account and fund it. ' +
      'Money really moves: the principal is recorded as a transfer from sourceAccountId on startDate, ' +
      'so do not also log the funding with finances_add_transactions. ' +
      'One account can represent several identical bank deposits (tranches). ' +
      'payout "capitalized" compounds: each period net interest (gross minus tax, withheld every period) is credited to the deposit ' +
      'and earns interest; capitalizationFrequency is monthly (default), quarterly or at_maturity. ' +
      'Returns depositSummary (maturity date, expected gross/tax/net interest, projectedMaturityBalance, guarantee check with ' +
      'guaranteeBreachDate and maxPrincipalWithinGuarantee, capitalizationDelta) and the schedule (opening balance, gross, tax, net, closing balance per period). ' +
      'Use finances_record_deposit_interest for each interest period, finances_update_deposit to switch payout/capitalization mid-term, ' +
      'and finances_close_deposit at maturity.',
    inputSchema: AddDepositSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: addDepositTool,
  }),
  defineTool({
    name: 'finances_record_deposit_interest',
    description:
      'Record one interest payout of a deposit as income of the NET amount (after tax withheld) into its payout account ' +
      '(or into the deposit itself when that period is capitalized, so the deposit balance and net worth grow instead). ' +
      'Gross, tax and net are kept on the transaction. ' +
      'Omit net to record the next scheduled payout; pass net/tax to match what the bank actually paid. ' +
      'Prefer this over finances_add_transactions for deposit interest so interestReceivedToDate stays correct.',
    inputSchema: RecordDepositInterestSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: recordDepositInterestTool,
  }),
  defineTool({
    name: 'finances_close_deposit',
    description:
      'Close a deposit at maturity or break it early: transfers the remaining balance back to the return account, ' +
      'marks the deposit matured/broken and archives it so it leaves net worth. ' +
      'For an early break pass clawbackAmount if the bank reclaimed interest already paid out. ' +
      'If the bank keeps capitalized interest, pass returnAmount (what it actually returns, below the balance): the difference is ' +
      'recorded as a forfeited-interest expense (category Interest) on the deposit so its balance reaches 0.',
    inputSchema: CloseDepositSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: closeDepositTool,
  }),
  defineTool({
    name: 'finances_update_deposit',
    description:
      'Turn capitalization on or off (or change its frequency) for an existing deposit from an effectiveDate, ' +
      'e.g. payout "capitalized" or "monthly". Periods before effectiveDate keep their old mode and recorded history; ' +
      'the schedule is recomputed from that date. Returns the new depositSummary and full schedule. ' +
      'Switching to a paid-out mode needs a payout account (payoutAccountId).',
    inputSchema: UpdateDepositSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: updateDepositTool,
  }),
  defineTool({
    name: 'finances_upsert_category',
    description:
      'Create a new spending category or update an existing one. ' +
      'Omit id to create; provide id to update only the fields you supply. ' +
      'name, icon and color are required when creating; on update omitted fields are left unchanged. ' +
      'Use groupName to assign the category to a group (the "parent" section visible in the Hub); ' +
      'if the group does not exist, it is created automatically. ' +
      'Set monthlyTarget to define a monthly spending limit; pass null to remove it. ' +
      'Use finances_list_context to see available group names.',
    inputSchema: UpsertCategorySchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: upsertCategoryTool,
  }),
  defineTool({
    name: 'finances_list_payees',
    description:
      'List all payees for the active budget, with optional fuzzy search and pagination. ' +
      'Fuzzy search matches against payee name and aliases — characters must appear in order but need not be adjacent. ' +
      'Results are sorted by usage frequency (most-used first), then by most-recently used, then alphabetically. ' +
      'Use limit and offset for pagination.',
    inputSchema: ListPayeesSchema.shape,
    annotations: { readOnlyHint: true },
    callback: listPayeesTool,
  }),
  defineTool({
    name: 'finances_upsert_payee',
    description:
      'Create a new payee or update an existing one. ' +
      'If a payee with the given name (or matching alias) already exists, it is returned as-is. ' +
      'Provide alias to add an alternative name that will be recognized during transaction entry — ' +
      'for example, alias "Starbucks Coffee" maps to the canonical payee "Starbucks". ' +
      'Use this tool before adding transactions when you know the payee does not yet exist, ' +
      'or after adding transactions that returned a payee_not_found error.',
    inputSchema: UpsertPayeeSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: upsertPayeeTool,
  }),
  defineTool({
    name: 'finances_merge_payees',
    description:
      'Merge duplicate payees: all transactions from sourceIds are reassigned to targetId, ' +
      'then the source payees are deleted. ' +
      'Optionally rename the target payee to a canonical name after the merge. ' +
      'This operation is irreversible — confirm payee IDs from finances_upsert_payee or prior tool responses before calling.',
    inputSchema: MergePayeesSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: mergePayeesTool,
  }),
  defineTool({
    name: 'finances_list_labels',
    description:
      'List known label strings for the active budget, with optional fuzzy search to narrow results. ' +
      'Use the returned values for autocomplete when adding or updating transactions with labels. ' +
      'To fetch transactions by label, use finances_query_transactions with the label filter.',
    inputSchema: ListLabelsSchema.shape,
    annotations: { readOnlyHint: true },
    callback: listLabelsTool,
  }),
  defineTool({
    name: 'finances_add_transactions',
    description:
      'Record one or more transactions (expenses, income, or transfers) against a single account in one call. ' +
      'Provide accountId at the root — all transactions in the batch go to the same account. ' +
      'Accepts an array so a full batch parsed from a bank screenshot can be submitted in one step. ' +
      'If payeeName matches an existing canonical payee alias, the existing payee is reused instead of creating a duplicate. ' +
      'Each item is processed independently — a duplicate warning on one does not block the others. ' +
      'Only populate the notes field when you have meaningful information to add. ' +
      'The tool automatically detects possible duplicates (same account, date and amount; payee equal unless either side has none) and includes a warning in the result if found. ' +
      'categoryId is optional for all transaction types including transfers. ' +
      'For loan repayments and other categorised transfers, set categoryId to track the spending. ' +
      '\n\nRefunds: when money comes back for something the user paid (a friend repaying their share of a bill, a shop or ' +
      'school refund), record it as income with refundOfTransactionId = the original expense (look it up with ' +
      'finances_query_transactions; for a bill paid in several transfers, split the repayments across them). Reports then ' +
      'subtract it from that expense, in its category and month, and do not count it as income. Leave it unset for real ' +
      'income (salary, gifts, allowances, selling own things), even when a category is set.' +
      '\n\nCurrencies: every account has its own currency and the stored amount is always in it. ' +
      'If the user paid in another currency, pass amount + currency as given (e.g. 100 RON from the EUR account); ' +
      'it is converted at `rate` when the user states one (e.g. "24 USD @ 17.4669"), otherwise at the transaction-date market rate. ' +
      'Transfers between accounts in different currencies need toAmount = what the destination received in its own currency ' +
      '(e.g. 6033.03 MDL → toAmount 300 EUR); if it is unknown, ask the user — the call is rejected rather than guessed. ' +
      'Results return amount + currency (account currency), reportingAmount in the budget currency, and both legs for transfers. ' +
      'If a payeeName is not recognized and createPayee is false (default), the call returns a payee_not_found error — ' +
      'use finances_upsert_payee to create the payee first, or set createPayee: true to create it automatically. ' +
      '\n\nExtras field guidance:\n' +
      '- extras is optional. Provide it only when you have meaningful structured metadata beyond the core transaction fields. ' +
      '- For receipt transactions, populate extras.items with the line items that are clearly visible on the receipt. ' +
      '  Only include items you can actually read — do not guess, infer, or fabricate entries that are not visible. ' +
      '  If line items are partially illegible or absent, omit the items array entirely. ' +
      '- extras.taxAmount, tipAmount, deliveryAmount, discountAmount should only be set when those values are explicitly shown on the receipt. ' +
      '- extras.deliveryAmount is for the delivery fee on a delivery order (e.g. food delivery), when the receipt shows one. ' +
      '- extras.rawInput should contain the original text or description the transaction was parsed from. ' +
      '- If a receipt is not available yet at logging time, log the transaction without extras and call ' +
      '  finances_itemize_transaction once the receipt is available to add items later.\n\n' +
      CHECK_OFF_BOUGHT_ITEMS,
    inputSchema: AddTransactionsSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: addTransactionsTool,
  }),
  defineTool({
    name: 'finances_update_transaction',
    description:
      'Edit an existing transaction. Only transactions you added can be updated. ' +
      'Account balances are recomputed atomically when amount, account, or type changes. ' +
      'amount is in the account currency unless currency is given; pass rate for a manual exchange rate and toAmount for the received ' +
      'side of a cross-currency transfer. The budget-currency reporting value is re-frozen only when money fields or the date change. ' +
      'categoryId is supported for all transaction types including transfers; pass null to clear it. ' +
      'refundOfTransactionId links an income as a refund of an expense (null unlinks); an expense with refunds cannot be ' +
      'deleted or changed to another type until they are unlinked. ' +
      'This tool does NOT support editing receipt line items or other extras fields (payeeAddress, receiptNumber, ' +
      'taxAmount, tipAmount, deliveryAmount, discountAmount) — use finances_itemize_transaction for those.',
    inputSchema: UpdateTransactionSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: updateTransactionTool,
  }),
  defineTool({
    name: 'finances_itemize_transaction',
    description:
      'Add or update receipt metadata (line items, tax/tip/delivery/discount amounts, receipt number, payee address) on a ' +
      'transaction that already exists. Any budget member can itemize a transaction that has no line items yet; once it has items, ' +
      'only the member who added it can change them. Use this when a transaction was ' +
      "logged quickly without a receipt and one becomes available later, or to merge a second receipt's line items " +
      'into an existing transaction. ' +
      'items fully REPLACES the existing items array — it is not a merge, so pass the complete set of items you want ' +
      'on the transaction (including any already recorded). Fields you omit keep their previously stored value. ' +
      'Only include line items you can actually read from the receipt — do not guess or fabricate entries. ' +
      'When the result has `check`, the category or payee was a guess: settle it from the items as it says. ' +
      CHECK_OFF_BOUGHT_ITEMS,
    inputSchema: ItemizeTransactionSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: itemizeTransactionTool,
  }),
  defineTool({
    name: 'finances_delete_transaction',
    description:
      'Delete a transaction. Only transactions you added can be deleted. ' +
      'The balance effect is reversed atomically. An expense with linked refunds cannot be deleted until they are unlinked.',
    inputSchema: DeleteTransactionSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: deleteTransactionTool,
  }),
  defineTool({
    name: 'finances_query_transactions',
    description:
      'Search and list transactions with optional filters. Returns resolved account, category, and payee names inline. ' +
      'payeeName matching is alias-aware for existing payees. ' +
      'itemName performs a fuzzy match against receipt line item names captured in extras (e.g. find the transaction where you bought "Carlsberg" beer), independent of the includeExtras flag. ' +
      'Correction transactions are excluded by default. Supports pagination via limit/offset. ' +
      'A refund shows refundOfTransactionId; an expense with refunds shows refundedAmount and netReportingAmount (what it really cost).',
    inputSchema: QueryTransactionsSchema.strict(),
    annotations: { readOnlyHint: true },
    callback: queryTransactionsTool,
  }),
  defineTool({
    name: 'finances_get_budget_progress',
    description:
      'Show category spending vs monthly targets for a given month (defaults to current month). ' +
      'Use to answer "how am I doing on my budget?" or "what categories am I over on?"',
    inputSchema: GetBudgetProgressSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getBudgetProgressTool,
  }),
  defineTool({
    name: 'finances_get_cashflow_summary',
    description:
      'Summarise income vs expenses and net cashflow for a date range. ' +
      'Breaks results down by month for multi-month ranges.',
    inputSchema: GetCashflowSummarySchema.shape,
    annotations: { readOnlyHint: true },
    callback: getCashflowSummaryTool,
  }),
  defineTool({
    name: 'finances_get_spending_by_payee',
    description:
      'Show total spend per payee for a date range, sorted by highest spend. ' +
      'Optionally filter by categoryId to see top payees within a specific category. ' +
      'Use to answer "where am I spending the most?" or "how much did I spend at [shop]?" ' +
      'or "which restaurants did I visit most in the Food category?"',
    inputSchema: GetSpendingByPayeeSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getSpendingByPayeeTool,
  }),
  defineTool({
    name: 'finances_get_spending_aggregates',
    description:
      'Flexible aggregation: group spending by category, payee, account, month, or transaction type. ' +
      'Use for ad-hoc analysis like "food spend month by month" or "compare accounts by outflow".',
    inputSchema: GetSpendingAggregatesSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getSpendingAggregatesTool,
  }),
  defineTool({
    name: 'finances_get_comparison',
    description:
      'Compare spending between two time periods side by side. ' +
      'Returns each group (category, payee, account, or month) with period1 and period2 totals, ' +
      'plus absoluteDelta (period2 - period1) and percentDelta (% change relative to period1). ' +
      'Use for year-over-year analysis, "how did last month compare to the same month last year?", ' +
      'or any two arbitrary date ranges.',
    inputSchema: GetComparisonSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getComparisonTool,
  }),
  defineTool({
    name: 'finances_get_monthly_plan',
    description:
      'Fetch the monthly budget plan for a given YYYY-MM month. ' +
      'Returns the plan header (availableAmount, incomeAccountId), all line items with resolved category/merchant/account names, and a computed summary (planned, remainingPotential, remainingReal, assignedCount, totalCount). ' +
      'Returns exists:false if no plan exists. ' +
      'Use before suggesting transactions or plan edits. ' +
      "Treat the plan as a soft signal of the user's intentions — not a strict budget — and don't flag mismatches with actual transactions.",
    inputSchema: GetMonthlyPlanSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getMonthlyPlanTool,
  }),
  defineTool({
    name: 'finances_get_net_worth_summary',
    description:
      'Current net worth snapshot across all non-archived accounts, broken down by account type. ' +
      'Includes 12-month history from saved snapshots.',
    inputSchema: GetNetWorthSummarySchema.shape,
    annotations: { readOnlyHint: true },
    callback: getNetWorthSummaryTool,
  }),
  defineTool({
    name: 'finances_get_account_flows',
    description:
      'Per-account flow decomposition for a date range: opening balance, closing balance, inflows (income + transfers in), ' +
      'outflows (expenses + transfers out), and net delta. Omit accountId to cover every non-archived account. ' +
      "Each account's reconciles flag is false when a balance correction landed inside the period — " +
      'a signal of a missing or misclassified transaction that had to be manually reconciled. ' +
      'Use to answer "where did money move in/out of my accounts this month?" or to audit one account\'s balance movement.',
    inputSchema: GetAccountFlowsSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getAccountFlowsTool,
  }),
  defineTool({
    name: 'finances_get_savings_contributions',
    description:
      'Net amount transferred into savings/tracking/investment accounts for a date range — "did I actually save ' +
      'something this period, net of any withdrawals?" Returns a combined total, a per-account breakdown, and the ' +
      'same metric for the immediately preceding period of equal length for a quick delta. Each account amount is ' +
      "given both in its own currency and converted to the budget's default currency ({ original, converted }, " +
      "each { amount, currency }) — the combined total is always in the budget's default currency. " +
      'Loan repayments are not included — use finances_get_account_flows or finances_get_net_worth_summary for debt paydown.',
    inputSchema: GetSavingsContributionsSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getSavingsContributionsTool,
  }),
  defineTool({
    name: 'finances_get_portfolio',
    description:
      'Investment portfolio snapshot: settings, per-ETF holdings with current EOD value, profit (with and without fees), ' +
      'actual vs target allocation with deviations, totals, plus the most recent supply events. ' +
      'Use to answer "how is my portfolio doing?" or before recording a new supply. ' +
      'pricesAsOf indicates how fresh the cached EOD prices are. ' +
      'cadence measures contributed cash against the planned monthly contribution — use it to answer ' +
      '"am I ahead of schedule?" (status, difference, monthsAhead) and "when is my next buy due?" ' +
      '(coveredThroughMonth, nextContributionMonth, dueNow, amountDueNow); it is null when no monthly plan is set. ' +
      "recentNotes holds the user's latest journal entries (why they bought, lessons learned) — take them into account " +
      'when advising and search the rest with finances_get_portfolio_notes.',
    inputSchema: GetPortfolioSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getPortfolioTool,
  }),
  defineTool({
    name: 'finances_record_portfolio_supply',
    description:
      'Record an investment supply event: one date where cash was contributed and ETF units were bought, ' +
      'with one line per ticker (units, price per unit, fee). Symbols are matched case-insensitively against ' +
      'the portfolio positions from finances_get_portfolio. totalAmount defaults to the sum of lines. ' +
      'To edit an existing supply, delete it with finances_delete_portfolio_supply and record it again.',
    inputSchema: RecordPortfolioSupplySchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: recordPortfolioSupplyTool,
  }),
  defineTool({
    name: 'finances_update_portfolio',
    description:
      'Create the investment portfolio or update its settings and positions. ' +
      'Settings: name, base currency, projection assumptions (pessimistic/expected/optimistic annual return %, planned monthly contribution), ' +
      'and an optional target amount goal shown on graphs (pass null to clear it). ' +
      'Contribution cadence: cadenceAnchorMonth (YYYY-MM the plan accrues from; null falls back to the first supply month) ' +
      'and cadenceTolerancePct (how far a contribution may drift and still count as on schedule). ' +
      'Positions are upserted by symbol; yahooSymbol (e.g. SPYL.DE) is required when adding a new position. ' +
      'Target allocations across all positions must sum to 100%.',
    inputSchema: UpdatePortfolioSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: updatePortfolioTool,
  }),
  defineTool({
    name: 'finances_delete_portfolio_supply',
    description: 'Delete a portfolio supply event and all its per-ticker lines.',
    inputSchema: DeletePortfolioSupplySchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: deletePortfolioSupplyTool,
  }),
  defineTool({
    name: 'finances_get_portfolio_notes',
    description:
      "Search the user's portfolio journal: notes about buys, skipped buys, market events and lessons, newest first. " +
      'Call it when the user asks whether to buy now, how a past buy went, or what they decided earlier — ' +
      'past decisions and lessons ("I bought before the scheduled date during a dip but should have waited") are ' +
      'context for the answer. Filter by text, kind (note/decision/lesson/idea) and date range.',
    inputSchema: GetPortfolioNotesSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getPortfolioNotesTool,
  }),
  defineTool({
    name: 'finances_save_portfolio_note',
    description:
      "Save a note to the user's portfolio journal, or edit one by passing noteId. Use it when the user wants to " +
      'remember a decision, a regret, a market observation or an idea about their investments. Write the body in ' +
      "the user's own words with the reasoning and outcome, and set kind: decision, lesson, idea or plain note. " +
      'date is the day the note is about and defaults to today.',
    inputSchema: SavePortfolioNoteSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: savePortfolioNoteTool,
  }),
  defineTool({
    name: 'finances_delete_portfolio_note',
    description: 'Delete a portfolio journal note by id (from finances_get_portfolio_notes).',
    inputSchema: DeletePortfolioNoteSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: deletePortfolioNoteTool,
  }),
];

export function registerFinancesTools(server: McpServer): void {
  registerTools(server, financeTools);
}
