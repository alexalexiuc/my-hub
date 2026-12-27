export const AccountTypes = {
  Cash: 'cash',
  Bank: 'bank',
  Investment: 'investment',
  Tracking: 'tracking',
  BorrowedLent: 'borrowed_lent',
  Loan: 'loan',
  Deposit: 'deposit',
  CreditCard: 'credit_card',
  Goal: 'goal',
} as const;
export type AccountType = (typeof AccountTypes)[keyof typeof AccountTypes];

export const TransactionTypes = {
  Expense: 'expense',
  Income: 'income',
  Transfer: 'transfer',
} as const;
export type TransactionType = (typeof TransactionTypes)[keyof typeof TransactionTypes];

export const SupportedCurrencies = ['EUR', 'USD', 'GBP', 'MDL', 'RON', 'UAH', 'CHF', 'JPY', 'CAD', 'AUD'] as const;
export type SupportedCurrency = (typeof SupportedCurrencies)[number];

/** Where an FX rate used to convert a transaction amount came from. */
export const FxRateSources = {
  /** Entered by the user (e.g. the rate printed on a bank statement or exchange receipt). */
  User: 'user',
  /** Daily market rate looked up for the transaction date. */
  Market: 'market',
} as const;
export type FxRateSource = (typeof FxRateSources)[keyof typeof FxRateSources];

/** Who published a cached daily exchange rate (`finance_currency_rates.source`). */
export const ExchangeRateProviders = {
  /** National Bank of Moldova official rate — the source for every pair with MDL. */
  Bnm: 'bnm',
  /** Free market-rate API (@fawazahmed0/currency-api) — the fallback, and the source of rows stored before official sources. */
  CurrencyApi: 'currency-api',
} as const;
export type ExchangeRateProvider = (typeof ExchangeRateProviders)[keyof typeof ExchangeRateProviders];

export const LentDirections = {
  Gave: 'gave',
  Received: 'received',
} as const;
export type LentDirection = (typeof LentDirections)[keyof typeof LentDirections];

/**
 * Where the portfolio's cash contributions stand against the planned monthly
 * schedule (dollar-cost-averaging cadence). Derived, never persisted.
 */
export const ContributionCadenceStatuses = {
  /** Contributed more than the plan requires, beyond the tolerance band. */
  Ahead: 'ahead',
  /** Within the tolerance band of the plan — a slightly-off contribution still counts. */
  OnTrack: 'on_track',
  /** Contributed less than the plan requires, beyond the tolerance band. */
  Behind: 'behind',
} as const;
export type ContributionCadenceStatus = (typeof ContributionCadenceStatuses)[keyof typeof ContributionCadenceStatuses];

/** Default tolerance band, as a percentage of one monthly contribution. */
export const DEFAULT_CADENCE_TOLERANCE_PCT = 10;

// Category icons — mapped to UI components (e.g. Lucide icons) by the frontend.
// Add new values here first; the frontend mapping lives in the Hub package.
export const CategoryIcons = {
  // Food & drink
  ShoppingCart: 'shopping_cart',
  UtensilsCrossed: 'utensils_crossed',
  Coffee: 'coffee',
  // Transport
  Car: 'car',
  Bus: 'bus',
  Plane: 'plane',
  Motorbike: 'motorbike',
  // Home & utilities
  Home: 'home',
  Zap: 'zap', // electricity / utilities
  Wifi: 'wifi',
  // Health
  Heart: 'heart',
  Pill: 'pill',
  // Entertainment & lifestyle
  Tv: 'tv',
  Music: 'music',
  Gamepad2: 'gamepad2',
  // Finance
  Banknote: 'banknote',
  TrendingUp: 'trending_up',
  CreditCard: 'credit_card',
  // Shopping
  ShoppingBag: 'shopping_bag',
  Gift: 'gift',
  // Education & work
  BookOpen: 'book_open',
  Briefcase: 'briefcase',
  // Misc
  Tag: 'tag',
  MoreHorizontal: 'more_horizontal',
  // Personal & lifestyle
  Dumbbell: 'dumbbell',
  PawPrint: 'paw_print',
  Baby: 'baby',
  Scissors: 'scissors',
  // Finance & obligations
  Receipt: 'receipt',
  Fuel: 'fuel',
  Shield: 'shield',
  Landmark: 'landmark',
  // Entertainment & activities
  Drama: 'drama',
  HelpCircle: 'help_circle',
  // Clothing
  Pants: 'pants',
  // Transport
  SquareParking: 'square_parking',
  Truck: 'truck',
  // Home & cleaning
  Sparkles: 'sparkles',
  // Travel & lifestyle
  Backpack: 'backpack',
  Palmtree: 'palmtree',
  // Tech & devices
  Laptop: 'laptop',
  Bot: 'bot',
  Smartphone: 'smartphone',
  // Finance
  Euro: 'euro',
  Building2: 'building_2',
  Coins: 'coins',
  // Food & drink (extras)
  Wine: 'wine',
  // Health (extras)
  Hospital: 'hospital',
} as const;
export type CategoryIcon = (typeof CategoryIcons)[keyof typeof CategoryIcons];

