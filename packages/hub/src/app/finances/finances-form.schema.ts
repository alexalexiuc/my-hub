import { z } from 'zod';
import {
  AccountDetails,
  AccountTypes,
  DEFAULT_DEPOSIT_TAX_RATE,
  DepositInstrument,
  DepositInstruments,
  DepositPayout,
  DepositPayouts,
  DepositRateType,
  DepositRateTypes,
  DepositStatus,
  DepositStatuses,
  LentDirection,
  LentDirections,
  SupportedCurrencies,
  TransactionTypes,
} from '@my-hub/shared/constants';
import { omitUndefined } from '@my-hub/shared/utils';

// --- Add Group ---

export const AddGroupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  notes: z.string(),
});

export type AddGroupValues = z.infer<typeof AddGroupSchema>;

export const defaultAddGroupValues: AddGroupValues = { name: '', notes: '' };

// --- Add Goal ---

export const AddGoalSchema = z.object({
  name: z.string().trim().min(1, 'Goal name is required'),
  targetAmount: z.string(),
  openingBalance: z.string(),
});

export type AddGoalValues = z.infer<typeof AddGoalSchema>;

export const defaultAddGoalValues: AddGoalValues = {
  name: '',
  targetAmount: '',
  openingBalance: '0',
};

export function formToGoalBody(values: AddGoalValues) {
  return {
    name: values.name.trim(),
    type: AccountTypes.Goal,
    openingBalance: values.openingBalance ? parseFloat(values.openingBalance) : 0,
    details: { type: AccountTypes.Goal, targetAmount: values.targetAmount ? parseFloat(values.targetAmount) : 0 },
  };
}

// --- Add Category ---

export const AddCategorySchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  icon: z.string().min(1, 'Icon is required'),
  color: z.string().min(1),
  notes: z.string(),
  monthlyTarget: z.string(),
  groupId: z.string(),
});

export type AddCategoryValues = z.infer<typeof AddCategorySchema>;

export function defaultAddCategoryValues(defaultGroupId?: number | null): AddCategoryValues {
  return {
    name: '',
    icon: '',
    color: '#6ee7b7',
    notes: '',
    monthlyTarget: '',
    groupId: defaultGroupId != null ? String(defaultGroupId) : '',
  };
}

export function formToCategoryBody(values: AddCategoryValues) {
  return {
    name: values.name.trim(),
    icon: values.icon,
    color: values.color,
    notes: values.notes.trim() || null,
    monthlyTarget: values.monthlyTarget ? parseFloat(values.monthlyTarget) : null,
    groupId: values.groupId ? parseInt(values.groupId) : null,
  };
}

// --- Edit Category (reuses same fields as Add) ---

export const EditCategorySchema = AddCategorySchema;
export type EditCategoryValues = AddCategoryValues;

export function categoryToEditValues(cat: {
  name: string;
  icon: string | null;
  color: string | null;
  notes: string | null;
  monthlyTarget: number | null;
  groupId: number | null;
}): EditCategoryValues {
  return {
    name: cat.name,
    icon: cat.icon ?? '',
    color: cat.color ?? '#6ee7b7',
    notes: cat.notes ?? '',
    monthlyTarget: cat.monthlyTarget != null ? String(cat.monthlyTarget) : '',
    groupId: cat.groupId != null ? String(cat.groupId) : '',
  };
}

// --- Add Account ---

export const AddAccountSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  description: z.string(),
  type: z.string(),
  // '' = the budget's default currency
  currency: z.string(),
  openingBalance: z.string(),
  // Credit Card
  creditLimit: z.string(),
  statementDay: z.string(),
  cardLastFour: z.string(),
  cardName: z.string(),
  // Bank
  bankCardLastFour: z.string(),
  bankCardName: z.string(),
  // Bank and Credit Card
  bankName: z.string(),
  accountNumber: z.string(),
  // Goal
  targetAmount: z.string(),
  // Investment
  deposited: z.string(),
  // Loan
  principal: z.string(),
  interestRate: z.string(),
  termMonths: z.string(),
  loanFirstPaymentDate: z.string(),
  linkedItemName: z.string(),
  // Borrowed/Lent
  counterpartyName: z.string(),
  direction: z.enum(LentDirections),
  dueDate: z.string(),
  // Deposit (principal / interestRate / termMonths are shared with Loan above)
  depInstitution: z.string(),
  depProductName: z.string(),
  depInstrument: z.enum(DepositInstruments),
  depStartDate: z.string(),
  depPayout: z.enum(DepositPayouts),
  depPayoutAccountId: z.string(),
  depReturnAccountId: z.string(),
  depTaxRate: z.string(),
  depTranches: z.string(),
  depGuaranteeLimit: z.string(),
  depEarlyExitRule: z.string(),
  // Deposit — funding (add mode only)
  depFundingSourceId: z.string(),
  depFundingAmount: z.string(),
});

