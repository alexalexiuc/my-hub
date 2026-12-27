import { getDealsMarket, type DealsMarket } from '@my-hub/shared/services';
import { envConfig } from '../config/env';

/** How often the export is re-read; the gatherer runs a few times a week. */
const REFRESH_MS = 10 * 60_000;

const UNKNOWN_MARKET: DealsMarket = { region: null, currency: null, language: null, shops: [] };

let current = UNKNOWN_MARKET;

/** The shops and region the deals export covers, as last read. In memory, because a server is built per request. */
export const currentDealsMarket = (): DealsMarket => current;

/** Re-reads the export. Without a readable one the last answer stays; the deals tools report the problem. */
export async function refreshDealsMarket(): Promise<void> {
  try {
    current = await getDealsMarket(envConfig.DEALS_DIR);
  } catch {
    // Expected wherever no export is mounted: the texts then stay general.
  }
}

/** Reads the export now and then every `REFRESH_MS`. Returns the function that stops it. */
export async function startDealsMarketRefresh(): Promise<() => void> {
  await refreshDealsMarket();
  const timer = setInterval(() => void refreshDealsMarket(), REFRESH_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * What the export covers, as sentences for Claude: "Shops: A, B. Region: X. Prices in Y. Product names in Z."
 * Leaves out whatever is unknown; empty when nothing is known.
 */
export function describeDealsMarket({ region, currency, language, shops }: DealsMarket): string {
  return [
    shops.length ? `Shops: ${shops.join(', ')}.` : '',
    region ? `Region: ${region}.` : '',
    currency ? `Prices in ${currency}.` : '',
    language ? `Product names in ${language}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
