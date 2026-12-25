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
  receipt_no: text.optional(),
  vat: z.array(z.object({ amount: number })).optional(),
});

/** The payment in Finances this receipt belongs to. */
const receiptPaymentSchema = z.object({
  id: z.number().int(),
  date: z.string(),
  amount: z.number(),
  currency: z.string(),
  name: text,
});

/** `photos`: more than one for a long receipt taken in parts. */
const scanBase = {
  id: z.uuid(),
  photos: z.number().int().positive(),
  /** Changes when the photo is retaken. */
  photo: z.string().optional(),
};

export const receiptScanSchema = z.discriminatedUnion('status', [
  z.object({ ...scanBase, status: z.literal(ReceiptScanStatuses.Reading) }),
  z.object({ ...scanBase, status: z.literal(ReceiptScanStatuses.Failed) }),
  z.object({
    ...scanBase,
    status: z.literal(ReceiptScanStatuses.Done),
    /** `qr`: the numbers come from the official tax service page. */
    source: z.enum(['qr', 'claude', 'manual']),
    needsReview: z.boolean(),
    reasons: z.array(z.string()),
    receipt: scannedReceiptSchema,
    /** Added by the Hub, not by the reader. */
    payment: receiptPaymentSchema.nullable().optional(),
    /** The payment was made from this receipt. */
    paymentAdded: z.boolean().optional(),
    /** No payment yet; one is added by itself if the bank doesn't report it. */
    waiting: z.boolean().optional(),
  }),
]);

export const recentReceiptScansSchema = z.object({
  /** Whether there are older ones. */
  more: z.boolean(),
  /** Only with a filter: where the next page starts. */
  next: z.number().int().optional(),
  scans: z.array(receiptScanSchema.and(z.object({ scannedAt: z.iso.datetime() }))),
});

export type ScannedReceipt = z.infer<typeof scannedReceiptSchema>;
export type ReceiptItem = z.infer<typeof receiptItemSchema>;
export type ReceiptScan = z.infer<typeof receiptScanSchema>;
export type RecentReceiptScans = z.infer<typeof recentReceiptScansSchema>;
export type RecentReceiptScan = RecentReceiptScans['scans'][number];
export type FinishedReceiptScan = Extract<ReceiptScan, { status: 'done' }>;
export type LinkedPayment = z.infer<typeof receiptPaymentSchema>;
