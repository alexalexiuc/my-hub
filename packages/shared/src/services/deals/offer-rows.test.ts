import { describe, expect, it } from 'vitest';
import { comparablePrice, parseOfferTables } from './offer-rows';

const MD = `# Metro — Dairy, cheese, eggs

Offers valid on or after 2026-12-04. Prices in MDL.

## Catalog METRO (Nr. 24) · 26.11–09.12

| Type | Product | Price | Was | −% | Per kg/L | Card |
|---|---|---|---|---|---|---|
| Brânză | [LATTI Mozzarella 300g](https://example.test/p?page=3) | 39.90 | 49.90 | 20 | 133/kg* |  |
| Lapte | Lactis Lapte 3.5% 920ml | 21,50 |  |  | 23.37/l | card |
| Iaurt | [Iaurt grecesc](https://example.test/x) |  |  | 30 |  |  |

## Catalog nou · 11.12–24.12 (starts later)

| Type | Product | Price | Was | −% | Per kg/L | Card |
|---|---|---|---|---|---|---|
| Ouă | [Ouă de găină 10buc](https://example.test/o) | 0 |  |  |  |  |
`;

describe('parseOfferTables', () => {
  const rows = parseOfferTables(MD);

  it('reads every offer row under its section, skipping headers and separators', () => {
    expect(rows.map(r => r.product)).toEqual([
      'LATTI Mozzarella 300g',
      'Lactis Lapte 3.5% 920ml',
      'Iaurt grecesc',
      'Ouă de găină 10buc',
    ]);
    expect(rows[0]).toMatchObject({
      catalogue: 'Catalog METRO (Nr. 24) · 26.11–09.12',
      type: 'Brânză',
      url: 'https://example.test/p?page=3',
      price: 39.9,
      was: 49.9,
      discountPct: 20,
      unitPrice: { value: 133, unit: 'kg' },
      loyaltyCard: false,
    });
  });

  it('reads plain names, comma decimals, litre prices and the card flag', () => {
    expect(rows[1]).toMatchObject({
      url: null,
      price: 21.5,
      unitPrice: { value: 23.37, unit: 'l' },
      loyaltyCard: true,
    });
  });

  it('leaves missing and zero prices null', () => {
    expect(rows[2]).toMatchObject({ price: null, unitPrice: null, discountPct: 30 });
    expect(rows[3]!.price).toBeNull();
  });

  it('keys an upcoming section without " (starts later)", so it stays the same section once it starts', () => {
    expect(rows[3]!.catalogue).toBe('Catalog nou · 11.12–24.12');
  });
});

describe('comparablePrice', () => {
  it('prefers the price per kg / l, then the pack price, else null', () => {
    expect(comparablePrice({ price: 39.9, unitPrice: { value: 133, unit: 'kg' } })).toEqual({ value: 133, unit: 'kg' });
    expect(comparablePrice({ price: 39.9, unitPrice: null })).toEqual({ value: 39.9, unit: 'pack' });
    expect(comparablePrice({ price: null, unitPrice: null })).toBeNull();
  });
});
