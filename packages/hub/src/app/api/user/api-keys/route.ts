import { z } from 'zod';
import { API_KEY_NAME_MAX, ApiKeyScopes } from '@my-hub/shared/constants';
import { createApiKey, getApiKeys } from '@my-hub/shared/services';
import { created, route } from '@/lib/api/route';

export const GET = route(async ({ user }) => ({ keys: await getApiKeys(user.id) }));

/** Makes a key. The answer is the only time its text can be seen. */
export const POST = route({
  body: z.object({ name: z.string().trim().min(1).max(API_KEY_NAME_MAX), scope: z.enum(ApiKeyScopes) }),
})(async ({ user, body }) => created(await createApiKey(user.id, body)));
