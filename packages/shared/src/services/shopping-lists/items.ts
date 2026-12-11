/**
 * Shopping list items.
 *
 * Exports:
 *   ShopListItemView           — an item as returned to Claude / the Hub
 *   getShopListItems           — items of one list or of all the user's lists, open first, by product group
 *   addShopListItems           — add items, each to a named list or the user's default; same open text = update
 *   updateShopListItems        — check, uncheck, remove, move items by id, switch their deal watching, set details
 *   clearCheckedShopListItems  — delete the checked items of a list
 *
 * Any member of a list can do all of this. A user's first add, with no lists at all, creates their first list.
 */
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { shopListItems } from '../../db/schema/shopping-lists';
import { users } from '../../db/schema/users';
import {
  SHOP_LIST_FIRST_DESCRIPTION,
  SHOP_LIST_FIRST_NAME,
  SHOP_LIST_MAX_ITEMS_PER_CALL,
  ShopListKinds,
  type ShopListItemMetadata,
  type ShopListKind,
} from '../../constants/shopping-lists';
import { mergeItemMetadata, normalizeDealTerms, omitUndefined, type ShopListItemMetadataPatch } from '../../utils';
import {
  createShopList,
  requireShopList,
  shopListLabel,
  shopListsOfUser,
  ShopListError,
  type MemberList,
} from './access';
import { isDealWatched, lastDealAlerts, type LastDeal } from './deal-watch';

export type ShopListItemView = {
  id: number;
  text: string;
  quantity: string | null;
  note: string | null;
  productGroup: string | null;
  /** Where it came from, e.g. "weekly-menu:<id>" for a Calories weekly menu's groceries; null = added directly. */
  source: string | null;
  /** Catalogue words for deal watching (Romanian, as catalogues print them); empty = not watched. */
  dealTerms: string[];
  /** Whether new offers matching dealTerms are emailed (see deal-watch.ts). */
  dealWatched: boolean;
  /** Watched items only: the newest offer emailed for it (where it was found last); null = none yet. */
  lastDeal: LastDeal | null;
  /** Extra details (today: shop name, product url, map location). Empty object = none. */
  metadata: ShopListItemMetadata;
  /** Display name or email of who added it; "you" for the viewing user. */
  addedBy: string | null;
  checked: boolean;
  checkedAt: string | null;
};

export type ShopListWithItems = {
  id: number;
  name: string;
  kind: ShopListKind;
  isDefault: boolean;
  items: ShopListItemView[];
};

type NewItem = {
  text: string;
  quantity?: string | null;
  note?: string | null;
  productGroup?: string | null;
  dealTerms?: string[];
  /** Merged into the item's metadata; null / blank clears a key. */
  metadata?: ShopListItemMetadataPatch;
  list?: string | null;
};

const normGroup = (g?: string | null) => g?.trim().toLowerCase() || null;

/**
 * Items of one list (by name / "#id") or of every list the user is on. Open items first, then by product group and
 * age; checked items only when asked.
 */
export async function getShopListItems(
  userId: string,
  query: { list?: string | null; includeChecked?: boolean },
): Promise<ShopListWithItems[]> {
  const lists = query.list ? [await requireShopList(userId, query.list)] : await shopListsOfUser(userId);
  if (!lists.length) return [];
  const rows = await db
    .select({ item: shopListItems, adderEmail: users.email, adderName: users.name })
    .from(shopListItems)
    .leftJoin(users, eq(users.id, shopListItems.addedByUserId))
    .where(
      and(
        inArray(
          shopListItems.listId,
          lists.map(l => l.list.id),
        ),
        query.includeChecked ? undefined : isNull(shopListItems.checkedAt),
      ),
    )
    .orderBy(
      sql`${shopListItems.checkedAt} IS NOT NULL`,
      sql`${shopListItems.productGroup} IS NULL`,
      asc(shopListItems.productGroup),
      asc(shopListItems.createdAt),
    );
  const kindOf = new Map(lists.map(l => [l.list.id, l.list.kind]));
  const watchedIds = rows.filter(r => isDealWatched(r.item, kindOf.get(r.item.listId)!)).map(r => r.item.id);
  const lastDeals = await lastDealAlerts(watchedIds);
  return lists.map(({ list, isDefault }) => ({
    id: list.id,
    name: list.name,
    kind: list.kind,
    isDefault,
    items: rows
      .filter(r => r.item.listId === list.id)
      .map(({ item, adderEmail, adderName }) => ({
        id: item.id,
        text: item.text,
        quantity: item.quantity,
        note: item.note,
        productGroup: item.productGroup,
        source: item.source,
        dealTerms: item.dealTerms,
        dealWatched: isDealWatched(item, list.kind),
        lastDeal: lastDeals.get(item.id) ?? null,
        metadata: item.metadata,
        addedBy: item.addedByUserId === userId ? 'you' : (adderName ?? adderEmail ?? null),
        checked: item.checkedAt !== null,
        checkedAt: item.checkedAt?.toISOString() ?? null,
      })),
  }));
}

