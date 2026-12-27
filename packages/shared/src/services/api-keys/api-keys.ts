/**
 * Keys for scripts and phones (`/api/external`)
 * - createApiKey(userId, { name, scope }) — makes a key; the only time its text is known
 * - getApiKeys(userId) — the user's keys, without their hashes
 * - deleteApiKey / unblockApiKey(userId, id) — the owner's own keys only
 * - findApiKey(key) — the key and its user, by the text a request sent; null when unknown or the user is not active
 * - markApiKeyUsed(id), blockApiKey(id) — kept by the request check
 * - deleteAllUserApiKeys(userId) — bulk delete
 * Types: ApiKeySummary
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, count, eq, isNull, lt, or } from 'drizzle-orm';
import { db } from '../../db/client';
import { apiKeys } from '../../db/schema/api-keys';
import { users } from '../../db/schema/users';
import { API_KEY_PREFIX, MAX_API_KEYS, type ApiKeyScope } from '../../constants/api-keys';
import { addMinutes, UserInputError } from '../../utils';
import type { ApiKey, User } from '../../types';

export type ApiKeySummary = Omit<ApiKey, 'keyHash' | 'userId'>;

const summary = {
  id: apiKeys.id,
  name: apiKeys.name,
  scope: apiKeys.scope,
  keyPrefix: apiKeys.keyPrefix,
  lastUsedAt: apiKeys.lastUsedAt,
  blockedAt: apiKeys.blockedAt,
  createdAt: apiKeys.createdAt,
};

// A plain hash is enough: the key is 256 random bits, not a password somebody chose.
const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** Makes a key for one kind of request. The returned `key` is not stored and can't be shown again. */
export async function createApiKey(
  userId: string,
  { name, scope }: { name: string; scope: ApiKeyScope },
): Promise<{ key: string; apiKey: ApiKeySummary }> {
  const [existing] = await db.select({ n: count() }).from(apiKeys).where(eq(apiKeys.userId, userId));
  if ((existing?.n ?? 0) >= MAX_API_KEYS) throw new UserInputError(`You can have at most ${MAX_API_KEYS} API keys`);
  const key = API_KEY_PREFIX + randomBytes(32).toString('base64url');
  const [apiKey] = await db
    .insert(apiKeys)
    .values({ userId, name, scope, keyHash: hashKey(key), keyPrefix: key.slice(0, API_KEY_PREFIX.length + 4) })
    .returning(summary);
  if (!apiKey) throw new Error('Insert did not return a row');
  return { key, apiKey };
}

/** The user's keys, oldest first. */
export async function getApiKeys(userId: string): Promise<ApiKeySummary[]> {
  return db.select(summary).from(apiKeys).where(eq(apiKeys.userId, userId)).orderBy(asc(apiKeys.createdAt));
}

const own = (userId: string, id: string) => and(eq(apiKeys.id, id), eq(apiKeys.userId, userId));

/** Deletes one of the user's keys; it stops working at once. */
export async function deleteApiKey(userId: string, id: string): Promise<void> {
  const rows = await db.delete(apiKeys).where(own(userId, id)).returning({ id: apiKeys.id });
  if (rows.length === 0) throw new UserInputError('API key not found');
}

/** Lets a key that was blocked for too many requests work again. */
export async function unblockApiKey(userId: string, id: string): Promise<void> {
  const rows = await db.update(apiKeys).set({ blockedAt: null }).where(own(userId, id)).returning({ id: apiKeys.id });
  if (rows.length === 0) throw new UserInputError('API key not found');
}

/** The key a request sent, with its user. Null when there is no such key or the user is deactivated. */
export async function findApiKey(key: string): Promise<{ apiKey: ApiKey; user: User } | null> {
  if (!key.startsWith(API_KEY_PREFIX)) return null;
  const [row] = await db
    .select({ apiKey: apiKeys, user: users })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(and(eq(apiKeys.keyHash, hashKey(key)), eq(users.active, true)));
  return row ?? null;
}

/** Notes that a key was used, at most once a minute. */
export async function markApiKeyUsed(id: string): Promise<void> {
  const now = new Date();
  await db
    .update(apiKeys)
    .set({ lastUsedAt: now })
    .where(and(eq(apiKeys.id, id), or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, addMinutes(now, -1)))));
}

/** Stops a key until its owner unblocks it. */
export async function blockApiKey(id: string): Promise<void> {
  await db.update(apiKeys).set({ blockedAt: new Date() }).where(eq(apiKeys.id, id));
}

/** Deletes all the user's keys. */
export async function deleteAllUserApiKeys(userId: string): Promise<number> {
  const rows = await db.delete(apiKeys).where(eq(apiKeys.userId, userId)).returning({ id: apiKeys.id });
  return rows.length;
}