// ---- Type-specific JSONB detail interfaces (financeAccounts.details) ----
// Moved to packages/shared/src/types/account-details.ts — re-exported here for backwards compat.
export type {
  AccountDetails,
  BaseAccountDetails,
  BankAccountDetails,
  CashAccountDetails,
  CreditCardAccountDetails,
  InvestmentAccountDetails,
  LoanAccountDetails,
  DepositAccountDetails,
  BorrowedLentAccountDetails,
  GoalAccountDetails,
  TrackingAccountDetails,
} from '../types/account-details';
export { getAccountDetails } from '../types/account-details';

// ---- Deposit account constants ----

/** What kind of instrument a deposit account represents. */
export const DepositInstruments = { BankDeposit: 'bank_deposit', StateBond: 'state_bond' } as const;
export type DepositInstrument = (typeof DepositInstruments)[keyof typeof DepositInstruments];

/** How the deposit's rate behaves over its term. Only `fixed` is computed exactly in v1. */
export const DepositRateTypes = {
  Fixed: 'fixed',
  FixedThenFloating: 'fixed_then_floating',
  Floating: 'floating',
} as const;
export type DepositRateType = (typeof DepositRateTypes)[keyof typeof DepositRateTypes];

/** When a deposit pays its interest out. */
export const DepositPayouts = {
  Monthly: 'monthly',
  Quarterly: 'quarterly',
  Semiannual: 'semiannual',
  AtMaturity: 'at_maturity',
  Capitalized: 'capitalized',
} as const;
export type DepositPayout = (typeof DepositPayouts)[keyof typeof DepositPayouts];

/** How often a capitalized deposit credits its net interest to the balance. */
export const DepositCapitalizationFrequencies = {
  Monthly: 'monthly',
  Quarterly: 'quarterly',
  AtMaturity: 'at_maturity',
} as const;
export type DepositCapitalizationFrequency =
  (typeof DepositCapitalizationFrequencies)[keyof typeof DepositCapitalizationFrequencies];

/** Frequency used when a capitalized deposit does not name one. */
export const DEFAULT_DEPOSIT_CAPITALIZATION_FREQUENCY: DepositCapitalizationFrequency =
  DepositCapitalizationFrequencies.Monthly;

/** Months between capitalizations per frequency (null = once, at the end of the mode's period). */
export const DEPOSIT_CAPITALIZATION_INTERVAL_MONTHS: Record<DepositCapitalizationFrequency, number | null> = {
  [DepositCapitalizationFrequencies.Monthly]: 1,
  [DepositCapitalizationFrequencies.Quarterly]: 3,
  [DepositCapitalizationFrequencies.AtMaturity]: null,
};

/** Lifecycle of a deposit; set to matured/broken by the close action. */
export const DepositStatuses = { Active: 'active', Matured: 'matured', Broken: 'broken' } as const;
export type DepositStatus = (typeof DepositStatuses)[keyof typeof DepositStatuses];

/** Months between interest payouts per payout mode (null = no periodic payout). */
export const DEPOSIT_PAYOUT_INTERVAL_MONTHS: Record<DepositPayout, number | null> = {
  [DepositPayouts.Monthly]: 1,
  [DepositPayouts.Quarterly]: 3,
  [DepositPayouts.Semiannual]: 6,
  [DepositPayouts.AtMaturity]: null,
  [DepositPayouts.Capitalized]: null,
};

/** Default withholding tax (%) on deposit interest for a Moldovan resident, by instrument. */
export const DEFAULT_DEPOSIT_TAX_RATE: Record<DepositInstrument, number> = {
  [DepositInstruments.BankDeposit]: 6,
  [DepositInstruments.StateBond]: 0,
};

