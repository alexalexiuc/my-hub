/**
 * A weekly menu's groceries. They live on the user's shopping list (see `shopping-lists/sources.ts`), tagged with the
 * menu, so the menu view, Claude and the list all see the same items.
 *
 * Named exports:
 * - `getMenuShoppingItems(userId, menuId)` — the menu's items on the user's lists, open and checked
 * - `addMenuShoppingItems(userId, menuId, items)` — add items to the shopping list, tagged with the menu
 * - `replaceMenuShoppingItems(userId, menuId, items)` — replace the menu's unbought items; an empty list clears them
 *
 * Each returns null when the menu isn't the user's. Checking off and removing go through `updateShopListItems`.
 */
import { hasAccessToMenu } from './weekly-menu';
import {
  getSourcedShopListItems,
  menuShopListSource,
  removeSourcedShopListItems,
  shopListForSourcedItems,
  writeSourcedShopListItems,
  type SourceItemInput,
  type SourcedShopListItem,
  type SourcedWriteResult,
} from '../shopping-lists/sources';
import { logger } from '../../utils';

/** The menu's groceries on the user's lists, open first; null when the menu isn't the user's. */
export async function getMenuShoppingItems(userId: string, menuId: string): Promise<SourcedShopListItem[] | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized menu shopping-list read by user ${userId} for menu ${menuId}`);
    return null;
  }
  return getSourcedShopListItems(userId, menuShopListSource(menuId));
}

/** Adds items to the user's shopping list, tagged with the menu; an item already open there is not duplicated. */
export async function addMenuShoppingItems(
  userId: string,
  menuId: string,
  items: SourceItemInput[],
): Promise<SourcedWriteResult | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized menu shopping-list add by user ${userId} for menu ${menuId}`);
    return null;
  }
  const list = await shopListForSourcedItems(userId);
  return writeSourcedShopListItems(userId, { source: menuShopListSource(menuId), list, items, replace: false });
}

/**
 * Replaces the menu's unbought items with `items` (bought ones stay and are not added again). An empty `items` only
 * removes them, and reports `list: null`.
 */
export async function replaceMenuShoppingItems(
  userId: string,
  menuId: string,
  items: SourceItemInput[],
): Promise<(Omit<SourcedWriteResult, 'list'> & { list: string | null }) | null> {
  if (!(await hasAccessToMenu(userId, menuId))) {
    logger.warn(`Unauthorized menu shopping-list replace by user ${userId} for menu ${menuId}`);
    return null;
  }
  const source = menuShopListSource(menuId);
  if (!items.some(i => i.text.trim())) {
    const removed = await removeSourcedShopListItems([source]);
    return { list: null, added: 0, alreadyOnList: [], alreadyBought: [], removed };
  }
  const list = await shopListForSourcedItems(userId);
  return writeSourcedShopListItems(userId, { source, list, items, replace: true });
}
