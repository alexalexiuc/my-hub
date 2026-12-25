import { RECEIPT_MATCH_MAX_MINUTES } from '../constants/finances';
import type { ReceiptFields, ReceiptTransactionDetails, TransactionDetails } from '../types/transaction-details';

/** What identifies a purchase, on a receipt or on a payment. */
export interface Purchase {
  date: string | null;
  /** HH:MM */
  time: string | null;
  /** The amount in every currency it is known in: a payment abroad has the paid and the account currency. */
  amounts: { value: number; currency: string }[];
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * Whether a receipt and a payment can be the same purchase: same day and amount, and close in time when both have one.
 * Shop names are not compared: a receipt often has the company's name and the bank the shop's.
 */
export function isSamePurchase(a: Purchase, b: Purchase, maxMinutes = RECEIPT_MATCH_MAX_MINUTES): boolean {
  if (!a.date || a.date !== b.date) return false;
  if (a.time && b.time && Math.abs(minutes(a.time) - minutes(b.time)) > maxMinutes) return false;
  return a.amounts.some(x => b.amounts.some(y => x.currency === y.currency && Math.abs(x.value - y.value) < 0.005));
}

/** Pairs that fit each other and nothing else; anything with two possible partners is left out. */
export function onlyMatches<A, B>(as: A[], bs: B[], fits: (a: A, b: B) => boolean): [A, B][] {
  return as.flatMap((a): [A, B][] => {
    const [b, another] = bs.filter(candidate => fits(a, candidate));
    return b !== undefined && another === undefined && as.filter(other => fits(other, b)).length === 1 ? [[a, b]] : [];
  });
}

/** Whether a payment already has receipt items. */
export function hasReceiptItems(extras: TransactionDetails | null): boolean {
  return ((extras as Partial<ReceiptTransactionDetails> | null)?.items?.length ?? 0) > 0;
}

/** A payment's extras with a receipt added; what the payment already had wins, except for its (empty) items. */
export function addReceiptFields(extras: TransactionDetails | null, fields: ReceiptFields): ReceiptTransactionDetails {
  return { source: 'hub', ...fields, ...extras, kind: 'receipt', items: fields.items };
}

/** Undoes `addReceiptFields`. */
export function removeReceiptFields(extras: TransactionDetails | null, fields: ReceiptFields): TransactionDetails {
  const kept = Object.entries(extras ?? {}).filter(
    ([key, value]) => key !== 'items' && !(key in fields && fields[key as keyof ReceiptFields] === value),
  );
  return { ...Object.fromEntries(kept), kind: 'manual' };
}
