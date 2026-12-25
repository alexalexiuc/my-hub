import { formatMoney, formatNumber } from '@my-hub/shared/utils';
import type { FinishedReceiptScan, ReceiptItem, RecentReceiptScan } from './receipt-scan.schema';

/** Puts a freshly loaded page into the list, newest first; the loaded version of a scan wins. */
export function mergeScans(old: RecentReceiptScan[], loaded: RecentReceiptScan[]): RecentReceiptScan[] {
  const ids = new Set(loaded.map(scan => scan.id));
  return [...loaded, ...old.filter(scan => !ids.has(scan.id))].sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));
}

/** An amount as printed on a receipt. The currency was read from a photo, so it may be missing or not a real code. */
export function formatReceiptAmount(value: number, currency: string | null): string {
  if (currency && /^[A-Z]{3}$/.test(currency)) return formatMoney(value, currency);
  return [formatNumber(value), currency].filter(Boolean).join(' ');
}

/** Makes the browser load a retaken photo instead of the old one it has kept. */
export const photoVersion = ({ photo }: { photo?: string }) => (photo ? `?v=${photo}` : '');

/** One line on what became of a scan. */
export function describeScan({ needsReview, payment, paymentAdded, waiting }: FinishedReceiptScan): string {
  let state = 'No payment found';
  if (payment === undefined) state = 'Approved';
  else if (payment) state = paymentAdded ? 'Added as a new payment' : `Added to ${payment.name ?? 'a payment'}`;
  else if (waiting) state = 'Waiting for the bank';
  return needsReview ? `Worth a look · ${state}` : state;
}

const addCents = (a: number, b: number) => Math.round((a + b) * 100) / 100;

/**
 * Lines of the same item at the same price as one line, in the place of the first. Only for things that are counted:
 * two weighed packs stay two lines.
 */
export function mergeSameItems(items: ReceiptItem[]): ReceiptItem[] {
  const merged = new Map<unknown, ReceiptItem>();
  for (const item of items) {
    const qty = item.qty ?? 1;
    const name = item.name?.trim().toLowerCase();
    const counted = name && item.total !== null && Number.isInteger(qty) && qty > 0;
    if (!counted || item.total === null) {
      merged.set(item, item);
      continue;
    }
    const key = JSON.stringify([name, item.unit, Math.round((item.total / qty) * 100)]);
    const same = merged.get(key);
    merged.set(
      key,
      same
        ? {
            ...same,
            qty: (same.qty ?? 1) + qty,
            total: addCents(same.total ?? 0, item.total),
            discount:
              same.discount === null && item.discount === null
                ? null
                : addCents(same.discount ?? 0, item.discount ?? 0),
          }
        : item,
    );
  }
  return [...merged.values()];
}
