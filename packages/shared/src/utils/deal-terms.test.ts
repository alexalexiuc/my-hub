import { describe, expect, it } from 'vitest';
import { normalizeDealTerms } from './deal-terms';

describe('normalizeDealTerms', () => {
  it('trims, collapses spaces, drops empties and case-insensitive repeats', () => {
    expect(normalizeDealTerms([' cârnați ', 'Cârnați', '', 'piept   de pui'])).toEqual(['cârnați', 'piept de pui']);
  });

  it('keeps at most six words', () => {
    expect(normalizeDealTerms(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toHaveLength(6);
  });

  it('is empty for nothing', () => {
    expect(normalizeDealTerms(undefined)).toEqual([]);
  });
});
