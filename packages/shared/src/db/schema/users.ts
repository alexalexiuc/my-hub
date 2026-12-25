import { pgTable, uuid, text, boolean, timestamp, integer } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name'),
  passwordHash: text('password_hash'),
  googleId: text('google_id'),
  active: boolean('active').notNull().default(true),
  country: text('country'), // ISO 3166-1 alpha-2, e.g. 'US', 'GB' — shared across services
  timezone: text('timezone'), // UTC offset string, e.g. '+2', '-5', '+5:30'
  /** May scan receipts in Finances. Each scan is read by an outside service, so it is off by default and set only in the database. */
  receiptScanEnabled: boolean('receipt_scan_enabled').notNull().default(false),
  emailVerified: boolean('email_verified').notNull().default(false),
  failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
  blockedAt: timestamp('blocked_at'),
  /** When the inactivity job turned `active` off (null while active). */
  deactivatedAt: timestamp('deactivated_at'),
  /** When an admin turned the account back on; counts as activity so the job leaves it alone for a while. */
  reactivatedAt: timestamp('reactivated_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
