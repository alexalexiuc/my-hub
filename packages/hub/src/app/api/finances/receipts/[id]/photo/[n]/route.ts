import { z } from 'zod';
import { route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, getReceiptPhoto } from '@/lib/receipt-scan';
import { RECEIPT_MAX_PHOTOS } from '@my-hub/shared/constants';

export const runtime = 'nodejs';

export const GET = route({
  params: z.object({ id: z.uuid(), n: z.coerce.number().int().min(1).max(RECEIPT_MAX_PHOTOS) }),
})(async ({ user, params }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await getReceiptPhoto(user.id, params.id, params.n);
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  return new Response(new Uint8Array(reply.data), {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' },
  });
});
