/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getExchangeRateQuote } from './exchangeRates';
import { fetchOfficialRate } from './officialRates';

vi.mock('../../db/client.js', () => ({ db: { select: vi.fn(), insert: vi.fn() } }));
vi.mock('./officialRates', async importOriginal => ({
  ...(await importOriginal<typeof import('./officialRates')>()),
  fetchOfficialRate: vi.fn(),
}));

import { db } from '../../db/client.js';

function selectReturning(rows: unknown[]) {
  const chain: any = Promise.resolve(rows);
  chain.from = () => chain;
  chain.where = () => chain;
  chain.orderBy = () => chain;
  chain.limit = () => Promise.resolve(rows);
  return chain;
}

const onConflictDoUpdate = vi.fn().mockResolvedValue([]);
const onConflictDoNothing = vi.fn().mockResolvedValue([]);
const values = vi.fn(() => ({ onConflictDoUpdate, onConflictDoNothing }));

beforeEach(() => {
  vi.clearAllMocks();
  (db as any).insert.mockReturnValue({ values });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
});

describe('getExchangeRateQuote with an official source', () => {
  it('replaces a cached fallback-API row for an MDL pair with the BNM rate', async () => {
    (db as any).select.mockReturnValue(selectReturning([{ rate: 19.8637, source: 'currency-api' }]));
    vi.mocked(fetchOfficialRate).mockResolvedValue({ rate: 20.104, source: 'bnm' });

    await expect(getExchangeRateQuote('EUR', 'MDL', '2026-12-16')).resolves.toEqual({
      rate: 20.104,
      rateDate: '2026-12-16',
    });
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ rate: 20.104, source: 'bnm' }));
    expect(onConflictDoUpdate).toHaveBeenCalled();
  });

  it('uses a cached BNM row without asking anyone', async () => {
    (db as any).select.mockReturnValue(selectReturning([{ rate: 20.1876, source: 'bnm' }]));

    await expect(getExchangeRateQuote('EUR', 'MDL', '2026-12-13')).resolves.toEqual({
      rate: 20.1876,
      rateDate: '2026-12-13',
    });
    expect(fetchOfficialRate).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the cached fallback row when BNM has no rate', async () => {
    (db as any).select.mockReturnValue(selectReturning([{ rate: 19.9, source: 'currency-api' }]));
    vi.mocked(fetchOfficialRate).mockResolvedValue(null);

    await expect(getExchangeRateQuote('EUR', 'MDL', '2026-12-10')).resolves.toEqual({
      rate: 19.9,
      rateDate: '2026-12-10',
    });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('falls back to the free API, stored as currency-api, when BNM has nothing and nothing is cached', async () => {
    (db as any).select.mockReturnValue(selectReturning([]));
    vi.mocked(fetchOfficialRate).mockResolvedValue(null);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ eur: { mdl: 19.95 } }) }),
    );

    await expect(getExchangeRateQuote('EUR', 'MDL', '2026-12-09')).resolves.toEqual({
      rate: 19.95,
      rateDate: '2026-12-09',
    });
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ rate: 19.95, source: 'currency-api' }));
    expect(onConflictDoNothing).toHaveBeenCalled();
  });
});
