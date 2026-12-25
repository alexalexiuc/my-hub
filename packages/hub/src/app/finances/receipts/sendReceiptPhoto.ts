import { apiFetch } from '@/lib/utils';
import { RECEIPT_PHOTO_MAX_BYTES } from '@my-hub/shared/constants';
import { RECEIPT_SCANNED_EVENT } from './receiptScanEvents';

export const photoErrorMessage = (err: unknown) =>
  err instanceof Error ? err.message : 'The photo could not be sent.';

/** Sends a photo of a receipt and tells the lists on the page. Returns the scan's id. */
export async function sendReceiptPhoto(url: string, file: File): Promise<string> {
  if (file.size > RECEIPT_PHOTO_MAX_BYTES) throw new Error('The photo is too large.');
  const body = new FormData();
  body.append('photo', file);
  const { id } = await apiFetch<{ id: string }>(url, { method: 'POST', body, silentToast: true });
  window.dispatchEvent(new Event(RECEIPT_SCANNED_EVENT));
  return id;
}
