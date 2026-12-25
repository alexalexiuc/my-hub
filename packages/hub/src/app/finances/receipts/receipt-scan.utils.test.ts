import { describe, expect, it } from 'vitest';
import { formatReceiptAmount } from './receipt-scan.utils';

describe('formatReceiptAmount', () => {
  it('formats a known currency', () => {
    expect(formatReceiptAmount(1234.5, 'EUR').replace(/\s/g, ' ')).toBe('1.234,50 €');
  });

  it('does not fail or guess when the currency is missing or misread', () => {
    expect(formatReceiptAmount(12.5, null)).toBe('12,50');
    expect(formatReceiptAmount(12.5, 'lei')).toBe('12,50 lei');
  });
});