export type AddAccountValues = z.infer<typeof AddAccountSchema>;

export const defaultAddAccountValues: AddAccountValues = {
  name: '',
  description: '',
  type: AccountTypes.Bank,
  currency: '',
  openingBalance: '0',
  creditLimit: '',
  statementDay: '',
  cardLastFour: '',
  cardName: '',
  bankCardLastFour: '',
  bankCardName: '',
  bankName: '',
  accountNumber: '',
  targetAmount: '',
  deposited: '0',
  principal: '',
  interestRate: '',
  termMonths: '',
  loanFirstPaymentDate: '',
  linkedItemName: '',
  counterpartyName: '',
  direction: LentDirections.Gave,
  dueDate: '',
  depInstitution: '',
  depProductName: '',
  depInstrument: DepositInstruments.BankDeposit,
  depStartDate: '',
  depPayout: DepositPayouts.Monthly,
  depPayoutAccountId: '',
  depReturnAccountId: '',
  depTaxRate: String(DEFAULT_DEPOSIT_TAX_RATE[DepositInstruments.BankDeposit]),
  depTranches: '',
  depGuaranteeLimit: '',
  depEarlyExitRule: '',
  depFundingSourceId: '',
  depFundingAmount: '',
};

/** Builds deposit details from the form; fixed fields (rate type, status) come from `preserved` when editing. */
function depositDetailsFromForm(
  values: AddAccountValues | EditAccountValues,
  preserved: { rateType?: DepositRateType; autoRenew?: boolean; fixedMonths?: number; status?: DepositStatus } = {},
): AccountDetails {
  const optionalNumber = (v: string) => (v.trim() !== '' && !isNaN(parseFloat(v)) ? parseFloat(v) : undefined);
  return {
    type: AccountTypes.Deposit,
    institution: values.depInstitution.trim(),
    ...(values.depProductName.trim() ? { productName: values.depProductName.trim() } : {}),
    instrument: values.depInstrument,
    principal: parseFloat(values.principal) || 0,
    interestRate: parseFloat(values.interestRate) || 0,
    rateType: preserved.rateType ?? DepositRateTypes.Fixed,
    ...(preserved.fixedMonths ? { fixedMonths: preserved.fixedMonths } : {}),
    startDate: values.depStartDate || new Date().toISOString().slice(0, 10),
    termMonths: parseInt(values.termMonths) || 0,
    payout: values.depPayout,
    ...(values.depPayoutAccountId ? { payoutAccountId: parseInt(values.depPayoutAccountId) } : {}),
    ...(values.depReturnAccountId ? { returnAccountId: parseInt(values.depReturnAccountId) } : {}),
    taxRate: optionalNumber(values.depTaxRate) ?? 0,
    ...(optionalNumber(values.depTranches) ? { tranches: Math.round(optionalNumber(values.depTranches)!) } : {}),
    ...(optionalNumber(values.depGuaranteeLimit) ? { guaranteeLimit: optionalNumber(values.depGuaranteeLimit) } : {}),
    ...(values.depEarlyExitRule.trim() ? { earlyExitRule: values.depEarlyExitRule.trim() } : {}),
    ...(preserved.autoRenew !== undefined ? { autoRenew: preserved.autoRenew } : {}),
    status: preserved.status ?? DepositStatuses.Active,
  };
}

function bankIdentityFromForm(values: Pick<AddAccountValues, 'bankName' | 'accountNumber'>) {
  return omitUndefined({
    bankName: values.bankName.trim() || undefined,
    accountNumber: values.accountNumber.trim() || undefined,
  });
}

export function formToAccountDetails(values: AddAccountValues): AccountDetails | null {
  switch (values.type) {
    case AccountTypes.Bank:
      return {
        type: AccountTypes.Bank,
        ...(values.bankCardLastFour ? { cardLastFour: values.bankCardLastFour } : {}),
        ...(values.bankCardName ? { cardName: values.bankCardName } : {}),
        ...bankIdentityFromForm(values),
      };
    case AccountTypes.CreditCard:
      return {
        type: AccountTypes.CreditCard,
        creditLimit: parseFloat(values.creditLimit) || 0,
        statementDay: parseInt(values.statementDay) || 1,
        ...(values.cardLastFour ? { cardLastFour: values.cardLastFour } : {}),
        ...(values.cardName ? { cardName: values.cardName } : {}),
        ...bankIdentityFromForm(values),
      };
    case AccountTypes.Goal:
      return { type: AccountTypes.Goal, targetAmount: parseFloat(values.targetAmount) || 0 };
    case AccountTypes.Investment:
      return { type: AccountTypes.Investment, deposited: parseFloat(values.deposited) || 0 };
    case AccountTypes.Loan:
      return {
        type: AccountTypes.Loan,
        principal: parseFloat(values.principal) || 0,
        interestRate: parseFloat(values.interestRate) || 0,
        termMonths: parseInt(values.termMonths) || 0,
        firstPaymentDate: values.loanFirstPaymentDate || new Date().toISOString().slice(0, 10),
        linkedItemName: values.linkedItemName,
      };
    case AccountTypes.Deposit:
      return depositDetailsFromForm(values);
    case AccountTypes.BorrowedLent:
      return {
        type: AccountTypes.BorrowedLent,
        counterpartyName: values.counterpartyName,
        direction: values.direction,
        dueDate: values.dueDate,
        settled: false,
      };
    default:
      return null;
  }
}

