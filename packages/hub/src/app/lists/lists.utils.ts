import { SHOP_LIST_DEAL_TERM_MAX_LENGTH, SHOP_LIST_MAX_DEAL_TERMS } from '@my-hub/shared/constants';
import type { ShopListItemView } from '@my-hub/shared/services';

export type ProductGroup = { id: string; label: string };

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

/** "cârnați, crenvurști,, salam" → ["cârnați", "crenvurști", "salam"]: comma-separated words, trimmed, deduped, capped. */
export function parseDealTerms(input: string): string[] {
  const seen = new Set<string>();
  return input
    .split(',')
    .map(t => t.trim().replace(/\s+/g, ' ').slice(0, SHOP_LIST_DEAL_TERM_MAX_LENGTH))
    .filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, SHOP_LIST_MAX_DEAL_TERMS);
}
