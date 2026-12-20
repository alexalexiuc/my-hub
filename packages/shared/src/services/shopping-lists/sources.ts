/**
 * Items another feature puts on a user's shopping list — today the weekly menu's groceries. Each such item carries a
 * `source` tag, so that feature can replace or remove its own items without touching what people added by hand.
 *
 * Exports:
 *   SourcedShopListItem          — an item of one source, as the Hub's menu view shows it
 *   SourceItemInput              — what a source writes: text, quantity, product group
 *   SourcedWriteResult           — where the items went and which were skipped
 *   menuShopListSource           — the source tag of a weekly menu
 *   shopListForSourcedItems      — the list a source writes to (the default shopping list; created when there is none)
 *   getSourcedShopListItems      — a source's items on the user's lists, open and checked
 *   writeSourcedShopListItems    — add a source's items, optionally replacing its open ones first
 *   removeSourcedShopListItems   — delete the open items of one or more sources (bought ones stay)
 */
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { db, type DbOrTx } from '../../db/client';
import { shopListItems, shopLists } from '../../db/schema/shopping-lists';
import { SHOP_LIST_FIRST_DESCRIPTION, SHOP_LIST_FIRST_NAME, ShopListKinds } from '../../constants/shopping-lists';
import type { ShopList } from '../../types';
import { omitUndefined } from '../../utils';
import { createShopList, shopListsOfUser } from './access';

export type SourcedShopListItem = {
  id: number;
  text: string;
  quantity: string | null;
  productGroup: string | null;
  checked: boolean;
  /** Name of the list the item is on (it may have been moved off the one it was written to). */
  list: string;
};

export type SourceItemInput = { text: string; quantity?: string | null; productGroup?: string | null };

export type SourcedWriteResult = {
  /** Name of the list the new items went to. */
  list: string;
  added: number;
  /** The source's earlier open items deleted first (replace only). */
  removed: number;
  /** Already open on that list (added by hand or by another source): quantity / group updated, not duplicated. */
  alreadyOnList: string[];
  /** Already bought (checked) from this source: not added again. */
  alreadyBought: string[];
};

/** The source tag of a weekly menu's items. */
export const menuShopListSource = (menuId: string) => `weekly-menu:${menuId}`;

const normGroup = (g?: string | null) => g?.trim().toLowerCase() || null;

/**
 * The list a source writes to: the user's default list when it is a shopping list, else their first shopping list.
 * A user with no shopping list gets a first "Groceries" list (their default when they have none). Pass `tx` to make
 * it part of a larger write.
 */
export async function shopListForSourcedItems(userId: string, tx: DbOrTx = db): Promise<ShopList> {
  const lists = await shopListsOfUser(userId, tx);
  const shopping = lists.filter(l => l.list.kind === ShopListKinds.Shopping);
  const found = shopping.find(l => l.isDefault) ?? shopping[0];
  if (found) return found.list;
  return createShopList(
    userId,
    { name: SHOP_LIST_FIRST_NAME, description: SHOP_LIST_FIRST_DESCRIPTION, kind: ShopListKinds.Shopping },
    tx,
  );
}

/** A source's items on any list the user is a member of: open first, then by product group and age. */
export async function getSourcedShopListItems(userId: string, source: string): Promise<SourcedShopListItem[]> {
  const listIds = (await shopListsOfUser(userId)).map(l => l.list.id);
  if (!listIds.length) return [];
  const rows = await db
    .select({ item: shopListItems, list: shopLists.name })
    .from(shopListItems)
    .innerJoin(shopLists, eq(shopLists.id, shopListItems.listId))
    .where(and(eq(shopListItems.source, source), inArray(shopListItems.listId, listIds)))
    .orderBy(
      sql`${shopListItems.checkedAt} IS NOT NULL`,
      sql`${shopListItems.productGroup} IS NULL`,
      asc(shopListItems.productGroup),
      asc(shopListItems.createdAt),
    );
  return rows.map(({ item, list }) => ({
    id: item.id,
    text: item.text,
    quantity: item.quantity,
    productGroup: item.productGroup,
    checked: item.checkedAt !== null,
    list,
  }));
}

/**
 * Writes a source's items to `list`. With `replace`, the source's open items (on any list) are deleted first; its
 * checked items stay, and an item already bought from this source is not added again. An item whose text is already
 * open on the list gets its quantity / group updated instead of a duplicate. Texts are trimmed and deduped
 * case-insensitively. Pass `tx` to make it part of a larger write.
 */
export async function writeSourcedShopListItems(
  userId: string,
  input: { source: string; list: ShopList; items: SourceItemInput[]; replace: boolean },
  tx: DbOrTx = db,
): Promise<SourcedWriteResult> {
  const { source, list } = input;
  const result: SourcedWriteResult = {
    list: list.name,
    added: 0,
    removed: 0,
    alreadyOnList: [],
    alreadyBought: [],
  };
  if (input.replace) result.removed = await removeSourcedShopListItems([source], tx);
  const seen = new Set<string>();
  const items = input.items
    .map(i => ({ ...i, text: i.text.trim() }))
    .filter(i => i.text && !seen.has(i.text.toLowerCase()) && seen.add(i.text.toLowerCase()));
  if (!items.length) return result;

  const bought = new Set(
    (
      await tx
        .select({ text: shopListItems.text })
        .from(shopListItems)
        .where(and(eq(shopListItems.source, source), isNotNull(shopListItems.checkedAt)))
    ).map(r => r.text.toLowerCase()),
  );
  const open = new Map(
    (
      await tx
        .select({ id: shopListItems.id, text: shopListItems.text })
        .from(shopListItems)
        .where(and(eq(shopListItems.listId, list.id), isNull(shopListItems.checkedAt)))
    ).map(r => [r.text.toLowerCase(), r.id]),
  );
  const groupOf = (g?: string | null) => (list.kind === ShopListKinds.Shopping ? normGroup(g) : null);

  const toInsert = [];
  for (const item of items) {
    const key = item.text.toLowerCase();
    const openId = open.get(key);
    if (input.replace && bought.has(key) && openId === undefined) {
      result.alreadyBought.push(item.text);
    } else if (openId !== undefined) {
      await tx
        .update(shopListItems)
        .set(
          omitUndefined({
            quantity: item.quantity?.trim() || undefined,
            productGroup: item.productGroup ? groupOf(item.productGroup) : undefined,
            updatedAt: new Date(),
          }),
        )
        .where(eq(shopListItems.id, openId));
      result.alreadyOnList.push(item.text);
    } else {
      toInsert.push({
        listId: list.id,
        text: item.text,
        quantity: item.quantity?.trim() || null,
        productGroup: groupOf(item.productGroup),
        source,
        // A menu's groceries (onions, flour…) would alert every week; the user switches watching on per item.
        dealWatch: false,
        addedByUserId: userId,
      });
    }
  }
  if (toInsert.length) await tx.insert(shopListItems).values(toInsert);
  result.added = toInsert.length;
  return result;
}

/** Deletes the open items of the given sources; checked (bought) ones stay until the list's checked items are cleared. */
export async function removeSourcedShopListItems(sources: string[], tx: DbOrTx = db): Promise<number> {
  if (!sources.length) return 0;
  const rows = await tx
    .delete(shopListItems)
    .where(and(inArray(shopListItems.source, sources), isNull(shopListItems.checkedAt)))
    .returning({ id: shopListItems.id });
  return rows.length;
}
