/**
 * Shopping list item metadata (extra details: shop, url, location…).
 *
 * Named exports:
 * - `mergeItemMetadata(current, patch)` — apply a patch to an item's metadata; blank or null clears a key
 */
import { ShopListItemMetadataKeys, type ShopListItemMetadata } from '../constants/shopping-lists';
import { deepMergePatch } from './objects';

/** A metadata patch: a key left out stays as it is; `null` or a blank string clears it. */
export type ShopListItemMetadataPatch = { [K in keyof ShopListItemMetadata]?: string | null };

/**
 * Applies `patch` to an item's `current` metadata: values are trimmed, a blank or `null` value removes its key, a key
 * left out (or `undefined`) is kept, and unknown keys are dropped. Returns a new object.
 */
export function mergeItemMetadata(
  current: ShopListItemMetadata | null | undefined,
  patch: ShopListItemMetadataPatch | null | undefined,
): ShopListItemMetadata {
  const clean: Record<string, string | null | undefined> = {};
  for (const key of ShopListItemMetadataKeys) {
    const value = patch?.[key];
    clean[key] = value === undefined ? undefined : value?.trim() || null;
  }
  return deepMergePatch(current, clean) as ShopListItemMetadata;
}
