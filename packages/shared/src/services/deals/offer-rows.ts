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
   * The catalogue section's key: the catalogue title and its dates from index.json ("Kaufland oferte|2026-12-03|
   * 2026-12-09"), so it stays the same however the export words the heading (an upcoming section's heading changes
   * when it starts). The heading itself when the index has no sections.
   */
  catalogue: string;
  validFrom: string | null;
  validTo: string | null;
  /** The shop's type column: a specific type ("Bere", "crenvurști") or, for some shops, a broad category ("Pește"). */
  type: string;
  product: string;
  url: string | null;
  price: number | null;
  discountPct: number | null;
  /** Price per kg or litre, when the export has it. */
  unitPrice: { value: number; unit: 'kg' | 'l' } | null;
  loyaltyCard: boolean;
};

/** An offer row as read from a group file, under the `## ` heading of its section. */
type ParsedRow = Omit<DealOffer, 'shop' | 'shopName' | 'group' | 'catalogue' | 'validFrom' | 'validTo'> & {
  heading: string;
};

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
    const [type, productCell, price, , pct, perUnit, card] = cells as [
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
      type,
      product,
      url: link?.[2]?.trim() || null,
      price: num(price),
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
export async function getCurrentOffers(dir: string, today: string, groups?: Set<string>): Promise<DealOffer[]> {
  const index = await readDealsIndex(dir);
  const entries = index.shops.flatMap(shop =>
    shop.groups.filter(entry => !groups || groups.has(entry.group)).map(entry => ({ shop, entry })),
  );
  const files = await Promise.all(entries.map(({ entry }) => readFile(dealsFilePath(dir, entry.file), 'utf8')));
  return entries.flatMap(({ shop, entry }, i) => {
    const sections = new Map((entry.sections ?? []).map(s => [s.heading, s]));
    return parseOfferTables(files[i]!).flatMap(({ heading, ...offer }) => {
      const sec = sections.get(heading);
      if (sec?.validTo && sec.validTo < today) return [];
      return [
        {
          ...offer,
          shop: shop.id,
          shopName: shop.name,
          group: entry.group,
          catalogue: sec ? `${sec.catalogue}|${sec.validFrom ?? ''}|${sec.validTo ?? ''}` : heading,
          validFrom: sec?.validFrom ?? null,
          validTo: sec?.validTo ?? null,
        },
      ];
    });
  });
}
