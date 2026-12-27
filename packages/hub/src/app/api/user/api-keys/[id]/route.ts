import { z } from 'zod';
import { deleteApiKey, unblockApiKey } from '@my-hub/shared/services';
import { noContent, route } from '@/lib/api/route';

const params = z.object({ id: z.uuid() });

/** Unblocks a key that was stopped for too many requests. */
export const PATCH = route({ params, body: z.object({ blocked: z.literal(false) }) })(async ({ user, params }) => {
  await unblockApiKey(user.id, params.id);
  return noContent();
});

export const DELETE = route({ params })(async ({ user, params }) => {
  await deleteApiKey(user.id, params.id);
  return noContent();
});
