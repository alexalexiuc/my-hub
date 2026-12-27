import {
  API_KEY_BAD_TRIES_PER_MINUTE,
  API_KEY_LIMIT_PER_MINUTE,
  API_KEY_MAX_STRIKES,
  type ApiKeyScope,
} from '@my-hub/shared/constants';
import { blockApiKey, findApiKey, markApiKeyUsed } from '@my-hub/shared/services';
import type { User } from '@my-hub/shared/types';
import { createRateLimiter, logger } from '@my-hub/shared/utils';
import { RouteHttpError } from './route-error';

const MINUTE_MS = 60_000;
// Counted in memory: there is one Hub process, and a restart only gives a caller a fresh minute.
const requests = createRateLimiter({ limit: API_KEY_LIMIT_PER_MINUTE, windowMs: MINUTE_MS });
const badTries = createRateLimiter({ limit: API_KEY_BAD_TRIES_PER_MINUTE, windowMs: MINUTE_MS });

const tooMany = (retryAfter: number, logged: boolean) =>
  new RouteHttpError(429, { error: 'Too many requests' }, { headers: { 'Retry-After': String(retryAfter) }, logged });

/** Cloudflare sets this itself; `x-forwarded-for` may start with whatever the caller sent. */
const callerAddress = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'unknown';

/**
 * The user behind a request to `/api/external`, from its `Authorization: Bearer <key>` header.
 *
 * Only a valid key can get itself blocked, so nobody else can lock the owner out. Wrong keys are limited by address.
 * @throws RouteHttpError 401 (missing or unknown key), 403 (blocked, or made for something else), 429 (too many requests)
 */
export async function authenticateApiKey(req: Request, scope: ApiKeyScope): Promise<{ user: User; apiKeyId: string }> {
  const [, key] = /^Bearer (\S{1,200})$/.exec(req.headers.get('authorization') ?? '') ?? [];
  const found = key ? await findApiKey(key) : null;
  if (!found) {
    const tries = badTries.hit(callerAddress(req));
    if (!tries.allowed) throw tooMany(tries.retryAfter, tries.firstOver);
    throw new RouteHttpError(401, { error: 'Unauthorized' });
  }

  const { apiKey, user } = found;
  if (apiKey.blockedAt) {
    throw new RouteHttpError(
      403,
      { error: 'This API key is blocked after too many requests. Unblock it on the Profile page.' },
      { logged: false },
    );
  }
  const use = requests.hit(apiKey.id);
  if (!use.allowed) {
    if (use.firstOver && use.strikes >= API_KEY_MAX_STRIKES) {
      await blockApiKey(apiKey.id);
      requests.reset(apiKey.id); // so it starts clean once unblocked
      logger.warn(`[api-key] ${apiKey.id} blocked: over the limit ${use.strikes} minutes in a row`);
    }
    throw tooMany(use.retryAfter, use.firstOver);
  }
  if (apiKey.scope !== scope) throw new RouteHttpError(403, { error: 'This API key is for something else' });
  await markApiKeyUsed(apiKey.id);
  return { user, apiKeyId: apiKey.id };
}
