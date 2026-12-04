/**
 * The deals export's offer tables as rows, for code that matches offers itself (deal watching). Claude reads the
 * Markdown directly through getDealsOffers; this is the same data parsed.
 *
 * Exports:
 *   DealOffer          — one offer row with its shop, group and catalogue section
 *   parseOfferTables   — the rows of one group file, per `## ` section (pure)
 *   comparablePrice    — what offers are compared by: price per kg / l, else the pack price (pure)
 *   getCurrentOffers   — every offer not ended by a day (current and upcoming), optionally only in some groups
 */
import { readFile } from 'node:fs/promises';
import { dealsFilePath, readDealsIndex } from './export';

export type DealOffer = {
  shop: string;
  shopName: string;
  group: string;
  /**
   * The `## ` heading of the catalogue section, e.g. "Kaufland oferte 2026-12-03 · 03.12–09.12", without the
   * " (starts later)" the export adds to upcoming sections, so a section keeps one key before and after it starts.
   */
  catalogue: string;
  validFrom: string | null;
  validTo: string | null;
  /** The shop's own product type ("Brânză", "crenvurști") or, for some shops, a broad category ("Lactate, ouă"). */
  type: string;
  product: string;
  url: string | null;
  price: number | null;
  was: number | null;
  discountPct: number | null;
  /** Price per kg or litre, when the export has it. */
  unitPrice: { value: number; unit: 'kg' | 'l' } | null;
  loyaltyCard: boolean;
};

type ParsedRow = Omit<DealOffer, 'shop' | 'shopName' | 'group' | 'validFrom' | 'validTo'> & { heading: string };

const UPCOMING_SUFFIX = ' (starts later)';
const sectionKey = (heading: string) =>
  heading.endsWith(UPCOMING_SUFFIX) ? heading.slice(0, -UPCOMING_SUFFIX.length) : heading;

const num = (s: string | undefined): number | null => {
  const n = Number.parseFloat((s ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

function parseUnitPrice(cell: string): DealOffer['unitPrice'] {
  const m = cell.match(/([\d.,]+)\s*\/\s*(kg|l)\b/i);
  const value = num(m?.[1]);
  return m && value ? { value, unit: m[2]!.toLowerCase() as 'kg' | 'l' } : null;
}

/**
 * Rows of a group file: `| Type | Product | Price | Was | −% | Per kg/L | Card |` tables under `## <catalogue>`
 * headings. The product cell is `[name](url)` or a plain name. Lines that are not offer rows are skipped.
 */
export function parseOfferTables(markdown: string): ParsedRow[] {
  const rows: ParsedRow[] = [];
  let heading: string | null = null;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('## ')) {
      heading = line.slice(3).trim();
      continue;
    }
    if (!heading || !line.startsWith('|') || line.startsWith('|---')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map(c => c.trim());
    if (cells.length < 7 || cells[0] === 'Type') continue;
    const [type, productCell, price, was, pct, perUnit, card] = cells as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const link = productCell.match(/^\[(.*)\]\((.*)\)$/);
    const product = (link ? link[1]! : productCell).trim();
    if (!product) continue;
    rows.push({
      heading,
      catalogue: sectionKey(heading),
      type,
      product,
      url: link?.[2]?.trim() || null,
      price: num(price),
      was: num(was),
      discountPct: num(pct.replace(/[−-]|%/g, '')),
      unitPrice: parseUnitPrice(perUnit),
      loyaltyCard: card.toLowerCase() === 'card',
    });
  }
  return rows;
}

/** Price per kg / l when known, else the pack price; null when the offer has neither (a bare "−30%"). */
export function comparablePrice(
  offer: Pick<DealOffer, 'price' | 'unitPrice'>,
): { value: number; unit: 'kg' | 'l' | 'pack' } | null {
  if (offer.unitPrice) return offer.unitPrice;
  return offer.price ? { value: offer.price, unit: 'pack' } : null;
}

/**
 * Every offer in the export not ended by `today` (YYYY-MM-DD): current ones and those of catalogues that start later.
 * Sections the index has no dates for are kept. `groups` limits which group files are read.
 */
export async function getCurrentOffers(
  dir: string,
  today: string,
  groups?: Set<string>,
): Promise<{ generatedAt: string; offers: DealOffer[] }> {
  const index = await readDealsIndex(dir);
  const offers: DealOffer[] = [];
  for (const shop of index.shops) {
    for (const entry of shop.groups) {
      if (groups && !groups.has(entry.group)) continue;
      const sections = new Map((entry.sections ?? []).map(s => [s.heading, s]));
      const markdown = await readFile(dealsFilePath(dir, entry.file), 'utf8');
      for (const row of parseOfferTables(markdown)) {
        const { heading, ...offer } = row;
        const sec = sections.get(heading);
        if (sec?.validTo && sec.validTo < today) continue;
        offers.push({
          ...offer,
          shop: shop.id,
          shopName: shop.name,
          group: entry.group,
          validFrom: sec?.validFrom ?? null,
          validTo: sec?.validTo ?? null,
        });
      }
    }
  }
  return { generatedAt: index.generatedAt, offers };
}
