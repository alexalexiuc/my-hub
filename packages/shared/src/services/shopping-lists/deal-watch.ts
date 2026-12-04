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
 *   normalizeDealTerms   — trim, dedupe and cap an item's catalogue words (pure)
 *   isDealWatched        — whether an item is watched: words, open, and on unless it came from a source (pure)
 *   matchesDealTerms     — whether an offer matches an item's words (pure)
 *   pickDealAlerts       — the offers to alert for one item, given its history (pure)
 *   findDealAlerts       — every watched item's new offers, with the members of its list
 *   recordDealAlerts     — remember what was sent, so it is not sent again
 */
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { shopDealAlerts, shopListItems, shopListMembers, shopLists } from '../../db/schema/shopping-lists';
import {
  SHOP_LIST_DEAL_TERM_MAX_LENGTH,
  SHOP_LIST_MAX_DEAL_TERMS,
  ShopListKinds,
  type ShopListKind,
} from '../../constants/shopping-lists';
import { comparablePrice, getCurrentOffers, type DealOffer } from '../deals/offer-rows';

/** Trims, drops empties and case-insensitive repeats, cuts each word to the length cap and keeps the first few. */
export function normalizeDealTerms(terms: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of terms ?? []) {
    const term = raw.trim().replace(/\s+/g, ' ').slice(0, SHOP_LIST_DEAL_TERM_MAX_LENGTH);
    const key = term.toLowerCase();
    if (!term || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length === SHOP_LIST_MAX_DEAL_TERMS) break;
  }
  return out;
}

/**
 * Watched = open, on a shopping list, has catalogue words, and switched on. The switch defaults to on for items added
 * directly and off for items from a source (a weekly menu's groceries would otherwise alert about onions every week).
 */
export function isDealWatched(
  item: { dealTerms: readonly string[]; dealWatch: boolean | null; source: string | null; checkedAt?: Date | null },
  listKind: ShopListKind,
): boolean {
  if (listKind !== ShopListKinds.Shopping || item.checkedAt || !item.dealTerms.length) return false;
  return item.dealWatch ?? item.source === null;
}

/** Lower case, no diacritics (ș/ş, ț/ţ, ă, â, î all fold), split into words. */
const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** A word's stem: long words lose their last two letters, so "cârnați" also finds "cârnăciori" and plurals match. */
const stem = (w: string) => (w.length > 5 ? w.slice(0, -2) : w);

/**
 * An offer matches when one of the words / phrases matches its product name, or its type when the type is a specific
 * product type ("crenvurști") rather than a broad shop category ("Lactate, ouă", "Dulciuri & …"). A phrase matches when
 * each of its words (ignoring ones shorter than 3 letters, like "de") starts a word of the text, after its stem.
 */
export function matchesDealTerms(terms: readonly string[], offer: Pick<DealOffer, 'product' | 'type'>): boolean {
  const broadType = /[,&]/.test(offer.type);
  const text = words(broadType ? offer.product : `${offer.type} ${offer.product}`);
  return terms.some(term => {
    const all = words(term);
    const significant = all.filter(w => w.length >= 3 || /\d/.test(w));
    const need = (significant.length ? significant : all).map(stem);
    return need.length > 0 && need.every(w => text.some(t => t.startsWith(w)));
  });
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
    const best = [...list].sort(byComparable)[0]!;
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
  listId: number;
  listName: string;
  /** Members of the list: who may receive this alert. */
  memberIds: string[];
} & PickedDealAlerts;

/**
 * Every watched item with something new to alert. Reads only the product groups of watched items (all groups when
 * an item has none). Returns [] when nothing is watched; a missing export is an error for the caller to log.
 */
export async function findDealAlerts(dealsDir: string, today: string): Promise<DealAlertItem[]> {
  const rows = await db
    .select({ item: shopListItems, list: shopLists })
    .from(shopListItems)
    .innerJoin(shopLists, eq(shopLists.id, shopListItems.listId))
    .where(
      and(
        eq(shopLists.kind, ShopListKinds.Shopping),
        isNull(shopListItems.checkedAt),
        sql`cardinality(${shopListItems.dealTerms}) > 0`,
        or(eq(shopListItems.dealWatch, true), and(isNull(shopListItems.dealWatch), isNull(shopListItems.source))),
      ),
    );
  const watched = rows.filter(r => isDealWatched(r.item, r.list.kind));
  if (!watched.length) return [];

  const groups = watched.every(r => r.item.productGroup) ? new Set(watched.map(r => r.item.productGroup!)) : undefined;
  const { offers } = await getCurrentOffers(dealsDir, today, groups);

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
    const matches = offers.filter(
      o => (!item.productGroup || o.group === item.productGroup) && matchesDealTerms(item.dealTerms, o),
    );
    if (!matches.length) continue;
    const picked = pickDealAlerts(
      matches,
      history.filter(h => h.itemId === item.id),
    );
    if (!picked.offers.length) continue;
    out.push({
      itemId: item.id,
      text: item.text,
      quantity: item.quantity,
      listId: list.id,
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