// --- Edit Account ---

export const EditAccountSchema = AddAccountSchema.omit({ openingBalance: true, type: true });
export type EditAccountValues = z.infer<typeof EditAccountSchema>;

export function accountToEditValues(acc: {
  name: string;
  description?: string | null;
  type: string;
  currency: string;
  creditLimit?: number;
  statementDay?: number;
  cardLastFour?: string;
  cardName?: string;
  bankName?: string;
  accountNumber?: string;
  targetAmount?: number;
  deposited?: number;
  principal?: number;
  interestRate?: number;
  termMonths?: number;
  firstPaymentDate?: string;
  linkedItemName?: string;
  counterpartyName?: string;
  direction?: LentDirection;
  dueDate?: string;
  institution?: string;
  productName?: string;
  instrument?: string;
  startDate?: string;
  payout?: string;
  payoutAccountId?: number;
  returnAccountId?: number;
  taxRate?: number;
  tranches?: number;
  guaranteeLimit?: number;
  earlyExitRule?: string;
}): EditAccountValues {
  return {
    name: acc.name,
    description: acc.description ?? '',
    currency: acc.currency,
    creditLimit: String(acc.creditLimit ?? ''),
    statementDay: String(acc.statementDay ?? ''),
    cardLastFour: acc.cardLastFour ?? '',
    cardName: acc.cardName ?? '',
    bankCardLastFour: acc.type === AccountTypes.Bank ? (acc.cardLastFour ?? '') : '',
    bankCardName: acc.type === AccountTypes.Bank ? (acc.cardName ?? '') : '',
    bankName: acc.bankName ?? '',
    accountNumber: acc.accountNumber ?? '',
    targetAmount: String(acc.targetAmount ?? ''),
    deposited: String(acc.deposited ?? '0'),
    principal: String(acc.principal ?? ''),
    interestRate: String(acc.interestRate ?? ''),
    termMonths: String(acc.termMonths ?? ''),
    loanFirstPaymentDate: acc.firstPaymentDate ?? '',
    linkedItemName: acc.linkedItemName ?? '',
    counterpartyName: acc.counterpartyName ?? '',
    direction: acc.direction ?? LentDirections.Gave,
    dueDate: acc.dueDate ?? '',
    depInstitution: acc.institution ?? '',
    depProductName: acc.productName ?? '',
    depInstrument: (acc.instrument as DepositInstrument | undefined) ?? DepositInstruments.BankDeposit,
    depStartDate: acc.startDate ?? '',
    depPayout: (acc.payout as DepositPayout | undefined) ?? DepositPayouts.Monthly,
    depPayoutAccountId: acc.payoutAccountId != null ? String(acc.payoutAccountId) : '',
    depReturnAccountId: acc.returnAccountId != null ? String(acc.returnAccountId) : '',
    depTaxRate: acc.taxRate != null ? String(acc.taxRate) : '',
    depTranches: acc.tranches != null ? String(acc.tranches) : '',
    depGuaranteeLimit: acc.guaranteeLimit != null ? String(acc.guaranteeLimit) : '',
    depEarlyExitRule: acc.earlyExitRule ?? '',
    depFundingSourceId: '',
    depFundingAmount: '',
  };
}

