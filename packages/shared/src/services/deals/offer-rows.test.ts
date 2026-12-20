import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { comparablePrice, getCurrentOffers, parseOfferTables } from './offer-rows';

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
      heading: 'Catalog METRO (Nr. 24) · 26.11–09.12',
      type: 'Brânză',
      url: 'https://example.test/p?page=3',
      price: 39.9,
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

  it('keeps the heading of each row, upcoming sections included', () => {
    expect(rows[3]!.heading).toBe('Catalog nou · 11.12–24.12 (starts later)');
  });
});

describe('comparablePrice', () => {
  it('prefers the price per kg / l, then the pack price, else null', () => {
    expect(comparablePrice({ price: 39.9, unitPrice: { value: 133, unit: 'kg' } })).toEqual({ value: 133, unit: 'kg' });
    expect(comparablePrice({ price: 39.9, unitPrice: null })).toEqual({ value: 39.9, unit: 'pack' });
    expect(comparablePrice({ price: null, unitPrice: null })).toBeNull();
  });
});

describe('getCurrentOffers', () => {
  it('keys sections by catalogue and dates from the index, skips ended ones and keeps upcoming ones', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'offers-'));
    const table = (name: string) => [
      '| Type | Product | Price | Was | −% | Per kg/L | Card |',
      '|---|---|---|---|---|---|---|',
      `| x | ${name} | 10 |  |  |  |  |`,
    ];
    writeFileSync(
      join(dir, 'm.md'),
      [
        '# Metro',
        '## Old · 01.11–14.11',
        ...table('old'),
        '## Now · 26.11–09.12',
        ...table('now'),
        '## Next · 10.12–16.12 (starts later)',
        ...table('next'),
      ].join('\n'),
    );
    const section = (heading: string, catalogue: string, validFrom: string, validTo: string) => ({
      heading,
      catalogue,
      validFrom,
      validTo,
      items: 1,
    });
    writeFileSync(
      join(dir, 'index.json'),
      JSON.stringify({
        version: 1,
        generatedOn: '2026-12-04',
        generatedAt: '2026-12-04T06:00:00Z',
        groups: [{ id: 'dairy', label: 'Dairy' }],
        shops: [
          {
            id: 'metro',
            name: 'Metro',
            groups: [
              {
                group: 'dairy',
                items: 3,
                file: 'm.md',
                sections: [
                  section('Old · 01.11–14.11', 'Old', '2026-11-01', '2026-11-14'),
                  section('Now · 26.11–09.12', 'Now', '2026-11-26', '2026-12-09'),
                  section('Next · 10.12–16.12 (starts later)', 'Next', '2026-12-10', '2026-12-16'),
                ],
              },
            ],
          },
        ],
        catalogues: [],
      }),
    );
    try {
      const offers = await getCurrentOffers(dir, '2026-12-04');
      expect(offers.map(o => [o.product, o.catalogue, o.shopName, o.group])).toEqual([
        ['now', 'Now|2026-11-26|2026-12-09', 'Metro', 'dairy'],
        ['next', 'Next|2026-12-10|2026-12-16', 'Metro', 'dairy'],
      ]);
      expect(await getCurrentOffers(dir, '2026-12-04', new Set(['alcohol']))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
