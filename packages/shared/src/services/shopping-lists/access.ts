/**
 * Shopping lists: membership, lookup by name, and list management.
 *
 * Exports:
 *   ShopListError              — user-facing mistakes (unknown list, not the owner, …)
 *   ShopListSummary            — a list as one member sees it (default flag, owner, members, item counts)
 *   getShopListsOverview       — every list the user is a member of
 *   resolveShopList            — a list by name or "#id" among the user's lists, or the user's default
 *   createShopList             — new list owned by the user; the first one becomes the default
 *   updateShopList             — rename / describe / change kind (owner only)
 *   deleteShopList             — delete a list and its items (owner only)
 *   setDefaultShopList         — make a list the user's default
 *   shareShopList              — add a my-hub user (by email) as a member (owner only)
 *   unshareShopList            — remove a member (owner only)
 *   leaveShopList              — stop being a member of someone else's list
 *   deleteAllUserShopListData  — "Delete all my data": owned lists go, memberships go, names are nulled elsewhere
 *
 * Every member can read and edit a list's items; only the owner changes the list itself and its members.
 */
import { and, asc, count, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db, type DbOrTx } from '../../db/client';
import { shopListItems, shopListMembers, shopLists } from '../../db/schema/shopping-lists';
import { users } from '../../db/schema/users';
import { SHOP_LIST_MAX_LISTS_PER_USER, type ShopListKind } from '../../constants/shopping-lists';
import type { ShopList } from '../../types';
import { UserInputError } from '../../utils/errors';

export class ShopListError extends UserInputError {
  constructor(message: string) {
    super(message);
    this.name = 'ShopListError';
  }
}

type Person = { email: string; name: string | null };

export type ShopListSummary = {
  id: number;
  name: string;
  description: string | null;
  kind: ShopListKind;
  isDefault: boolean;
  isOwner: boolean;
  owner: Person;
  /** Everyone else on the list (the viewing user is left out). */
  sharedWith: Person[];
  openItems: number;
  checkedItems: number;
};

/** A list as seen by one member. */
export type MemberList = { list: ShopList; isDefault: boolean };

/** The lists the user is a member of (own and shared), by name. */
export async function shopListsOfUser(userId: string, tx: DbOrTx = db): Promise<MemberList[]> {
  const rows = await tx
    .select({ list: shopLists, isDefault: shopListMembers.isDefault })
    .from(shopListMembers)
    .innerJoin(shopLists, eq(shopLists.id, shopListMembers.listId))
    .where(eq(shopListMembers.userId, userId))
    .orderBy(asc(shopLists.name));
  return rows;
}

/** How a list is named in messages: `"Groceries" (#12)`. */
export const shopListLabel = (l: ShopList) => `"${l.name}" (#${l.id})`;

/**
 * Finds one of the user's lists by name (case-insensitive) or "#id"; with no reference, the user's default list.
 * Returns null only when no reference is given and the user has no default.
 */
export async function resolveShopList(userId: string, ref?: string | null): Promise<MemberList | null> {
  const lists = await shopListsOfUser(userId);
  const wanted = ref?.trim();
  if (!wanted) return lists.find(l => l.isDefault) ?? null;
  const idMatch = /^#?(\d+)$/.exec(wanted);
  const found = idMatch
    ? lists.filter(l => l.list.id === Number(idMatch[1]))
    : lists.filter(l => l.list.name.toLowerCase() === wanted.toLowerCase());
  if (found.length === 1) return found[0]!;
  const known = lists.map(l => shopListLabel(l.list)).join(', ') || 'none yet';
  if (found.length > 1) {
    throw new ShopListError(
      `Several of your lists are called "${wanted}": ${found.map(l => shopListLabel(l.list)).join(', ')}. Use "#id".`,
    );
  }
  throw new ShopListError(`No list "${wanted}". Your lists: ${known}.`);
}

/** Like resolveShopList, but a missing default is an error that names the user's lists. */
export async function requireShopList(userId: string, ref?: string | null): Promise<MemberList> {
  const found = await resolveShopList(userId, ref);
  if (found) return found;
  const lists = await shopListsOfUser(userId);
  throw new ShopListError(
    `You have no default list; name one (${lists.map(l => shopListLabel(l.list)).join(', ')}) or set a default.`,
  );
}

