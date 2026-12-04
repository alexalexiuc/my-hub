import { z } from 'zod';
import {
  SHOP_LIST_DEAL_TERM_MAX_LENGTH,
  SHOP_LIST_MAX_DEAL_TERMS,
  SHOP_LIST_MAX_ITEMS_PER_CALL,
  ShopListKindValues,
} from '@my-hub/shared/constants';

export const ListParamsSchema = z.object({ listId: z.coerce.number().int().positive() });

/** Body for POST /api/lists. */
export const CreateListSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullish(),
  kind: z.enum(ShopListKindValues),
  makeDefault: z.boolean().optional(),
});

/** Body for PATCH /api/lists/[listId] (owner only). `null` description clears it. */
export const UpdateListSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).nullish(),
  kind: z.enum(ShopListKindValues).optional(),
});

/** Body for POST /api/lists/[listId]: the list actions that are neither edits nor deletion. */
export const ListActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('setDefault') }),
  z.object({ action: z.literal('leave') }),
  z.object({ action: z.literal('clearChecked') }),
  z.object({ action: z.literal('share'), email: z.string().trim().email().max(200) }),
  z.object({ action: z.literal('unshare'), email: z.string().trim().email().max(200) }),
]);

/** Body for POST /api/lists/[listId]/items. */
export const AddItemsSchema = z.object({
  items: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(200),
        quantity: z.string().trim().max(50).optional(),
        productGroup: z.string().trim().max(64).optional(),
      }),
    )
    .min(1)
    .max(SHOP_LIST_MAX_ITEMS_PER_CALL),
});

/**
 * Body for PATCH /api/lists/items: one action on items of any of the user's lists. `watch` / `unwatch` switch deal
 * alerts; `dealTerms` (with watch) replaces the item's catalogue words.
 */
export const UpdateItemsSchema = z.object({
  itemIds: z.array(z.number().int().positive()).min(1).max(100),
  action: z.enum(['check', 'uncheck', 'remove', 'move', 'watch', 'unwatch']),
  toListId: z.number().int().positive().optional(),
  dealTerms: z
    .array(z.string().trim().min(1).max(SHOP_LIST_DEAL_TERM_MAX_LENGTH))
    .max(SHOP_LIST_MAX_DEAL_TERMS)
    .optional(),
});