/**
 * Adds items. Each goes to its own `list`, else the call's `list`, else the user's default list. A user with no lists
 * at all gets a first "Groceries" list as default. An item whose text matches an open item on the same list
 * (case-insensitive) updates that item's quantity / note / group / deal words / metadata instead of adding a duplicate. Deal
 * words are kept on shopping lists only.
 */
export async function addShopListItems(
  userId: string,
  input: { list?: string | null; items: NewItem[] },
): Promise<{
  added: { id: number; text: string; list: string }[];
  updated: { id: number; text: string; list: string }[];
  createdList: string | null;
}> {
  if (!input.items.length) throw new ShopListError('Nothing to add.');
  if (input.items.length > SHOP_LIST_MAX_ITEMS_PER_CALL) {
    throw new ShopListError(`At most ${SHOP_LIST_MAX_ITEMS_PER_CALL} items per call.`);
  }

  let createdList: string | null = null;
  if (!(await shopListsOfUser(userId)).length) {
    const first = await createShopList(userId, {
      name: SHOP_LIST_FIRST_NAME,
      description: SHOP_LIST_FIRST_DESCRIPTION,
      kind: ShopListKinds.Shopping,
      makeDefault: true,
    });
    createdList = first.name;
  }

  // Resolve every target first, so a bad list name fails the call before anything is written.
  const targets = new Map<string, MemberList>();
  for (const ref of new Set(input.items.map(i => i.list?.trim() || input.list?.trim() || ''))) {
    targets.set(ref, await requireShopList(userId, ref || null));
  }

  return db.transaction(async tx => {
    const added: { id: number; text: string; list: string }[] = [];
    const updated: { id: number; text: string; list: string }[] = [];
    for (const item of input.items) {
      const text = item.text.trim();
      if (!text) continue;
      const { list } = targets.get(item.list?.trim() || input.list?.trim() || '')!;
      const shopping = list.kind === ShopListKinds.Shopping;
      const dealTerms = item.dealTerms === undefined || !shopping ? undefined : normalizeDealTerms(item.dealTerms);
      const [existing] = await tx
        .select({ id: shopListItems.id, metadata: shopListItems.metadata })
        .from(shopListItems)
        .where(
          and(
            eq(shopListItems.listId, list.id),
            isNull(shopListItems.checkedAt),
            sql`lower(${shopListItems.text}) = ${text.toLowerCase()}`,
          ),
        );
      if (existing) {
        await tx
          .update(shopListItems)
          .set(
            omitUndefined({
              quantity: item.quantity,
              note: item.note,
              productGroup: item.productGroup === undefined ? undefined : normGroup(item.productGroup),
              dealTerms,
              metadata: item.metadata === undefined ? undefined : mergeItemMetadata(existing.metadata, item.metadata),
              updatedAt: new Date(),
            }),
          )
          .where(eq(shopListItems.id, existing.id));
        updated.push({ id: existing.id, text, list: list.name });
        continue;
      }
      const [row] = await tx
        .insert(shopListItems)
        .values({
          listId: list.id,
          text,
          quantity: item.quantity?.trim() || null,
          note: item.note?.trim() || null,
          productGroup: shopping ? normGroup(item.productGroup) : null,
          dealTerms: dealTerms ?? [],
          metadata: mergeItemMetadata({}, item.metadata),
          addedByUserId: userId,
        })
        .returning({ id: shopListItems.id });
      added.push({ id: row!.id, text, list: list.name });
    }
    return { added, updated, createdList };
  });
}

