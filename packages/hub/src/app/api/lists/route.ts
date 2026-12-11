import { route, created } from '@/lib/api/route';
import { createShopList, getDealsOverview, getShopListsOverview } from '@my-hub/shared/services';
import { currentDateString } from '@my-hub/shared/utils';
import { hubEnvConfig } from '@/config/env';
import { CreateListSchema } from './lists.schemas';

type Named = { id: string; label: string };

/**
 * From the deals export: product groups in shop-aisle order and shop names (for an item's last deal); both empty when
 * the export isn't there.
 */
async function dealsNames(): Promise<{ groups: Named[]; shops: Named[] }> {
  try {
    const overview = await getDealsOverview(hubEnvConfig.DEALS_DIR, currentDateString(null));
    return { groups: overview.groups, shops: overview.shops.map(s => ({ id: s.id, label: s.name })) };
  } catch {
    return { groups: [], shops: [] };
  }
}

export const GET = route(async ({ user }) => {
  const [lists, names] = await Promise.all([getShopListsOverview(user.id), dealsNames()]);
  return { lists, ...names };
});

export const POST = route({ body: CreateListSchema })(async ({ user, body }) => {
  const list = await createShopList(user.id, body);
  return created({ list: { id: list.id, name: list.name } });
});
