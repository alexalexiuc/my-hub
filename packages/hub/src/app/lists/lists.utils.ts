import type { LastDeal, ShopListItemView } from '@my-hub/shared/services';
import { formatMoney, normalizeDealTerms } from '@my-hub/shared/utils';

export type ProductGroup = { id: string; label: string };

/** A shop from the deals export, by id. */
export type DealShop = { id: string; label: string };

export type ItemSection = { id: string | null; label: string; items: ShopListItemView[] };

/** "meat-fish" → "Meat fish": a readable label for a group the deals export doesn't name. */
export function fallbackGroupLabel(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Open items in sections by product group, in the deals export's group order (the shop-aisle order), unknown groups
 * after the known ones alphabetically, and items without a group last under "Other". Items keep their order within a
 * section.
 */
export function groupOpenItems(items: ShopListItemView[], groups: ProductGroup[]): ItemSection[] {
  const sections = new Map<string | null, ShopListItemView[]>();
  for (const item of items) {
    if (item.checked) continue;
    const key = item.productGroup ?? null;
    sections.set(key, [...(sections.get(key) ?? []), item]);
  }
  const rank = (id: string | null) => {
    if (id === null) return Number.MAX_SAFE_INTEGER;
    const i = groups.findIndex(g => g.id === id);
    return i === -1 ? groups.length : i;
  };
  return [...sections.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a ?? '').localeCompare(b ?? ''))
    .map(([id, sectionItems]) => ({
      id,
      label: id === null ? 'Other' : (groups.find(g => g.id === id)?.label ?? fallbackGroupLabel(id)),
      items: sectionItems,
    }));
}

/** "Groceries · shared with Ana, Ion" style subtitle parts for a list's members. */
export function membersLine(owner: string, isOwner: boolean, sharedWith: string[]): string {
  if (isOwner) return sharedWith.length ? `Shared with ${sharedWith.join(', ')}` : 'Only you';
  const others = sharedWith.filter(p => p !== owner);
  return [`Owned by ${owner}`, ...(others.length ? [`shared with ${others.join(', ')}`] : [])].join(', ');
}

/** "cârnați, crenvurști,, salam" → ["cârnați", "crenvurști", "salam"]: the server's cleaning of comma-separated words. */
export const parseDealTerms = (input: string): string[] => normalizeDealTerms(input.split(','));

/**
 * "Kaufland · 189,90 MDL · 3 Dec": where a watched item was last found on offer. The shop's name comes from the deals
 * export (a shop no longer in it shows its id as a label).
 */
export function lastDealLabel(deal: LastDeal, shops: DealShop[]): string {
  const shop = shops.find(s => s.id === deal.shop)?.label ?? fallbackGroupLabel(deal.shop);
  const day = new Date(deal.foundAt)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    .replace(' ', '\u00a0'); // "3 Dec" never splits over two lines
  return [shop, deal.price === null ? null : formatMoney(deal.price, 'MDL'), day].filter(Boolean).join(' · ');
}
