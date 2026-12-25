import { describe, expect, it } from 'vitest';
import { addReceiptFields, isSamePurchase, onlyMatches, removeReceiptFields, type Purchase } from './receipt-match';

const purchase = (over: Partial<Purchase> = {}): Purchase => ({
  date: '2026-12-20',
  time: '10:24',
  amounts: [{ value: 414.64, currency: 'MDL' }],
  ...over,
});

describe('isSamePurchase', () => {
  it('needs the same day and amount, and a close time when both have one', () => {
    expect(isSamePurchase(purchase(), purchase({ time: '10:23' }))).toBe(true);
    expect(isSamePurchase(purchase(), purchase({ time: null }))).toBe(true);
    expect(isSamePurchase(purchase(), purchase({ time: '10:39' }))).toBe(true);
    // An order bill printed long before paying.
    expect(isSamePurchase(purchase(), purchase({ time: '10:49' }))).toBe(false);
    expect(isSamePurchase(purchase(), purchase({ time: '10:49' }), 30)).toBe(true);
    expect(isSamePurchase(purchase(), purchase({ date: '2026-12-21' }))).toBe(false);
    expect(isSamePurchase(purchase({ date: null }), purchase({ date: null }))).toBe(false);
    expect(isSamePurchase(purchase(), purchase({ amounts: [{ value: 414.65, currency: 'MDL' }] }))).toBe(false);
    expect(isSamePurchase(purchase({ amounts: [] }), purchase())).toBe(false);
  });

  it('compares a payment abroad in the currency that was paid', () => {
    const abroad = [
      { value: 2010, currency: 'MDL' },
      { value: 100, currency: 'EUR' },
    ];
    expect(
      isSamePurchase(purchase({ amounts: [{ value: 100, currency: 'EUR' }] }), purchase({ amounts: abroad })),
    ).toBe(true);
    expect(
      isSamePurchase(purchase({ amounts: [{ value: 100, currency: 'USD' }] }), purchase({ amounts: abroad })),
    ).toBe(false);
  });
});

describe('onlyMatches', () => {
  const same = (a: number, b: number) => Math.floor(a) === Math.floor(b);
  it('pairs only what fits exactly one other', () => {
    expect(onlyMatches([1, 2, 3], [1.5, 2.1, 2.2], same)).toEqual([[1, 1.5]]);
    expect(onlyMatches([1.1, 1.2], [1.5], same)).toEqual([]);
  });
});

describe('receipt fields on a payment', () => {
  const fields = { items: [{ name: 'Bread', totalPrice: 5 }], receiptNumber: '12', taxAmount: 1 };
  it('keeps what the payment had, and can be undone', () => {
    const before = { kind: 'manual', source: 'mcp', time: '10:23', items: [] };
    const after = addReceiptFields(before, fields);
    expect(after).toEqual({ ...fields, kind: 'receipt', source: 'mcp', time: '10:23' });
    expect(removeReceiptFields(after, fields)).toEqual({ kind: 'manual', source: 'mcp', time: '10:23' });
  });
  it('works on a payment without details', () => {
    expect(addReceiptFields(null, fields)).toEqual({ ...fields, kind: 'receipt', source: 'hub' });
  });
});
