import { isIsoDateStr, omitUndefined } from '@my-hub/shared/utils';
import type { ReceiptInput } from '@my-hub/shared/services';
import { mergeSameItems } from './receipt-scan.utils';
import type { FinishedReceiptScan } from './receipt-scan.schema';

const cents = (value: number) => Math.round(value * 100) / 100;
/** Items take positive numbers only; zero and missing are left out. */
const positive = (value: number | null) => (value !== null && value > 0 ? value : undefined);
const sum = (values: (number | null)[]) =>
  positive(cents(values.reduce<number>((all, value) => all + (value ?? 0), 0)));

/** A scan as Finances stores it. The date, time and currency were read from a photo, so nonsense becomes null. */
export function toReceiptInput({ id, receipt, needsReview }: FinishedReceiptScan): ReceiptInput {
  const items = mergeSameItems(receipt.items).map(item => ({
    name: item.name?.trim() || 'Unnamed item',
    ...omitUndefined({
      quantity: positive(item.qty),
      unit: item.unit ?? undefined,
      unitPrice: positive(item.unit_price),
      // What was paid for the item, after its own discount.
      totalPrice: item.total === null ? undefined : positive(cents(item.total - (item.discount ?? 0))),
    }),
  }));
  return {
    id,
    date: receipt.date && isIsoDateStr(receipt.date) ? receipt.date : null,
    time: receipt.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(receipt.time) ? receipt.time : null,
    total: receipt.total === null ? null : cents(receipt.total),
    currency: receipt.currency && /^[A-Z]{3}$/.test(receipt.currency) ? receipt.currency : null,
    shop: receipt.shop,
    company: receipt.company,
    paidInCash: receipt.payment_method === 'cash',
    needsReview,
    details: {
      items,
      ...omitUndefined({
        payeeAddress: receipt.address ?? undefined,
        receiptNumber: receipt.receipt_no ?? undefined,
        taxAmount: sum((receipt.vat ?? []).map(vat => vat.amount)),
        discountAmount: sum([receipt.discount, ...receipt.items.map(item => item.discount)]),
      }),
    },
  };
}
