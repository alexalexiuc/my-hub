import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchPerkOffers, readPerksFile, type PerkOffer, type PerkProgram } from './perks';

const program = (id: string, name: string): PerkProgram => ({
  id,
  name,
  provider: 'Bank',
  kind: 'bank-card',
  description: null,
  offers: 0,
});

const offer = (o: Partial<PerkOffer> & Pick<PerkOffer, 'id' | 'title' | 'programs'>): PerkOffer => ({
  kind: 'partner',
  category: null,
  discount: null,
  conditions: null,
  description: null,
  addresses: [],
  website: null,
  url: `https://example.test/${o.id}`,
  validTo: null,
  ...o,
});

const file = {
  programs: [program('elite', 'Elite card'), program('social', 'Social card'), program('club', 'Book club')],
  offers: [
    offer({
      id: 'sushi',
      title: 'Sushi Master',
      category: 'Restaurants',
      addresses: ['Ialoveni, Alexandru cel Bun 5A'],
      programs: [
        { program: 'elite', pct: 10 },
        { program: 'social', pct: 5 },
      ],
    }),
    offer({ id: 'dent', title: 'ClasicDent', category: 'Health', programs: [{ program: 'elite', pct: 7 }] }),
    offer({ id: 'books', title: 'Bookshop', programs: [{ program: 'club', pct: 15 }] }),
    offer({
      id: 'days',
      kind: 'campaign',
      title: 'Cashback days',
      validTo: '2026-12-31',
      programs: [
        { program: 'elite', pct: null },
        { program: 'social', pct: null },
      ],
    }),
    offer({
      id: 'ended',
      kind: 'campaign',
      title: 'Old party',
      validTo: '2026-12-01',
      programs: [{ program: 'elite', pct: 10 }],
    }),
  ],
};

describe('matchPerkOffers', () => {
  it('shows only offers of followed programs, campaigns first, then by best %', () => {
    const rows = matchPerkOffers(file, ['elite'], '2026-12-09');
    expect(rows.map(r => r.id)).toEqual(['days', 'sushi', 'dent']);
  });

  it('takes the best % among the followed programs and names the program giving it', () => {
    const [sushi] = matchPerkOffers(file, ['social', 'elite'], '2026-12-09', 'sushi');
    expect(sushi?.pct).toBe(10);
    expect(sushi?.via).toEqual(['Elite card']);
    expect(matchPerkOffers(file, ['social'], '2026-12-09', 'sushi')[0]?.pct).toBe(5);
  });

  it('returns nothing for a user who follows no program', () => {
    expect(matchPerkOffers(file, [], '2026-12-09')).toEqual([]);
  });

  it('drops ended campaigns', () => {
    expect(matchPerkOffers(file, ['elite'], '2026-12-09').some(r => r.id === 'ended')).toBe(false);
  });

  it('matches every query word as a word prefix, ignoring case and diacritics, across address and category', () => {
    expect(matchPerkOffers(file, ['elite'], '2026-12-09', 'ialoveni').map(r => r.id)).toEqual(['sushi']);
    expect(matchPerkOffers(file, ['elite'], '2026-12-09', 'HEALTH clasic').map(r => r.id)).toEqual(['dent']);
    expect(matchPerkOffers(file, ['elite'], '2026-12-09', 'dent sushi')).toEqual([]);
    expect(matchPerkOffers(file, ['club'], '2026-12-09', 'bóok').map(r => r.id)).toEqual(['books']);
  });
});

describe('readPerksFile', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'perks-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (body: string) => writeFileSync(join(dir, 'perks.json'), body);

  it('reads a well-formed export', async () => {
    write(JSON.stringify({ version: 1, generatedOn: '2026-12-08', ...file }));
    expect((await readPerksFile(dir)).offers).toHaveLength(file.offers.length);
  });

  it('turns a missing, truncated or malformed export into a user error', async () => {
    await expect(readPerksFile(dir)).rejects.toThrow(/not available/);
    write('{"version": 1, "progr');
    await expect(readPerksFile(dir)).rejects.toThrow(/not valid JSON/);
    const [first, ...rest] = file.offers;
    const { addresses: _, ...noAddresses } = first!;
    write(
      JSON.stringify({
        version: 1,
        generatedOn: '2026-12-08',
        programs: file.programs,
        offers: [noAddresses, ...rest],
      }),
    );
    await expect(readPerksFile(dir)).rejects.toThrow(/malformed at offers\.0\.addresses/);
  });
});