function requireOwner(userId: string, list: ShopList): void {
  if (list.ownerUserId !== userId) throw new ShopListError(`Only the owner of ${shopListLabel(list)} can do that.`);
}

/** Every list the user is a member of, with owner, other members and open / checked item counts. */
export async function getShopListsOverview(userId: string): Promise<ShopListSummary[]> {
  const lists = await shopListsOfUser(userId);
  if (!lists.length) return [];
  const ids = lists.map(l => l.list.id);
  const people = await db
    .select({ listId: shopListMembers.listId, userId: users.id, email: users.email, name: users.name })
    .from(shopListMembers)
    .innerJoin(users, eq(users.id, shopListMembers.userId))
    .where(inArray(shopListMembers.listId, ids));
  const owners = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(inArray(users.id, [...new Set(lists.map(l => l.list.ownerUserId))]));
  const counts = await db
    .select({ listId: shopListItems.listId, checked: isNotNull(shopListItems.checkedAt), n: count() })
    .from(shopListItems)
    .where(inArray(shopListItems.listId, ids))
    .groupBy(shopListItems.listId, isNotNull(shopListItems.checkedAt));

  return lists.map(({ list, isDefault }) => {
    const owner = owners.find(o => o.id === list.ownerUserId);
    const n = (checked: boolean) => counts.find(c => c.listId === list.id && c.checked === checked)?.n ?? 0;
    return {
      id: list.id,
      name: list.name,
      description: list.description,
      kind: list.kind,
      isDefault,
      isOwner: list.ownerUserId === userId,
      owner: { email: owner?.email ?? '', name: owner?.name ?? null },
      sharedWith: people
        .filter(p => p.listId === list.id && p.userId !== userId)
        .map(p => ({ email: p.email, name: p.name })),
      openItems: n(false),
      checkedItems: n(true),
    };
  });
}

/**
 * Creates a list owned by the user. It becomes the default when asked, or when the user has no default yet. Pass `tx` to
 * make it part of a larger write.
 */
export async function createShopList(
  userId: string,
  input: { name: string; description?: string | null; kind: ShopListKind; makeDefault?: boolean },
  outer: DbOrTx = db,
): Promise<ShopList> {
  const name = input.name.trim();
  if (!name) throw new ShopListError('A list needs a name.');
  const mine = await shopListsOfUser(userId, outer);
  if (mine.filter(l => l.list.ownerUserId === userId).length >= SHOP_LIST_MAX_LISTS_PER_USER) {
    throw new ShopListError(`You already own ${SHOP_LIST_MAX_LISTS_PER_USER} lists; delete one first.`);
  }
  if (mine.some(l => l.list.ownerUserId === userId && l.list.name.toLowerCase() === name.toLowerCase())) {
    throw new ShopListError(`You already have a list called "${name}".`);
  }
  // A user always has a default once they have a list, whatever the caller asked.
  const makeDefault = input.makeDefault === true || !mine.some(l => l.isDefault);
  return outer.transaction(async tx => {
    const [list] = await tx
      .insert(shopLists)
      .values({ ownerUserId: userId, name, description: input.description?.trim() || null, kind: input.kind })
      .returning();
    if (makeDefault) {
      await tx.update(shopListMembers).set({ isDefault: false }).where(eq(shopListMembers.userId, userId));
    }
    await tx.insert(shopListMembers).values({ listId: list!.id, userId, isDefault: makeDefault });
    return list!;
  });
}

