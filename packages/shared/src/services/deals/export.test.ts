import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDealsMarket, getDealsOffers, getDealsOverview } from './export';

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'deals-'));
  mkdirSync(join(dir, 'metro'));
  mkdirSync(join(dir, 'local-discounter'));
  writeFileSync(
    join(dir, 'metro', 'alcohol.md'),
    [
      '# Metro — beer',
      '',
      '## Weekly · 26.11–09.12',
      '| Bere | 19.99 |',
      '| Vin | 59.99 |',
      '',
      '## Gifts · 12.11–31.12',
      '| Set | 699 |',
      '',
      '## Next week · 10.12–16.12 (starts later)',
      '| Bere 2L | 39.99 |',
      '',
    ].join('\n'),
  );
  writeFileSync(join(dir, 'metro', 'meat-fish.md'), '# Metro — meat\n');
  writeFileSync(join(dir, 'local-discounter', 'alcohol.md'), '# Local — beer\n');
  writeFileSync(
    join(dir, 'index.json'),
    JSON.stringify({
      version: 1,
      generatedOn: '2026-12-03',
      generatedAt: '2026-12-03T07:20:00Z',
      groups: [
        { id: 'alcohol', label: 'Beer, wine, spirits' },
        { id: 'meat-fish', label: 'Meat' },
      ],
      shops: [
        {
          // an export written before section dates existed: no nextCatalogue, no sections
          id: 'local-discounter',
          name: 'Local',
          groups: [{ group: 'alcohol', items: 3, file: 'local-discounter/alcohol.md' }],
        },
        {
          id: 'metro',
          name: 'Metro',
          nextCatalogue: { expected: '2026-12-10', basis: 'day after the current catalogue ends (2026-12-09)' },
          groups: [
            {
              group: 'alcohol',
              items: 4,
              file: 'metro/alcohol.md',
              sections: [
                {
                  heading: 'Weekly · 26.11–09.12',
                  catalogue: 'Weekly',
                  validFrom: '2026-11-26',
                  validTo: '2026-12-09',
                  items: 2,
                },
                {
                  heading: 'Gifts · 12.11–31.12',
                  catalogue: 'Gifts',
                  validFrom: '2026-11-12',
                  validTo: '2026-12-31',
                  items: 1,
                },
                {
                  heading: 'Next week · 10.12–16.12 (starts later)',
                  catalogue: 'Next week',
                  validFrom: '2026-12-10',
                  validTo: '2026-12-16',
                  items: 1,
                },
              ],
            },
            { group: 'meat-fish', items: 2, file: 'metro/meat-fish.md' },
          ],
        },
      ],
      catalogues: [
        {
          shop: 'metro',
          shopName: 'Metro',
          title: 'Old',
          validFrom: '2026-11-01',
          validTo: '2026-12-01',
          items: 1,
          url: null,
        },
        {
          shop: 'metro',
          shopName: 'Metro',
          title: 'Current',
          validFrom: '2026-12-01',
          validTo: '2026-12-09',
          items: 7,
          url: 'https://x',
        },
      ],
    }),
  );
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('getDealsOverview', () => {
  it('lists shops and only catalogues still valid', async () => {
    const o = await getDealsOverview(dir, '2026-12-05');
    expect(o.shops.map(s => s.name)).toEqual(['Local', 'Metro']);
    expect(o.catalogues.map(c => c.title)).toEqual(['Current']);
    expect(o.warnings).toEqual([]);
  });

  it('gives each shop its expected next catalogue, or null when the export has none', async () => {
    const o = await getDealsOverview(dir, '2026-12-05');
    expect(o.shops.find(s => s.id === 'metro')?.nextCatalogue?.expected).toBe('2026-12-10');
    expect(o.shops.find(s => s.id === 'local-discounter')?.nextCatalogue).toBeNull();
  });

  it('warns when the export is stale', async () => {
    const o = await getDealsOverview(dir, '2026-12-20');
    expect(o.warnings[0]).toMatch(/17 days old/);
  });

  it('fails clearly when there is no export', async () => {
    await expect(getDealsOverview(join(dir, 'missing'), '2026-12-05')).rejects.toThrow(/not available/);
  });
});

