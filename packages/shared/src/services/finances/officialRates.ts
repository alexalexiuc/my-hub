/**
 * Official (central bank) exchange rate sources, one per home currency.
 * - parseBnmXml(xml) — parses the National Bank of Moldova daily XML into { date, ratesToHome } (MDL per 1 unit)
 * - hasOfficialSource(from, to) — whether any official source covers the pair
 * - fetchOfficialRate(from, to, date) — the pair's official rate for the date ({ rate, source }), or null
 * Types: OfficialRateSource, OfficialRate
 */
import { PromiseCacheX } from 'promise-cachex';
import { ExchangeRateProviders, type ExchangeRateProvider, type SupportedCurrency } from '../../constants/finances';

/** A central bank's daily reference rates against its own (home) currency. */
export interface OfficialRateSource {
  provider: ExchangeRateProvider;
  homeCurrency: SupportedCurrency;
  /**
   * Home-currency units per 1 unit of each foreign currency on `date`, or null when not published (yet).
   * Throws when the source can't be reached.
   */
  fetchRatesToHome(date: string): Promise<Map<string, number> | null>;
}

export interface OfficialRate {
  rate: number;
  source: ExchangeRateProvider;
}

const FETCH_TIMEOUT_MS = 10_000;

/**
 * Parses the BNM "official_exchange_rates?get_xml=1" document. Each rate is divided by its Nominal
 * (JPY is quoted per 100), so the result is MDL per 1 unit. Returns null for anything that isn't a
 * well-formed rate sheet.
 */
export function parseBnmXml(xml: string): { date: string; ratesToHome: Map<string, number> } | null {
  const dateMatch = /<ValCurs[^>]*\sDate="(\d{2})\.(\d{2})\.(\d{4})"/.exec(xml);
  if (!dateMatch) return null;
  const date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;

  const ratesToHome = new Map<string, number>();
  for (const [, block] of xml.matchAll(/<Valute\b[^>]*>([\s\S]*?)<\/Valute>/g)) {
    const code = /<CharCode>\s*([A-Z]{3})\s*<\/CharCode>/.exec(block!)?.[1];
    const nominal = Number(/<Nominal>\s*([\d.]+)\s*<\/Nominal>/.exec(block!)?.[1]);
    const value = Number(/<Value>\s*([\d.]+)\s*<\/Value>/.exec(block!)?.[1]);
    if (code && nominal > 0 && value > 0) ratesToHome.set(code, value / nominal);
  }
  return ratesToHome.size > 0 ? { date, ratesToHome } : null;
}

const bnmSource: OfficialRateSource = {
  provider: ExchangeRateProviders.Bnm,
  homeCurrency: 'MDL',
  async fetchRatesToHome(date) {
    const [y, m, d] = date.split('-');
    const url = `https://www.bnm.md/en/official_exchange_rates?get_xml=1&date=${d}.${m}.${y}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    // Dates BNM hasn't published yet answer 404; anything else is the source being down.
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`BNM answered ${response.status}`);
    const parsed = parseBnmXml(await response.text());
    // Never take another day's sheet for this date.
    return parsed && parsed.date === date ? parsed.ratesToHome : null;
  },
};

/**
 * The official source for each currency. A source is only used for pairs that include its home
 * currency: central banks fix their rates at different times, so a cross rate built from one bank's
 * sheet (e.g. EUR→USD from BNM) is not "the" official rate of that pair.
 */
const OFFICIAL_RATE_SOURCES: Partial<Record<SupportedCurrency, OfficialRateSource>> = {
  MDL: bnmSource,
};

/** Official sources that cover the pair: the destination currency's first, then the source currency's. */
function officialSourcesFor(from: SupportedCurrency, to: SupportedCurrency): OfficialRateSource[] {
  if (from === to) return [];
  return [OFFICIAL_RATE_SOURCES[to], OFFICIAL_RATE_SOURCES[from]].filter((s): s is OfficialRateSource => !!s);
}

/** Whether the `from`→`to` pair has an official source (so a rate from any other provider is second best). */
export function hasOfficialSource(from: SupportedCurrency, to: SupportedCurrency): boolean {
  return officialSourcesFor(from, to).length > 0;
}

// One request per source and date serves every pair; failures and unpublished dates are not cached.
const sheetCache = new PromiseCacheX({ ttl: 24 * 60 * 60 * 1000 });

// After a source fails to answer, skip it for a while so an outage doesn't add a timeout to every lookup.
const SOURCE_DOWN_BACKOFF_MS = 5 * 60 * 1000;
const sourceDownUntil = new Map<ExchangeRateProvider, number>();

/**
 * Looks up the official `from`→`to` rate for `date` (YYYY-MM-DD) from the pair's official source.
 * Returns null when the pair has no official source, the date isn't published, the currency isn't
 * on the sheet, or the source can't be reached, so the caller can fall back to another provider.
 */
export async function fetchOfficialRate(
  from: SupportedCurrency,
  to: SupportedCurrency,
  date: string,
): Promise<OfficialRate | null> {
  for (const source of officialSourcesFor(from, to)) {
    if ((sourceDownUntil.get(source.provider) ?? 0) > Date.now()) continue;
    let sheet: Map<string, number>;
    try {
      sheet = await sheetCache.get(`${source.provider}:${date}`, async () => {
        let rates: Map<string, number> | null;
        try {
          rates = await source.fetchRatesToHome(date);
        } catch (err) {
          sourceDownUntil.set(source.provider, Date.now() + SOURCE_DOWN_BACKOFF_MS);
          throw err;
        }
        if (!rates) throw new Error('not published');
        return rates;
      });
    } catch {
      continue;
    }
    const home = source.homeCurrency;
    const foreignToHome = sheet.get(to === home ? from : to);
    if (foreignToHome != null)
      return { rate: to === home ? foreignToHome : 1 / foreignToHome, source: source.provider };
  }
  return null;
}