// ---- Account type metadata ----

/** Short display names for account types. */
export const ACCOUNT_TYPE_NAMES: Record<AccountType, string> = {
  [AccountTypes.Bank]: 'Bank',
  [AccountTypes.Cash]: 'Cash',
  [AccountTypes.CreditCard]: 'Credit Card',
  [AccountTypes.Investment]: 'Investment',
  [AccountTypes.Goal]: 'Goal',
  [AccountTypes.Loan]: 'Loan',
  [AccountTypes.Deposit]: 'Deposit',
  [AccountTypes.Tracking]: 'Tracking',
  [AccountTypes.BorrowedLent]: 'Borrowed/Lent',
};

/**
 * Matches the `cardLastFour` account detail: comma-separated card endings (exactly 4 digits) and account
 * numbers (IBAN or internal, no spaces), e.g. "1234", "1234,5678" or "1234,22500012345". Several endings cover
 * cards that show a different last-4 on statements depending on how they were charged — the physical card vs.
 * a tokenized Apple Pay/Google Pay wallet version. A 16-digit number is refused: it is most likely a full card
 * number, which must not be stored.
 */
export const CARD_LAST_FOUR_PATTERN =
  /^(?:\d{4}|(?!\d{16}(?:,|$))[A-Z0-9]{5,34})(?:,(?:\d{4}|(?!\d{16}(?:,|$))[A-Z0-9]{5,34}))*$/;

/** Account types treated as liabilities — their balance subtracts from net worth and available balance. */
export const LIABILITY_ACCOUNT_TYPES = new Set<AccountType>([AccountTypes.CreditCard, AccountTypes.Loan]);

/** Human-readable description shown in the Add Account form. */
export const ACCOUNT_TYPE_DESCRIPTIONS: Record<AccountType, string> = {
  [AccountTypes.Bank]: 'Checking or savings account at a bank. Tracks day-to-day spending and deposits.',
  [AccountTypes.Cash]: 'Physical cash you hold. Great for tracking wallet or petty-cash balances.',
  [AccountTypes.CreditCard]: 'Credit card with a revolving limit. Tracks statement balance and available credit.',
  [AccountTypes.Investment]: 'Brokerage, pension, or crypto portfolio. Tracks current value vs. amount deposited.',
  [AccountTypes.Loan]:
    'Mortgage, car loan, or instalment plan. Tracks remaining principal and generates a repayment schedule.',
  [AccountTypes.Deposit]:
    'Term deposit or bond at a fixed rate. Tracks expected interest, tax, maturity date and the payout schedule.',
  [AccountTypes.Goal]: 'Savings pot with a target amount. Progress bar shows how close you are to your goal.',
  [AccountTypes.Tracking]:
    'Savings or assets you want to follow in net worth (e.g. a reserve, a car or property). Transfers in and out count as savings.',
  [AccountTypes.BorrowedLent]: 'Tracks money you lent to or borrowed from someone, with optional due date.',
};

/**
 * Account types that can be selected as the source account for expense or income transactions.
 * Investment, Loan, Goal, and BorrowedLent accounts are excluded because they represent
 * non-transactional balances — money flows in/out via transfers, not direct expense/income entries.
 */
export const EXPENSE_ACCOUNT_TYPES = new Set<AccountType>([
  AccountTypes.Bank,
  AccountTypes.Cash,
  AccountTypes.CreditCard,
]);

/**
 * Account types for which the Accounts page month income/spending mini stat
 * (`monthIncome`/`monthExpenses`) is meaningful — everyday transaction accounts only.
 */
export const CASHFLOW_ACCOUNT_TYPES = new Set<AccountType>([AccountTypes.Bank, AccountTypes.Cash]);

export const TransactionSources = {
  hub: 'hub',
  mcp: 'mcp',
  /** Added by the Hub itself, e.g. from a scanned receipt. */
  automation: 'automation',
  import: 'import',
  /** Sent to `/api/external` with an API key. */
  api: 'api',
} as const;
export type TransactionSource = (typeof TransactionSources)[keyof typeof TransactionSources];
export const transactionSourceValues = Object.values(TransactionSources) as TransactionSource[];

/** Labels of payments nobody typed in. */
export const PaymentLabels = {
  /** Added by a bank message or a receipt. */
  Auto: 'auto',
  /** Its category or payee is a guess or missing. */
  Check: 'check',
} as const;

