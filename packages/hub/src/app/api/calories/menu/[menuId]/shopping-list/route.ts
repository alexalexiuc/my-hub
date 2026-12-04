import { route, routeHttpError, created } from '@/lib/api/route';
import { addMenuShoppingItems, getMenuShoppingItems } from '@my-hub/shared/services';
import {
  AddShoppingItemsSchema,
  AddShoppingItemsResponseSchema,
  GetShoppingListResponseSchema,
  MenuParamsSchema,
} from '../../menu.schemas';

export const GET = route({ params: MenuParamsSchema, response: GetShoppingListResponseSchema })(async ({
  user,
  params,
}) => {
  const items = await getMenuShoppingItems(user.id, params.menuId);
  if (!items) return routeHttpError(404, { error: 'Menu not found' });
  return { items };
});

export const POST = route({
  params: MenuParamsSchema,
  body: AddShoppingItemsSchema,
  response: AddShoppingItemsResponseSchema,
})(async ({ user, params, body }) => {
  const result = await addMenuShoppingItems(
    user.id,
    params.menuId,
    body.texts.map(text => ({ text })),
  );
  if (!result) return routeHttpError(404, { error: 'Menu not found' });
  const items = (await getMenuShoppingItems(user.id, params.menuId)) ?? [];
  return created({ items, alreadyOnList: result.alreadyOnList });
});
