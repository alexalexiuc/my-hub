import { formatMoney, formatNumber } from '@my-hub/shared/utils';
import type { FinishedReceiptScan, RecentReceiptScan } from './receipt-scan.schema';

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

/** One line on what became of a scan. */
export function describeScan({ needsReview, payment }: FinishedReceiptScan): string {
  const state =
    payment === undefined ? 'Approved' : payment ? `Added to ${payment.name ?? 'a payment'}` : 'No payment found';
  return needsReview ? `Worth a look · ${state}` : state;
}
