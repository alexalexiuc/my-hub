/**
 * Deal-watch words on shopping list items.
 *
 * Named exports:
 * - `normalizeDealTerms(terms)` — trim, collapse spaces, cap length, drop blanks and case-insensitive repeats, keep a few
 */
import { SHOP_LIST_DEAL_TERM_MAX_LENGTH, SHOP_LIST_MAX_DEAL_TERMS } from '../constants/shopping-lists';
import { dedupeTrimmed } from './arrays';

/**
 * Cleans an item's catalogue words: each trimmed, inner spaces collapsed and cut to the length cap; blanks and
 * case-insensitive repeats dropped; the first few kept. The Hub's input and the server apply the same rule.
 */
export function normalizeDealTerms(terms: readonly string[] | null | undefined): string[] {
  return dedupeTrimmed(
    (terms ?? []).map(t => t.trim().replace(/\s+/g, ' ').slice(0, SHOP_LIST_DEAL_TERM_MAX_LENGTH)),
  ).slice(0, SHOP_LIST_MAX_DEAL_TERMS);
}
