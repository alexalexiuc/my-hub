/**
 * Deal watching: open shopping items that carry catalogue words are matched against the deals export, and the worker
 * emails the list's members about new offers. Matching is by words, not embeddings: with Romanian words and the
 * item's product group, words found every right offer, while a local embedding model also ranked kefir next to
 * cheddar and olives next to olive oil.
 *
 * Repetition rule: an item is alerted at most once per catalogue section (shop + catalogue), and a later section only
 * when its offer is cheaper than the best one already sent for that item (per kg / l when known, else per pack).
 * The history goes with the item, so an item that is bought and added again starts afresh.
 *
 * Exports:
 *   isDealWatched        — whether an item is watched: open, on a shopping list, with words, switched on (pure)
 *   dealWords            — text as lower-case words without diacritics, the form matching works on (pure)
 *   dealTermsMatcher     — an item's words prepared once, as a test on an offer's name and type words (pure)
 *   pickDealAlerts       — the offers to alert for one item, given its history (pure)
 *   findDealAlerts       — every watched item's new offers, with the members of its list
 *   recordDealAlerts     — remember what was sent, so it is not sent again
 *   lastDealAlerts       — the newest alerted offer of each item: where it was found last
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { shopDealAlerts, shopListItems, shopListMembers, shopLists } from '../../db/schema/shopping-lists';
import { ShopListKinds, type ShopListKind } from '../../constants/shopping-lists';
import { comparablePrice, getCurrentOffers, type DealOffer } from '../deals/offer-rows';

/**
 * Watched = open, on a shopping list, has catalogue words, and switched on. The switch is set when the item is
 * created: on for items added directly, off for items from a source (a weekly menu's onions would alert every week).
 */
export function isDealWatched(
  item: { dealTerms: readonly string[]; dealWatch: boolean; checkedAt: Date | null },
  listKind: ShopListKind,
): boolean {
  return listKind === ShopListKinds.Shopping && !item.checkedAt && item.dealTerms.length > 0 && item.dealWatch;
}

/** Lower case, no diacritics (ș/ş, ț/ţ, ă, â, î all fold), split into words. */
export const dealWords = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** A word's stem: long words lose their last two letters, so "cârnați" also finds "cârnăciori" and plurals match. */
const stem = (w: string) => (w.length > 5 ? w.slice(0, -2) : w);

/** An offer's name and type column as `dealWords`, split once per offer. */
export type OfferWords = { product: readonly string[]; type: readonly string[] };

/**
 * Prepares an item's words once; the returned test tells whether an offer matches. A word or phrase matches when
 * each of its words (ignoring ones shorter than 3 letters, like "de") starts a word of the product name, after its
 * stem ("cârnați" finds "Carnaciori"). The shop's type column counts only when it is that phrase as a whole: type
 * "Bere" matches "bere" for a name like "Corona Extra 0.33l", while a broad category ("Lactate, ouă") never equals
 * "ouă".
 */
export function dealTermsMatcher(terms: readonly string[]): (offer: OfferWords) => boolean {
  const phrases = terms
    .map(term => {
      const all = dealWords(term);
      const significant = all.filter(w => w.length >= 3 || /\d/.test(w));
      return { all: all.map(stem), need: (significant.length ? significant : all).map(stem) };
    })
    .filter(p => p.need.length > 0);
  return offer =>
    phrases.some(
      ({ all, need }) =>
        need.every(w => offer.product.some(t => t.startsWith(w))) ||
        (all.length === offer.type.length && all.every((w, i) => offer.type[i]!.startsWith(w))),
    );
}

export type DealAlertHistory = {
  shop: string;
  catalogue: string;
  comparePrice: number | null;
  compareUnit: string | null;
};

export type PickedDealAlerts = {
  /** The best offer of each new catalogue section worth alerting, cheapest first. */
  offers: DealOffer[];
  /** All matching offers in those sections (the email lists a few and counts the rest). */
  matchCount: number;
};

/** Cheapest first by comparable price; offers without one last. */
const byComparable = (a: DealOffer, b: DealOffer) =>
  (comparablePrice(a)?.value ?? Number.POSITIVE_INFINITY) - (comparablePrice(b)?.value ?? Number.POSITIVE_INFINITY);

/**
 * Of the offers matching one item, the ones to alert: per catalogue section not alerted before, its best offer, kept
 * when the item has no alert yet or it beats the item's best alerted price in the same unit (an offer in a unit not
 * alerted before counts as new). An offer with no price at all only goes out in an item's first alert.
 */
export function pickDealAlerts(matches: DealOffer[], history: DealAlertHistory[]): PickedDealAlerts {
  const seen = new Set(history.map(h => `${h.shop}\u0000${h.catalogue}`));
  const bestByUnit = new Map<string, number>();
  for (const h of history) {
    if (h.comparePrice === null || !h.compareUnit) continue;
    bestByUnit.set(h.compareUnit, Math.min(bestByUnit.get(h.compareUnit) ?? Number.POSITIVE_INFINITY, h.comparePrice));
  }
  const sections = new Map<string, DealOffer[]>();
  for (const o of matches) {
    const key = `${o.shop}\u0000${o.catalogue}`;
    if (seen.has(key)) continue;
    (sections.get(key) ?? sections.set(key, []).get(key)!).push(o);
  }
  const offers: DealOffer[] = [];
  let matchCount = 0;
  for (const list of sections.values()) {
    const best = list.sort(byComparable)[0]!;
    const cmp = comparablePrice(best);
    const keep =
      history.length === 0 || (cmp !== null && cmp.value < (bestByUnit.get(cmp.unit) ?? Number.POSITIVE_INFINITY));
    if (!keep) continue;
    offers.push(best);
    matchCount += list.length;
  }
  return { offers: offers.sort(byComparable), matchCount };
}

