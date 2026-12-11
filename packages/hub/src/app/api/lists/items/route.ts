import { route } from '@/lib/api/route';
import { updateShopListItems } from '@my-hub/shared/services';
import { UpdateItemsSchema } from '../lists.schemas';

/**
 * Check, uncheck, remove, move, (un)watch items or set their details (shop, url, location) of any of the user's lists; ids on no list of theirs come back in
 * notFound.
 */
export const PATCH = route({ body: UpdateItemsSchema })(async ({ user, body }) =>
  updateShopListItems(user.id, {
    itemIds: body.itemIds,
    action: body.action,
    toList: body.toListId ? `#${body.toListId}` : null,
    dealTerms: body.dealTerms,
    metadata: body.metadata,
  }),
);
