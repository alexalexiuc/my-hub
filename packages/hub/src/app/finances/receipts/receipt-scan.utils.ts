import { formatMoney, formatNumber } from '@my-hub/shared/utils';

/** An amount as printed on a receipt. The currency was read from a photo, so it may be missing or not a real code. */
export function formatReceiptAmount(value: number, currency: string | null): string {
  if (currency && /^[A-Z]{3}$/.test(currency)) return formatMoney(value, currency);
  return [formatNumber(value), currency].filter(Boolean).join(' ');
}
