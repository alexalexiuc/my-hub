import { describe, expect, it } from 'vitest';
import { toReceiptInput } from './receipt-input.utils';
import type { FinishedReceiptScan } from './receipt-scan.schema';

const item = { name: 'Bread', qty: 1, unit: null, unit_price: 5, total: 5, discount: null };
const scan = (receipt: Partial<FinishedReceiptScan['receipt']>): FinishedReceiptScan => ({
  id: 'r1',
  photos: 1,
  status: 'done',
  source: 'qr',
  needsReview: false,
  reasons: [],
  receipt: {
    type: 'receipt',
    shop: 'Shop',
    company: null,
    address: null,
    date: '2026-12-20',
    time: '09:43',
    items: [item],
    discount: null,
    extra_charge: null,
    total: 5,
    currency: 'MDL',
    payment_method: 'card',
    ...receipt,
  },
});

describe('toReceiptInput', () => {
  it('stores what was paid for an item and the discounts apart', () => {
    const { details } = toReceiptInput(
      scan({
        items: [{ ...item, unit_price: 354.95, total: 354.95, discount: 95 }],
        discount: 5,
        vat: [{ amount: 40.1 }, { amount: null }, { amount: 3.23 }],
        receipt_no: '0003',
      }),
    );
    expect(details).toEqual({
      items: [{ name: 'Bread', quantity: 1, unitPrice: 354.95, totalPrice: 259.95 }],
      taxAmount: 43.33,
      discountAmount: 100,
      receiptNumber: '0003',
    });
  });

  it('drops a misread date, time or currency instead of storing it', () => {
    expect(toReceiptInput(scan({ date: '2026-13-45', time: '25:10', currency: 'lei' }))).toMatchObject({
      date: null,
      time: null,
      currency: null,
      total: 5,
    });
  });
});