export type DealAlertItem = {
  itemId: number;
  text: string;
  quantity: string | null;
  listName: string;
  /** Members of the list: who may receive this alert. */
  memberIds: string[];
} & PickedDealAlerts;

/**
 * Every watched item with something new to alert. Reads only the product groups of watched items (all groups when
 * an item has none). Returns [] when nothing is watched; a missing export is an error for the caller to log.
 */
export async function findDealAlerts(dealsDir: string, today: string): Promise<DealAlertItem[]> {
  const watched = await db
    .select({ item: shopListItems, list: shopLists })
    .from(shopListItems)
    .innerJoin(shopLists, eq(shopLists.id, shopListItems.listId))
    .where(
      and(
        eq(shopLists.kind, ShopListKinds.Shopping),
        isNull(shopListItems.checkedAt),
        eq(shopListItems.dealWatch, true),
        sql`cardinality(${shopListItems.dealTerms}) > 0`,
      ),
    );
  if (!watched.length) return [];

  const groups = watched.every(r => r.item.productGroup) ? new Set(watched.map(r => r.item.productGroup!)) : undefined;
  // Each offer's name and type are split into words once; items with a group only look at that group's offers.
  const offers = (await getCurrentOffers(dealsDir, today, groups)).map(o => ({
    o,
    words: { product: dealWords(o.product), type: dealWords(o.type) },
  }));
  const offersByGroup = Map.groupBy(offers, x => x.o.group);

  const itemIds = watched.map(r => r.item.id);
  const listIds = [...new Set(watched.map(r => r.list.id))];
  const [history, members] = await Promise.all([
    db
      .select({
        itemId: shopDealAlerts.itemId,
        shop: shopDealAlerts.shop,
        catalogue: shopDealAlerts.catalogue,
        comparePrice: shopDealAlerts.comparePrice,
        compareUnit: shopDealAlerts.compareUnit,
      })
      .from(shopDealAlerts)
      .where(inArray(shopDealAlerts.itemId, itemIds)),
    db
      .select({ listId: shopListMembers.listId, userId: shopListMembers.userId })
      .from(shopListMembers)
      .where(inArray(shopListMembers.listId, listIds)),
  ]);

  const out: DealAlertItem[] = [];
  for (const { item, list } of watched) {
    const matches = dealTermsMatcher(item.dealTerms);
    const pool = item.productGroup ? (offersByGroup.get(item.productGroup) ?? []) : offers;
    const picked = pickDealAlerts(
      pool.filter(x => matches(x.words)).map(x => x.o),
      history.filter(h => h.itemId === item.id),
    );
    if (!picked.offers.length) continue;
    out.push({
      itemId: item.id,
      text: item.text,
      quantity: item.quantity,
      listName: list.name,
      memberIds: members.filter(m => m.listId === list.id).map(m => m.userId),
      ...picked,
    });
  }
  return out;
}

/** Remembers the alerted sections of these items; a section already recorded is left as it is. */
export async function recordDealAlerts(items: DealAlertItem[]): Promise<number> {
  const values = items.flatMap(i =>
    i.offers.map(o => {
      const cmp = comparablePrice(o);
      return {
        itemId: i.itemId,
        shop: o.shop,
        catalogue: o.catalogue,
        product: o.product,
        price: o.price,
        comparePrice: cmp?.value ?? null,
        compareUnit: cmp?.unit ?? null,
        url: o.url,
      };
    }),
  );
  if (!values.length) return 0;
  const rows = await db
    .insert(shopDealAlerts)
    .values(values)
    .onConflictDoNothing()
    .returning({ id: shopDealAlerts.id });
  return rows.length;
}

/** The newest offer alerted for an item: where it was last found on offer. */
export type LastDeal = {
  /** Shop id from the deals export ("kaufland"); the export's shop list has its display name. */
  shop: string;
  product: string;
  price: number | null;
  url: string | null;
  /** When the alert went out (ISO). */
  foundAt: string;
};

/** The newest alerted offer of each of these items, by item id; items never alerted are missing. */
export async function lastDealAlerts(itemIds: number[]): Promise<Map<number, LastDeal>> {
  if (!itemIds.length) return new Map();
  const rows = await db
    .selectDistinctOn([shopDealAlerts.itemId])
    .from(shopDealAlerts)
    .where(inArray(shopDealAlerts.itemId, itemIds))
    .orderBy(shopDealAlerts.itemId, desc(shopDealAlerts.createdAt), desc(shopDealAlerts.id));
  return new Map(
    rows.map(r => [
      r.itemId,
      { shop: r.shop, product: r.product, price: r.price, url: r.url, foundAt: r.createdAt.toISOString() },
    ]),
  );
}
