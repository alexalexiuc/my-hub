import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { ShopListKind } from '../../constants/shopping-lists';
import { users } from './users';

// ---------------------------------------------------------------------------
// Shopping lists. A list has one owner and any number of members (the owner is a member too); every member can
// read and edit items. Each user has at most one default list, where items go when no list is named.
// ---------------------------------------------------------------------------

export const shopLists = pgTable(
  'shopping_lists',
  {
    id: serial('id').primaryKey(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** What goes on this list, in plain words; Claude routes new items by it. */
    description: text('description'),
    kind: text('kind').$type<ShopListKind>().notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    uniqueIndex('uniq_shopping_lists_owner_name').on(table.ownerUserId, sql`lower(${table.name})`),
    index('idx_shopping_lists_owner_user_id').on(table.ownerUserId),
  ],
);

export const shopListMembers = pgTable(
  'shopping_list_members',
  {
    listId: integer('list_id')
      .notNull()
      .references(() => shopLists.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** This member's default list (per member, so a shared list can be one person's default and not another's). */
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [
    primaryKey({ columns: [table.listId, table.userId] }),
    index('idx_shopping_list_members_user_id').on(table.userId),
    uniqueIndex('uniq_shopping_list_members_one_default')
      .on(table.userId)
      .where(sql`${table.isDefault}`),
  ],
);

export const shopListItems = pgTable(
  'shopping_list_items',
  {
    id: serial('id').primaryKey(),
    listId: integer('list_id')
      .notNull()
      .references(() => shopLists.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    quantity: text('quantity'),
    note: text('note'),
    /** Deals product group id ("dairy", "household"…) for shop-aisle order and deal lookups; null = other. */
    productGroup: text('product_group'),
    /** Where the item came from, e.g. "weekly-menu:<id>", so that source can replace only its own items; null = by hand. */
    source: text('source'),
    addedByUserId: uuid('added_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    checkedAt: timestamp('checked_at'),
    checkedByUserId: uuid('checked_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    index('idx_shopping_list_items_list_id').on(table.listId),
    index('idx_shopping_list_items_source').on(table.source),
  ],
);
