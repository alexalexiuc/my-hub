import { describe, expect, it } from 'vitest';
import { formatReceiptAmount, mergeSameItems } from './receipt-scan.utils';

describe('formatReceiptAmount', () => {
  it('formats a known currency', () => {
    expect(formatReceiptAmount(1234.5, 'EUR').replace(/\s/g, ' ')).toBe('1.234,50 €');
  });

  it('does not fail or guess when the currency is missing or misread', () => {
    expect(formatReceiptAmount(12.5, null)).toBe('12,50');
    expect(formatReceiptAmount(12.5, 'lei')).toBe('12,50 lei');
  });
});

describe('mergeSameItems', () => {
  const item = (name: string, total: number | null, over = {}) => ({
    name,
    qty: 1 as number | null,
    unit: null,
    unit_price: total,
    total,
    discount: null as number | null,
    ...over,
  });

  it('adds up the same item at the same price', () => {
    const tonic = item('Tonic', 59.9);
    expect(mergeSameItems([tonic, item('Bag', 2), tonic, item('TONIC', 119.8, { qty: 2, unit_price: 59.9 })])).toEqual([
      { ...tonic, qty: 4, total: 239.6 },
      item('Bag', 2),
    ]);
    expect(mergeSameItems([item('Milk', 20, { discount: 3 }), item('Milk', 20)])).toEqual([
      { ...item('Milk', 20), qty: 2, total: 40, discount: 3 },
    ]);
  });

  it('keeps other prices, weighed items and unreadable lines apart', () => {
    const lines = [
      item('Tonic', 59.9),
      item('Tonic', 49.9),
      item('Wings', 98.3, { qty: 0.997, unit_price: 98.6 }),
      item('Wings', 98.3, { qty: 0.997, unit_price: 98.6 }),
      item('Bread', null),
      item('Bread', null),
    ];
    expect(mergeSameItems(lines)).toEqual(lines);
  });
});
