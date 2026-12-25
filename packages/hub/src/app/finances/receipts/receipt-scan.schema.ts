import { z } from 'zod';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';

const text = z.string().nullable();
const number = z.number().nullable();

const receiptItemSchema = z.object({
  name: text,
  qty: number,
  unit: text,
  unit_price: number,
  /** As printed, before a discount printed on its own line. */
  total: number,
  discount: number,
});

/** What the receipt reader returns; its field names are snake_case. Unreadable or missing fields are null. */
export const scannedReceiptSchema = z.object({
  type: z.enum(['receipt', 'card_slip', 'invoice', 'other']),
  shop: text,
  company: text,
  address: text,
  date: text,
  time: text,
  items: z.array(receiptItemSchema),
  discount: number,
  extra_charge: number,
  total: number,
  currency: text,
  payment_method: text,
});

export const receiptScanSchema = z.discriminatedUnion('status', [
  z.object({ id: z.uuid(), status: z.literal(ReceiptScanStatuses.Reading) }),
  z.object({ id: z.uuid(), status: z.literal(ReceiptScanStatuses.Failed) }),
  z.object({
    id: z.uuid(),
    status: z.literal(ReceiptScanStatuses.Done),
    /** `qr`: the numbers come from the official tax service page. */
    source: z.enum(['qr', 'claude', 'manual']),
    needsReview: z.boolean(),
    reasons: z.array(z.string()),
    receipt: scannedReceiptSchema,
  }),
]);

export const recentReceiptScansSchema = z.object({
  scans: z.array(receiptScanSchema.and(z.object({ scannedAt: z.iso.datetime() }))),
});

export type ScannedReceipt = z.infer<typeof scannedReceiptSchema>;
export type ReceiptScan = z.infer<typeof receiptScanSchema>;
export type RecentReceiptScan = z.infer<typeof recentReceiptScansSchema>['scans'][number];
export type FinishedReceiptScan = Extract<ReceiptScan, { status: 'done' }>;
