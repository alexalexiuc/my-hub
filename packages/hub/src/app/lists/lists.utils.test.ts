import { describe, expect, it } from 'vitest';
import type { ShopListItemView } from '@my-hub/shared/services';
import { fallbackGroupLabel, groupOpenItems, lastDealLabel, membersLine, parseDealTerms } from './lists.utils';

const item = (id: number, productGroup: string | null, checked = false): ShopListItemView => ({
  id,
  text: `item ${id}`,
  quantity: null,
  note: null,
  productGroup,
  source: null,
  dealTerms: [],
  dealWatched: false,
  lastDeal: null,
  metadata: {},
  addedBy: 'you',
  checked,
  checkedAt: checked ? '2026-12-04T10:00:00.000Z' : null,
});

const groups = [
  { id: 'meat-fish', label: 'Meat & fish' },
  { id: 'dairy', label: 'Dairy' },
];

describe('groupOpenItems', () => {
  it('orders sections by the deals group order, unknown groups next, ungrouped last', () => {
    const sections = groupOpenItems(
      [item(1, null), item(2, 'dairy'), item(3, 'zzz-new'), item(4, 'meat-fish'), item(5, 'dairy')],
      groups,
    );
    expect(sections.map(s => [s.label, s.items.map(i => i.id)])).toEqual([
      ['Meat & fish', [4]],
      ['Dairy', [2, 5]],
      ['Zzz new', [3]],
      ['Other', [1]],
    ]);
  });

  it('leaves checked items out', () => {
    expect(groupOpenItems([item(1, 'dairy', true)], groups)).toEqual([]);
  });

  it('works without the deals export', () => {
    expect(groupOpenItems([item(1, 'meat-fish')], []).map(s => s.label)).toEqual(['Meat fish']);
  });
});

describe('fallbackGroupLabel', () => {
  it('turns an id into words', () => {
    expect(fallbackGroupLabel('home-other')).toBe('Home other');
  });
});

describe('membersLine', () => {
  it('describes an own list', () => {
    expect(membersLine('you', true, [])).toBe('Only you');
    expect(membersLine('you', true, ['Ana'])).toBe('Shared with Ana');
  });

  it('names the owner of a shared list', () => {
    expect(membersLine('Ana', false, ['Ana', 'Ion'])).toBe('Owned by Ana, shared with Ion');
  });
});

describe('parseDealTerms', () => {
  it('splits on commas, trims, drops empties and case-insensitive repeats', () => {
    expect(parseDealTerms(' cârnați,  crenvurști ,, Cârnați, salam ')).toEqual(['cârnați', 'crenvurști', 'salam']);
  });

  it('keeps at most six words', () => {
    expect(parseDealTerms('a1,a2,a3,a4,a5,a6,a7')).toHaveLength(6);
  });

  it('is empty for blank input', () => {
    expect(parseDealTerms(' , ')).toEqual([]);
  });
});

describe('lastDealLabel', () => {
  const deal = { shop: 'kaufland', product: 'Gin 0.7l', price: 189.9, url: null, foundAt: '2026-12-03T08:00:00.000Z' };

  it('names the shop from the export, with price and day', () => {
    expect(lastDealLabel(deal, [{ id: 'kaufland', label: 'Kaufland' }])).toMatch(
      /^Kaufland · 189[.,]90\s?MDL · 3\u00a0Dec$/,
    );
  });

  it('falls back to the shop id and leaves out a missing price', () => {
    expect(lastDealLabel({ ...deal, shop: 'nr1', price: null }, [])).toBe('Nr1 · 3\u00a0Dec');
  });
});
