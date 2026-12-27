import type { ApiKeyScope } from '@my-hub/shared/constants';
export interface UserProfile {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  emailVerified: boolean;
}

/** An API key as listed; the key itself is only known when it is made. */
export type ApiKeyInfo = {
  id: string;
  name: string;
  scope: ApiKeyScope;
  keyPrefix: string;
  lastUsedAt: string | null;
  blockedAt: string | null;
};
