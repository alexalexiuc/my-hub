import { route, routeHttpError } from '@/lib/api/route';
import { updateShopListItems } from '@my-hub/shared/services';
import { ShoppingItemParamsSchema, ShoppingItemResponseSchema, UpdateShoppingItemSchema } from '../../../menu.schemas';

// The item is on the user's shopping list; any member of that list may check it off or remove it.
export const PATCH = route({
  params: ShoppingItemParamsSchema,
  body: UpdateShoppingItemSchema,
  response: ShoppingItemResponseSchema,
})(async ({ user, params, body }) => {
  const r = await updateShopListItems(user.id, {
    itemIds: [params.itemId],
    action: body.checked ? 'check' : 'uncheck',
  });
  if (r.notFound.length) return routeHttpError(404, { error: 'Shopping list item not found' });
  return { id: params.itemId, checked: body.checked };
});

export const DELETE = route({ params: ShoppingItemParamsSchema })(async ({ user, params }) => {
  const r = await updateShopListItems(user.id, { itemIds: [params.itemId], action: 'remove' });
  if (r.notFound.length) return routeHttpError(404, { error: 'Shopping list item not found' });
  return { deleted: true };
});