export const ImportBatchStatuses = {
  completed: 'completed',
  rolledBack: 'rolled_back',
} as const;
export type ImportBatchStatus = (typeof ImportBatchStatuses)[keyof typeof ImportBatchStatuses];

export const PortfolioSupplyLineTypes = {
  Buy: 'buy',
  // future: Sell: 'sell', Dividend: 'dividend'
} as const;
export type PortfolioSupplyLineType = (typeof PortfolioSupplyLineTypes)[keyof typeof PortfolioSupplyLineTypes];

export const PortfolioNoteKinds = {
  Note: 'note',
  Decision: 'decision',
  Lesson: 'lesson',
  Idea: 'idea',
} as const;
export type PortfolioNoteKind = (typeof PortfolioNoteKinds)[keyof typeof PortfolioNoteKinds];

export const TickerPriceSources = {
  Yahoo: 'yahoo',
  Stooq: 'stooq',
} as const;
export type TickerPriceSource = (typeof TickerPriceSources)[keyof typeof TickerPriceSources];

// ─── Portfolio drawdown ("Dip gauge") ──────────────────────────────────────

/** Chart ranges for the drawdown series, in calendar days (`null` = from the first supply). */
export const DrawdownRanges = {
  '1M': 30,
  '3M': 91,
  '6M': 182,
  '1Y': 365,
  All: null,
} as const;
export type DrawdownRange = keyof typeof DrawdownRanges;

/** Short rolling-peak window (calendar days) behind the headline drawdown. */
export const DRAWDOWN_SHORT_WINDOW_DAYS = 30;
/** Long rolling-peak window (calendar days), the 52-week drawdown. */
export const DRAWDOWN_LONG_WINDOW_DAYS = 365;
/** Price history needed before the first shown day so the long window is full from day one. */
export const DRAWDOWN_HISTORY_BUFFER_DAYS = DRAWDOWN_LONG_WINDOW_DAYS + DRAWDOWN_SHORT_WINDOW_DAYS;

/** Drawdown thresholds as fractions of the peak (negative). Amber = "pull the DCA forward". */
export const DrawdownThresholds = {
  amber: -0.05,
  red: -0.08,
} as const;
export type DrawdownLevel = 'neutral' | 'amber' | 'red';

/** Where the Hub looks for the receipt reader's unix socket when `RECEIPT_SCAN_SOCKET` is not set. */
export const RECEIPT_SCAN_SOCKET_DEFAULT = '/data/receipts/scan.sock';

/** Largest receipt photo the Hub accepts. */
export const RECEIPT_PHOTO_MAX_BYTES = 20 * 1024 * 1024;

/** Most photos of one long receipt; the receipt reader has the same limit. */
export const RECEIPT_MAX_PHOTOS = 4;

/** Where a scanned receipt is: still being read, read, or not readable. */
export const ReceiptScanStatuses = {
  Reading: 'reading',
  Done: 'done',
  Failed: 'failed',
} as const;
export type ReceiptScanStatus = (typeof ReceiptScanStatuses)[keyof typeof ReceiptScanStatuses];

/** Who decided which payment a scanned receipt belongs to. */
export const ReceiptLinkSources = {
  Auto: 'auto',
  User: 'user',
} as const;
export type ReceiptLinkSource = (typeof ReceiptLinkSources)[keyof typeof ReceiptLinkSources];

/** How long a receipt paid by card waits for the bank's own entry before a payment is added from the receipt. */
export const RECEIPT_BANK_WAIT_MINUTES = 60;

/** Older receipts are not added to Finances by themselves: they may be from before the budget was kept. */
export const RECEIPT_AUTO_ADD_MAX_DAYS = 7;

/** `extras.source` of a payment that was added from a scanned receipt. */
export const RECEIPT_EXTRAS_SOURCE = 'receipt';

/** A receipt is matched to a payment of the same amount only when their times are at most this far apart. */
export const RECEIPT_MATCH_MAX_MINUTES = 15;

/** Up to this far apart they may still be the same purchase, so no second payment is added without asking. */
export const RECEIPT_MAYBE_KNOWN_MINUTES = 30;

/** What the receipts page can show only: doubtful ones the user has not checked, or ones without a payment. */
export const ReceiptFilterStates = { Check: 'check', Unpaid: 'unpaid' } as const;
export type ReceiptFilterState = (typeof ReceiptFilterStates)[keyof typeof ReceiptFilterStates];