describe('getDealsOffers', () => {
  it('returns one file per shop for a group across all shops', async () => {
    const r = await getDealsOffers(dir, { groups: ['alcohol'] }, '2026-12-05');
    expect(r.files.map(f => f.shop)).toEqual(['Local', 'Metro']);
    expect(r.files[1]?.markdown).toContain('Bere');
  });

  it('matches shops by display name and warns about empty groups', async () => {
    const r = await getDealsOffers(dir, { groups: ['alcohol', 'meat-fish'], shops: ['local'] }, '2026-12-05');
    expect(r.files).toHaveLength(1);
    expect(r.warnings).toEqual(['Local has no current offers in meat-fish.']);
  });

  it('takes groups from the export and lists them when one is unknown', async () => {
    await expect(getDealsOffers(dir, { groups: ['Alcohol', 'cars'] }, '2026-12-05')).rejects.toThrow(
      /Unknown product group: cars\. Groups: alcohol \(Beer, wine, spirits\), meat-fish \(Meat\)/,
    );
  });

  it('refuses index entries that point outside the export folder', async () => {
    const evil = mkdtempSync(join(tmpdir(), 'deals-evil-'));
    writeFileSync(
      join(evil, 'index.json'),
      JSON.stringify({
        version: 1,
        generatedOn: '2026-12-03',
        generatedAt: '',
        groups: [{ id: 'alcohol', label: 'Alcohol' }],
        catalogues: [],
        shops: [{ id: 'x', name: 'X', groups: [{ group: 'alcohol', items: 1, file: '../../etc/passwd' }] }],
      }),
    );
    await expect(getDealsOffers(evil, { groups: ['alcohol'] }, '2026-12-03')).rejects.toThrow(/invalid file path/);
    rmSync(evil, { recursive: true, force: true });
  });

  it('without neededBy returns every section, including ones starting later', async () => {
    const r = await getDealsOffers(dir, { groups: ['alcohol'], shops: ['Metro'] }, '2026-12-05');
    expect(r.neededBy).toBeNull();
    expect(r.files[0]?.markdown).toContain('## Next week');
    expect(r.files[0]?.items).toBe(4);
  });

  it('with neededBy drops offers ending before it and names the next catalogue', async () => {
    const r = await getDealsOffers(
      dir,
      { groups: ['alcohol'], shops: ['Metro'], neededBy: '2026-12-12' },
      '2026-12-05',
    );
    const md = r.files[0]?.markdown ?? '';
    expect(md).not.toContain('## Weekly');
    expect(md).toContain('## Gifts');
    expect(md).toContain('## Next week');
    expect(md.startsWith('# Metro — beer')).toBe(true);
    expect(r.files[0]?.items).toBe(2);
    expect(r.warnings).toEqual([
      '2 Metro offers end before 2026-12-12 and were left out; a new Metro catalogue is likely around 2026-12-10 ' +
        '(estimate: day after the current catalogue ends (2026-12-09)).',
    ]);
  });

  it('with neededBy drops offers that only start after it', async () => {
    const r = await getDealsOffers(
      dir,
      { groups: ['alcohol'], shops: ['Metro'], neededBy: '2026-12-06' },
      '2026-12-05',
    );
    expect(r.files[0]?.markdown).not.toContain('## Next week');
    expect(r.warnings).toEqual(['1 Metro offers only start after 2026-12-06 and were left out.']);
  });

  it('says so when an older export has no section dates to filter by', async () => {
    const r = await getDealsOffers(
      dir,
      { groups: ['alcohol'], shops: ['Local'], neededBy: '2026-12-12' },
      '2026-12-05',
    );
    expect(r.files).toHaveLength(1);
    expect(r.warnings).toEqual(['This export has no per-catalogue dates, so offers were not filtered by 2026-12-12.']);
  });

  it('rejects a neededBy in the past', async () => {
    await expect(getDealsOffers(dir, { groups: ['alcohol'], neededBy: '2026-12-01' }, '2026-12-05')).rejects.toThrow(
      /in the past/,
    );
  });

  it('rejects unknown shops with the known list', async () => {
    await expect(getDealsOffers(dir, { groups: ['alcohol'], shops: ['Fourchette'] }, '2026-12-05')).rejects.toThrow(
      /Unknown shop: Fourchette\. Known shops: Local \(local-discounter\), Metro \(metro\)/,
    );
  });
});

describe('getDealsMarket', () => {
  let marketDir: string;
  const write = (market?: unknown) =>
    writeFileSync(
      join(marketDir, 'index.json'),
      JSON.stringify({
        version: 1,
        market,
        shops: [{ name: 'Metro' }],
        catalogues: [{ shopName: 'Metro' }, { shopName: 'Aldi' }],
      }),
    );
  beforeAll(() => {
    marketDir = mkdtempSync(join(tmpdir(), 'deals-market-'));
  });
  afterAll(() => rmSync(marketDir, { recursive: true, force: true }));

  it('gives the region details and every shop once, those with only a catalogue included', async () => {
    const market = { region: 'Austria', currency: 'EUR', language: 'German' };
    write(market);
    await expect(getDealsMarket(marketDir)).resolves.toEqual({ ...market, shops: ['Aldi', 'Metro'] });
  });

  it('leaves unknown or unusable details out instead of failing', async () => {
    const unknown = { region: null, currency: null, language: null, shops: ['Aldi', 'Metro'] };
    write();
    await expect(getDealsMarket(marketDir)).resolves.toEqual(unknown);
    write({ region: 'two\nlines', currency: 5, language: 'x'.repeat(61) });
    await expect(getDealsMarket(marketDir)).resolves.toEqual(unknown);
  });
});
