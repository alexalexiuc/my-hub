import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  API_KEY_BAD_TRIES_PER_MINUTE,
  API_KEY_LIMIT_PER_MINUTE,
  API_KEY_MAX_STRIKES,
  ApiKeyScopes,
} from '@my-hub/shared/constants';
import { authenticateApiKey } from './api-key-auth';
import { RouteHttpError } from './route-error';

const services = vi.hoisted(() => ({ findApiKey: vi.fn(), blockApiKey: vi.fn(), markApiKeyUsed: vi.fn() }));
vi.mock('@my-hub/shared/services', () => services);

const SCOPE = ApiKeyScopes.BankPayments;
const user = { id: 'user-1' };
let n = 0;
let apiKey: { id: string; scope: string; blockedAt: Date | null };

const call = (headers: Record<string, string> = { authorization: 'Bearer mhk_good' }) =>
  authenticateApiKey(new Request('https://hub.local/api/external/x', { method: 'POST', headers }), SCOPE).then(
    () => 200,
    (err: unknown) => {
      if (!(err instanceof RouteHttpError)) throw err;
      return err.status;
    },
  );
const times = async (count: number, headers?: Record<string, string>) => {
  let last = 0;
  for (let i = 0; i < count; i++) last = await call(headers);
  return last;
};

describe('authenticateApiKey', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T10:00:00Z').getTime() + n * 3_600_000);
    apiKey = { id: `key-${n++}`, scope: SCOPE, blockedAt: null };
    for (const fn of Object.values(services)) fn.mockReset();
    services.findApiKey.mockImplementation(async key => (key === 'mhk_good' ? { apiKey, user } : null));
  });

  it('gives the key owner', async () => {
    const req = new Request('https://hub.local/', { headers: { authorization: 'Bearer mhk_good' } });
    expect(await authenticateApiKey(req, SCOPE)).toEqual({ user, apiKeyId: apiKey.id });
    expect(services.markApiKeyUsed).toHaveBeenCalledWith(apiKey.id);
  });

  it('refuses a missing or unknown key, then slows that address down', async () => {
    const bad = { authorization: 'Bearer mhk_bad', 'cf-connecting-ip': `10.0.0.${n}` };
    expect(await call({})).toBe(401);
    expect(await times(API_KEY_BAD_TRIES_PER_MINUTE, bad)).toBe(401);
    expect(await call(bad)).toBe(429);
    // A good key from the same address still works.
    expect(await call({ ...bad, authorization: 'Bearer mhk_good' })).toBe(200);
    expect(services.blockApiKey).not.toHaveBeenCalled();
  });

  it('refuses a key made for something else', async () => {
    apiKey.scope = ApiKeyScopes.Measurements;
    expect(await call()).toBe(403);
  });

  it('refuses a blocked key', async () => {
    apiKey.blockedAt = new Date();
    expect(await call()).toBe(403);
  });

  it('answers 429 over the limit, and blocks after several minutes in a row', async () => {
    for (let minute = 1; minute <= API_KEY_MAX_STRIKES; minute++) {
      expect(services.blockApiKey).not.toHaveBeenCalled();
      expect(await times(API_KEY_LIMIT_PER_MINUTE)).toBe(200);
      expect(await call()).toBe(429);
      vi.advanceTimersByTime(60_000);
    }
    expect(services.blockApiKey).toHaveBeenCalledExactlyOnceWith(apiKey.id);
  });
});
