import { z } from 'zod';
import { route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, getReceiptThumb } from '@/lib/receipt-scan';

export const runtime = 'nodejs';

export const GET = route({ params: z.object({ id: z.uuid() }) })(async ({ user, params }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await getReceiptThumb(user.id, params.id);
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  return new Response(new Uint8Array(reply.data), {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' },
  });
});
