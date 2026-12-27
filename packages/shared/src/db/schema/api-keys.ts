import { index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { ApiKeyScope } from '../../constants/api-keys';
import { users } from './users';

/** Keys for scripts and phones that call `/api/external`. Each key opens one kind of request only. */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    scope: text('scope').$type<ApiKeyScope>().notNull(),
    /** SHA-256 of the key; the key itself is shown once and never stored. */
    keyHash: text('key_hash').notNull(),
    /** The start of the key, to recognise it in the list. */
    keyPrefix: text('key_prefix').notNull(),
    lastUsedAt: timestamp('last_used_at'),
    /** Set after repeated rate limit violations; only the owner can lift it, in the Hub. */
    blockedAt: timestamp('blocked_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [uniqueIndex('uq_api_keys_hash').on(table.keyHash), index('idx_api_keys_user').on(table.userId)],
);
