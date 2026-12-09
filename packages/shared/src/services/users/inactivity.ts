import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { users } from '../../db/schema/users';
import { apiRequestLogs } from '../../db/schema/api-request-logs';
import { INACTIVE_USER_DEACTIVATION_MONTHS } from '../../constants/auth';

export interface InactiveUser {
  id: string;
  email: string;
  /** Latest of: account creation, reactivation, last Hub/MCP request. */
  lastActivityAt: Date;
}

/**
 * Active users with no activity for `months`: no Hub or MCP request logged, and the account was neither created nor
 * reactivated in that window. Request logs are kept for 3 months (db-log-cleanup), so `months` must not exceed that.
 */
export async function findInactiveUsers(months = INACTIVE_USER_DEACTIVATION_MONTHS): Promise<InactiveUser[]> {
  const lastLog = db
    .select({ userId: apiRequestLogs.userId, at: sql<Date>`max(${apiRequestLogs.createdAt})`.as('at') })
    .from(apiRequestLogs)
    .groupBy(apiRequestLogs.userId)
    .as('last_log');
  const lastActivity = sql<Date>`greatest(${users.createdAt}, ${users.reactivatedAt}, ${lastLog.at}::timestamp)`;

  const rows = await db
    .select({ id: users.id, email: users.email, lastActivityAt: lastActivity })
    .from(users)
    .leftJoin(lastLog, eq(lastLog.userId, users.id))
    .where(and(eq(users.active, true), sql`${lastActivity} < now() - make_interval(months => ${months})`));
  return rows.map(r => ({ ...r, lastActivityAt: new Date(r.lastActivityAt) }));
}

/** Turns a user's account off (data kept). Returns false when it was already off. */
export async function deactivateUser(userId: string): Promise<boolean> {
  const now = new Date();
  const rows = await db
    .update(users)
    .set({ active: false, deactivatedAt: now, updatedAt: now })
    .where(and(eq(users.id, userId), eq(users.active, true)))
    .returning({ id: users.id });
  return rows.length > 0;
}

/**
 * Turns a deactivated account back on. The reactivation counts as activity, so the inactivity job leaves the user
 * alone for another full period. Returns false when no inactive user has this email.
 */
export async function reactivateUserByEmail(email: string): Promise<boolean> {
  const now = new Date();
  const rows = await db
    .update(users)
    .set({ active: true, deactivatedAt: null, reactivatedAt: now, updatedAt: now })
    .where(and(eq(users.email, email.trim().toLowerCase()), eq(users.active, false)))
    .returning({ id: users.id });
  return rows.length > 0;
}