export function formToEditDetails(
  type: string,
  values: EditAccountValues,
  preserved: {
    settled?: boolean;
    rateType?: DepositRateType;
    autoRenew?: boolean;
    fixedMonths?: number;
    status?: DepositStatus;
  } = {},
): AccountDetails | null {
  switch (type) {
    case AccountTypes.Bank:
      return {
        type: AccountTypes.Bank,
        ...(values.bankCardLastFour ? { cardLastFour: values.bankCardLastFour } : {}),
        ...(values.bankCardName ? { cardName: values.bankCardName } : {}),
        ...bankIdentityFromForm(values),
      };
    case AccountTypes.CreditCard:
      return {
        type: AccountTypes.CreditCard,
        creditLimit: parseFloat(values.creditLimit) || 0,
        statementDay: parseInt(values.statementDay) || 1,
        ...(values.cardLastFour ? { cardLastFour: values.cardLastFour } : {}),
        ...(values.cardName ? { cardName: values.cardName } : {}),
        ...bankIdentityFromForm(values),
      };
    case AccountTypes.Goal:
      return { type: AccountTypes.Goal, targetAmount: parseFloat(values.targetAmount) || 0 };
    case AccountTypes.Investment:
      return { type: AccountTypes.Investment, deposited: parseFloat(values.deposited) || 0 };
    case AccountTypes.Loan:
      return {
        type: AccountTypes.Loan,
        principal: parseFloat(values.principal) || 0,
        interestRate: parseFloat(values.interestRate) || 0,
        termMonths: parseInt(values.termMonths) || 0,
        firstPaymentDate: values.loanFirstPaymentDate || new Date().toISOString().slice(0, 10),
        ...(values.linkedItemName ? { linkedItemName: values.linkedItemName } : {}),
      };
    case AccountTypes.Deposit:
      return depositDetailsFromForm(values, preserved);
    case AccountTypes.BorrowedLent:
      return {
        type: AccountTypes.BorrowedLent,
        counterpartyName: values.counterpartyName,
        direction: values.direction,
        ...(values.dueDate ? { dueDate: values.dueDate } : {}),
        settled: preserved.settled ?? false,
      };
    default:
      return null;
  }
}

// --- Create Budget ---

export const CreateBudgetSchema = z.object({
  name: z.string().trim().min(1, 'Budget name is required'),
  defaultCurrency: z.enum(SupportedCurrencies),
});

export type CreateBudgetValues = z.infer<typeof CreateBudgetSchema>;

export const defaultCreateBudgetValues: CreateBudgetValues = {
  name: '',
  defaultCurrency: 'EUR',
};

// --- Budget Settings ---

export const BudgetSettingsSchema = z.object({
  name: z.string().trim().min(1, 'Budget name is required'),
  defaultCurrency: z.enum(SupportedCurrencies),
});

export type BudgetSettingsValues = z.infer<typeof BudgetSettingsSchema>;

// --- Add Plan Item ---

export const AddPlanItemSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  amount: z
    .string()
    .min(1, 'Amount is required')
    .refine(v => !isNaN(parseFloat(v)), 'Must be a number'),
  currency: z.enum(SupportedCurrencies),
  linkedAccountId: z.string(),
  categoryId: z.string(),
});

export type AddPlanItemValues = z.infer<typeof AddPlanItemSchema>;

// --- Edit Plan Item ---

export const EditPlanItemSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  amount: z
    .string()
    .min(1, 'Amount is required')
    .refine(v => !isNaN(parseFloat(v)) && parseFloat(v) > 0, 'Must be a positive number'),
  currency: z.enum(SupportedCurrencies),
  linkedAccountId: z.string(),
  categoryId: z.string(),
  assignedAmount: z.string(),
});

export type EditPlanItemValues = z.infer<typeof EditPlanItemSchema>;

export function planItemToEditValues(
  item: {
    name: string;
    amount: number;
    currency: string;
    linkedAccountId: number | null;
    categoryId: number | null;
    assignedAmount: number;
  },
  fallbackCurrency: string,
): EditPlanItemValues {
  const currency = SupportedCurrencies.includes(item.currency as (typeof SupportedCurrencies)[number])
    ? (item.currency as (typeof SupportedCurrencies)[number])
    : (fallbackCurrency as (typeof SupportedCurrencies)[number]);
  return {
    name: item.name,
    amount: String(item.amount),
    currency,
    linkedAccountId: item.linkedAccountId != null ? String(item.linkedAccountId) : '',
    categoryId: item.categoryId != null ? String(item.categoryId) : '',
    assignedAmount: String(item.assignedAmount),
  };
}

export function formToEditPlanItem(values: EditPlanItemValues) {
  return {
    name: values.name.trim(),
    amount: parseFloat(values.amount),
    currency: values.currency,
    linkedAccountId: values.linkedAccountId ? parseInt(values.linkedAccountId, 10) : null,
    categoryId: values.categoryId ? parseInt(values.categoryId, 10) : null,
    assignedAmount: parseFloat(values.assignedAmount) || 0,
  };
}

// --- Add Transaction ---

export const AddTransactionSchema = z.object({
  txType: z.enum(TransactionTypes),
  payee: z.string(),
  amount: z.string().min(1, 'Amount is required'),
  date: z.string().min(1),
  note: z.string(),
  labels: z.array(z.string()),
});

export type AddTransactionValues = z.infer<typeof AddTransactionSchema>;

export const defaultAddTransactionValues: AddTransactionValues = {
  txType: TransactionTypes.Expense,
  payee: '',
  amount: '',
  date: new Date().toISOString().slice(0, 10),
  note: '',
  labels: [],
};