/** Renames, re-describes or changes the kind of a list (owner only). */
export async function updateShopList(
  userId: string,
  ref: string,
  patch: { name?: string; description?: string | null; kind?: ShopListKind },
): Promise<ShopList> {
  const { list } = await requireShopList(userId, ref);
  requireOwner(userId, list);
  const name = patch.name?.trim();
  if (name && name.toLowerCase() !== list.name.toLowerCase()) {
    const clash = await db
      .select({ id: shopLists.id })
      .from(shopLists)
      .where(and(eq(shopLists.ownerUserId, userId), sql`lower(${shopLists.name}) = ${name.toLowerCase()}`));
    if (clash.length) throw new ShopListError(`You already have a list called "${name}".`);
  }
  const [row] = await db
    .update(shopLists)
    .set({
      name: name || list.name,
      description: patch.description === undefined ? list.description : patch.description?.trim() || null,
      kind: patch.kind ?? list.kind,
      updatedAt: new Date(),
    })
    .where(eq(shopLists.id, list.id))
    .returning();
  return row!;
}

/** Deletes a list with all its items and memberships (owner only). Returns its name and item count. */
export async function deleteShopList(userId: string, ref: string): Promise<{ name: string; items: number }> {
  const { list } = await requireShopList(userId, ref);
  requireOwner(userId, list);
  const [counted] = await db.select({ n: count() }).from(shopListItems).where(eq(shopListItems.listId, list.id));
  await db.delete(shopLists).where(eq(shopLists.id, list.id));
  return { name: list.name, items: counted?.n ?? 0 };
}

/** Makes a list (own or shared) the user's default. */
export async function setDefaultShopList(userId: string, ref: string): Promise<ShopList> {
  const { list } = await requireShopList(userId, ref);
  await db.transaction(async tx => {
    await tx.update(shopListMembers).set({ isDefault: false }).where(eq(shopListMembers.userId, userId));
    await tx
      .update(shopListMembers)
      .set({ isDefault: true })
      .where(and(eq(shopListMembers.listId, list.id), eq(shopListMembers.userId, userId)));
  });
  return list;
}

/** Adds an existing my-hub user (by email) as a member (owner only). */
export async function shareShopList(
  userId: string,
  ref: string,
  email: string,
): Promise<{ list: ShopList; person: Person }> {
  const { list } = await requireShopList(userId, ref);
  requireOwner(userId, list);
  const [person] = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`);
  if (!person) {
    throw new ShopListError(`${email} has no my-hub account. Invite them from the Hub first, then share again.`);
  }
  if (person.id === userId) throw new ShopListError('That is you; you are already on the list.');
  await db.insert(shopListMembers).values({ listId: list.id, userId: person.id }).onConflictDoNothing();
  return { list, person: { email: person.email, name: person.name } };
}

/** Removes a member from a list (owner only; the owner can't remove themselves). */
export async function unshareShopList(
  userId: string,
  ref: string,
  email: string,
): Promise<{ list: ShopList; removed: boolean }> {
  const { list } = await requireShopList(userId, ref);
  requireOwner(userId, list);
  const [person] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`);
  if (!person || person.id === userId) return { list, removed: false };
  const rows = await db
    .delete(shopListMembers)
    .where(and(eq(shopListMembers.listId, list.id), eq(shopListMembers.userId, person.id)))
    .returning();
  return { list, removed: rows.length > 0 };
}

/** Leaves someone else's list. The owner deletes instead. */
export async function leaveShopList(userId: string, ref: string): Promise<ShopList> {
  const { list } = await requireShopList(userId, ref);
  if (list.ownerUserId === userId)
    throw new ShopListError(`You own ${shopListLabel(list)}; delete it instead of leaving.`);
  await db.delete(shopListMembers).where(and(eq(shopListMembers.listId, list.id), eq(shopListMembers.userId, userId)));
  return list;
}

/**
 * "Delete all my data": deletes the lists the user owns (items and memberships go with them), the user's
 * memberships of other lists, and nulls the user out as adder / checker on items of lists they don't own.
 */
export async function deleteAllUserShopListData(userId: string): Promise<number> {
  return db.transaction(async tx => {
    const owned = await tx.delete(shopLists).where(eq(shopLists.ownerUserId, userId)).returning({ id: shopLists.id });
    await tx.delete(shopListMembers).where(eq(shopListMembers.userId, userId));
    await tx.update(shopListItems).set({ addedByUserId: null }).where(eq(shopListItems.addedByUserId, userId));
    await tx.update(shopListItems).set({ checkedByUserId: null }).where(eq(shopListItems.checkedByUserId, userId));
    return owned.length;
  });
}