/** Items (by id) on lists the user is a member of; the rest are reported as not found. */
async function memberItems(userId: string, ids: number[]) {
  const lists = await shopListsOfUser(userId);
  const listIds = lists.map(l => l.list.id);
  const rows = listIds.length
    ? await db
        .select({
          id: shopListItems.id,
          text: shopListItems.text,
          listId: shopListItems.listId,
          dealTerms: shopListItems.dealTerms,
          metadata: shopListItems.metadata,
        })
        .from(shopListItems)
        .where(and(inArray(shopListItems.id, ids), inArray(shopListItems.listId, listIds)))
    : [];
  return { rows, notFound: ids.filter(id => !rows.some(r => r.id === id)) };
}

type ShopListItemAction = 'check' | 'uncheck' | 'remove' | 'move' | 'watch' | 'unwatch' | 'details';

/**
 * Checks off (bought / done), unchecks, removes or moves items by id. Moving needs `toList`; a moved item keeps its
 * text and quantity. `watch` switches deal alerts on, setting `dealTerms` when given (needed when the item has none);
 * `unwatch` switches them off and keeps the words. `details` merges `metadata` (shop, url, location) into each item's;
 * null / blank clears a key. Ids not on any of the user's lists are returned in `notFound`.
 */
export async function updateShopListItems(
  userId: string,
  input: {
    itemIds: number[];
    action: ShopListItemAction;
    toList?: string | null;
    dealTerms?: string[];
    metadata?: ShopListItemMetadataPatch;
  },
): Promise<{ action: string; items: { id: number; text: string }[]; notFound: number[]; toList: string | null }> {
  const ids = [...new Set(input.itemIds)];
  if (!ids.length) throw new ShopListError('No item ids given.');
  const { rows, notFound } = await memberItems(userId, ids);
  const found = rows.map(r => r.id);
  let toList: string | null = null;
  if (found.length) {
    if (input.action === 'check') {
      await db
        .update(shopListItems)
        .set({ checkedAt: new Date(), checkedByUserId: userId, updatedAt: new Date() })
        .where(and(inArray(shopListItems.id, found), isNull(shopListItems.checkedAt)));
    } else if (input.action === 'uncheck') {
      await db
        .update(shopListItems)
        .set({ checkedAt: null, checkedByUserId: null, updatedAt: new Date() })
        .where(inArray(shopListItems.id, found));
    } else if (input.action === 'remove') {
      await db.delete(shopListItems).where(inArray(shopListItems.id, found));
    } else if (input.action === 'details') {
      const patch = input.metadata;
      if (!patch || !Object.keys(patch).length) throw new ShopListError('Setting details needs metadata.');
      await db.transaction(async tx => {
        for (const r of rows) {
          await tx
            .update(shopListItems)
            .set({ metadata: mergeItemMetadata(r.metadata, patch), updatedAt: new Date() })
            .where(eq(shopListItems.id, r.id));
        }
      });
    } else if (input.action === 'watch' || input.action === 'unwatch') {
      const dealTerms = input.dealTerms === undefined ? undefined : normalizeDealTerms(input.dealTerms);
      if (input.action === 'watch' && !dealTerms?.length && rows.some(r => !r.dealTerms.length)) {
        throw new ShopListError(
          'Watching needs dealTerms: the words catalogues use for it, in Romanian (e.g. "cârnați", "crenvurști").',
        );
      }
      await db
        .update(shopListItems)
        .set(omitUndefined({ dealWatch: input.action === 'watch', dealTerms, updatedAt: new Date() }))
        .where(inArray(shopListItems.id, found));
    } else {
      if (!input.toList?.trim()) throw new ShopListError('Moving items needs toList.');
      const { list } = await requireShopList(userId, input.toList);
      await db
        .update(shopListItems)
        .set({
          listId: list.id,
          productGroup: list.kind === ShopListKinds.Shopping ? undefined : null,
          updatedAt: new Date(),
        })
        .where(inArray(shopListItems.id, found));
      toList = shopListLabel(list);
    }
  }
  return { action: input.action, items: rows.map(r => ({ id: r.id, text: r.text })), notFound, toList };
}

/** Deletes the checked items of a list (any member). Returns how many went. */
export async function clearCheckedShopListItems(
  userId: string,
  ref?: string | null,
): Promise<{ list: string; removed: number }> {
  const { list } = await requireShopList(userId, ref);
  const rows = await db
    .delete(shopListItems)
    .where(and(eq(shopListItems.listId, list.id), isNotNull(shopListItems.checkedAt)))
    .returning({ id: shopListItems.id });
  return { list: list.name, removed: rows.length };
}
