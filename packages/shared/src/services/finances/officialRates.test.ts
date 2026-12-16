import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchOfficialRate, hasOfficialSource, parseBnmXml } from './officialRates';

function bnmXml(date: string, valutes: [code: string, nominal: number, value: string][]): string {
  const [y, m, d] = date.split('-');
  const body = valutes
    .map(
      ([code, nominal, value]) =>
        `<Valute ID="1"><NumCode>0</NumCode><CharCode>${code}</CharCode><Nominal>${nominal}</Nominal><Name>x</Name><Value>${value}</Value></Valute>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ValCurs Date="${d}.${m}.${y}" name="Official exchange rate">\n${body}\n</ValCurs>`;
}

function stubBnm(responses: Record<string, { status: number; body?: string } | 'throw'>) {
  const fetchMock = vi.fn(async (url: string) => {
    const date = /date=(\d{2})\.(\d{2})\.(\d{4})/.exec(url)!;
    const r = responses[`${date[3]}-${date[2]}-${date[1]}`] ?? { status: 404 };
    if (r === 'throw') throw new Error('network down');
    return { ok: r.status === 200, status: r.status, text: async () => r.body ?? '' };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseBnmXml', () => {
  it('reads the sheet date and divides each value by its nominal', () => {
    const parsed = parseBnmXml(
      bnmXml('2026-12-16', [
        ['EUR', 1, '20.1040'],
        ['JPY', 100, '11.5683'],
      ]),
    );
    expect(parsed?.date).toBe('2026-12-16');
    expect(parsed?.ratesToHome.get('EUR')).toBe(20.104);
    expect(parsed?.ratesToHome.get('JPY')).toBeCloseTo(0.115683, 8);
  });

  it('returns null for an empty or malformed document', () => {
    expect(parseBnmXml('')).toBeNull();
    expect(parseBnmXml('<ValCurs Date="16.12.2026"></ValCurs>')).toBeNull();
    expect(parseBnmXml('<html>Not found</html>')).toBeNull();
  });
});

describe('hasOfficialSource', () => {
  it('covers pairs with MDL on either side only', () => {
    expect(hasOfficialSource('EUR', 'MDL')).toBe(true);
    expect(hasOfficialSource('MDL', 'USD')).toBe(true);
    expect(hasOfficialSource('EUR', 'USD')).toBe(false);
    expect(hasOfficialSource('MDL', 'MDL')).toBe(false);
  });
});

describe('fetchOfficialRate', () => {
  it('converts both directions from one BNM sheet and fetches it once', async () => {
    const fetchMock = stubBnm({
      '2026-12-16': {
        status: 200,
        body: bnmXml('2026-12-16', [
          ['EUR', 1, '20.1040'],
          ['JPY', 100, '11.5683'],
        ]),
      },
    });
    await expect(fetchOfficialRate('EUR', 'MDL', '2026-12-16')).resolves.toEqual({ rate: 20.104, source: 'bnm' });
    const mdlToJpy = await fetchOfficialRate('MDL', 'JPY', '2026-12-16');
    expect(mdlToJpy?.rate).toBeCloseTo(100 / 11.5683, 8);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never asks BNM about a pair without MDL', async () => {
    const fetchMock = stubBnm({});
    await expect(fetchOfficialRate('EUR', 'USD', '2026-12-16')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null for an unpublished date, another day’s sheet, or a currency not on the sheet', async () => {
    stubBnm({
      '2026-11-02': { status: 200, body: bnmXml('2026-11-01', [['EUR', 1, '19.9']]) },
      '2026-11-03': { status: 200, body: bnmXml('2026-11-03', [['USD', 1, '18.1']]) },
    });
    await expect(fetchOfficialRate('EUR', 'MDL', '2026-11-01')).resolves.toBeNull(); // 404
    await expect(fetchOfficialRate('EUR', 'MDL', '2026-11-02')).resolves.toBeNull();
    await expect(fetchOfficialRate('EUR', 'MDL', '2026-11-03')).resolves.toBeNull();
  });

  it('backs off after BNM fails to answer instead of retrying on every lookup', async () => {
    const fetchMock = stubBnm({ '2026-10-01': 'throw' });
    await expect(fetchOfficialRate('EUR', 'MDL', '2026-10-01')).resolves.toBeNull();
    await expect(fetchOfficialRate('EUR', 'MDL', '2026-10-02')).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
