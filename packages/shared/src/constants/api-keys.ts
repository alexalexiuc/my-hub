/** What a key may do. A key has exactly one, so a leaked key can do one thing; none of them can read data back. */
export const ApiKeyScopes = {
  BankPayments: 'finances:bank-payments',
  Measurements: 'calories:measurements',
} as const;
export type ApiKeyScope = (typeof ApiKeyScopes)[keyof typeof ApiKeyScopes];

/** What the user picks from when making a key, and the request it is for. */
export const API_KEY_SCOPE_INFO: Record<ApiKeyScope, { label: string; path: string }> = {
  [ApiKeyScopes.BankPayments]: { label: 'Add bank payments', path: '/api/external/finances/bank-payments' },
  [ApiKeyScopes.Measurements]: { label: 'Add body measurements', path: '/api/external/calories/measurements' },
};

export const API_KEY_PREFIX = 'mhk_';
export const MAX_API_KEYS = 20;
export const API_KEY_NAME_MAX = 60;

/** Requests a key may make per minute; more are answered with 429. */
export const API_KEY_LIMIT_PER_MINUTE = 30;
/** Going over the limit in this many minutes in a row blocks the key. */
export const API_KEY_MAX_STRIKES = 3;
/** Requests with a wrong key from one address per minute, before they too get a 429. */
export const API_KEY_BAD_TRIES_PER_MINUTE = 10;
