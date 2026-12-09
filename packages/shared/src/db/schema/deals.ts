import { pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './users';

/**
 * Discount programs (perks) a user follows: a bank card, a club, an employer… Program ids come from the deals
 * export's `perks.json`; my-hub keeps no list of them. Only offers of followed programs are shown to the user.
 */
export const dealsPerkMemberships = pgTable(
  'deals_perk_memberships',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    programId: text('program_id').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [primaryKey({ columns: [table.userId, table.programId] })],
);
