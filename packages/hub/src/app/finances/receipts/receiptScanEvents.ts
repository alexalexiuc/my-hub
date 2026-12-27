/** Sent when a photo was saved, so lists of receipts on the page pick it up. */
export const RECEIPT_SCANNED_EVENT = 'finances:receipt-scanned';

/** Sent when a scan was deleted; `detail` is its id. */
export const RECEIPT_DISCARDED_EVENT = 'finances:receipt-discarded';
