import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDealsOffers, getDealsOverview } from './export';

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'deals-'));
  mkdirSync(join(dir, 'metro'));
  mkdirSync(join(dir, 'local-discounter'));
  writeFileSync(join(dir, 'metro', 'alcohol.md'), '# Metro — beer\n| Bere | 19.99 |\n');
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
          id: 'local-discounter',
          name: 'Local',
          groups: [{ group: 'alcohol', items: 3, file: 'local-discounter/alcohol.md' }],
        },
        {
          id: 'metro',
          name: 'Metro',
          groups: [
            { group: 'alcohol', items: 5, file: 'metro/alcohol.md' },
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

  it('rejects unknown shops with the known list', async () => {
    await expect(getDealsOffers(dir, { groups: ['alcohol'], shops: ['Fourchette'] }, '2026-12-05')).rejects.toThrow(
      /Unknown shop: Fourchette\. Known shops: Local \(local-discounter\), Metro \(metro\)/,
    );
  });
});
