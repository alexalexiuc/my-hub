import { route, created } from '@/lib/api/route';
import { addShopListItems, getShopListItems } from '@my-hub/shared/services';
import { AddItemsSchema, ListParamsSchema } from '../../lists.schemas';

/** All items of the list, checked ones included (the page shows them under "Checked"). */
export const GET = route({ params: ListParamsSchema })(async ({ user, params }) => {
  const [list] = await getShopListItems(user.id, { list: `#${params.listId}`, includeChecked: true });
  return { items: list?.items ?? [] };
});

export const POST = route({ params: ListParamsSchema, body: AddItemsSchema })(async ({ user, params, body }) =>
  created(await addShopListItems(user.id, { list: `#${params.listId}`, items: body.items })),
);
