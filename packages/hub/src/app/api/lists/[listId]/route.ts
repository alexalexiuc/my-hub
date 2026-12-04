import { route } from '@/lib/api/route';
import {
  clearCheckedShopListItems,
  deleteShopList,
  leaveShopList,
  setDefaultShopList,
  shareShopList,
  unshareShopList,
  updateShopList,
} from '@my-hub/shared/services';
import { ListActionSchema, ListParamsSchema, UpdateListSchema } from '../lists.schemas';

// Lists are addressed as "#<id>" in the services, which check membership (and ownership where needed).
const ref = (listId: number) => `#${listId}`;

export const PATCH = route({ params: ListParamsSchema, body: UpdateListSchema })(async ({ user, params, body }) => {
  const list = await updateShopList(user.id, ref(params.listId), body);
  return { list: { id: list.id, name: list.name } };
});

export const DELETE = route({ params: ListParamsSchema })(async ({ user, params }) => ({
  deleted: await deleteShopList(user.id, ref(params.listId)),
}));

export const POST = route({ params: ListParamsSchema, body: ListActionSchema })(async ({ user, params, body }) => {
  const list = ref(params.listId);
  switch (body.action) {
    case 'setDefault':
      return { default: (await setDefaultShopList(user.id, list)).name };
    case 'leave':
      return { left: (await leaveShopList(user.id, list)).name };
    case 'clearChecked':
      return await clearCheckedShopListItems(user.id, list);
    case 'share': {
      const r = await shareShopList(user.id, list, body.email);
      return { shared: r.list.name, with: r.person.name || r.person.email };
    }
    case 'unshare':
      return { removed: (await unshareShopList(user.id, list, body.email)).removed };
  }
});
