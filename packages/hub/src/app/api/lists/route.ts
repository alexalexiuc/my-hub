import { route, created } from '@/lib/api/route';
import { createShopList, getDealsOverview, getShopListsOverview } from '@my-hub/shared/services';
import { currentDateString } from '@my-hub/shared/utils';
import { hubEnvConfig } from '@/config/env';
import { CreateListSchema } from './lists.schemas';

/** Product groups in shop-aisle order, from the deals export; empty when the export isn't there. */
async function productGroups(): Promise<{ id: string; label: string }[]> {
  try {
    return (await getDealsOverview(hubEnvConfig.DEALS_DIR, currentDateString(null))).groups;
  } catch {
    return [];
  }
}

export const GET = route(async ({ user }) => {
  const [lists, groups] = await Promise.all([getShopListsOverview(user.id), productGroups()]);
  return { lists, groups };
});

export const POST = route({ body: CreateListSchema })(async ({ user, body }) => {
  const list = await createShopList(user.id, body);
  return created({ list: { id: list.id, name: list.name } });
});
