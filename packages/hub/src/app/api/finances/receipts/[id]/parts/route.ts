import { after } from 'next/server';
import { z } from 'zod';
import { created, route, routeHttpError } from '@/lib/api/route';
import { readReceiptPhoto } from '@/lib/api/receipt-photo';
import { addReceiptPart, canScanReceipts } from '@/lib/receipt-scan';
import { matchWhenRead } from '@/lib/receipt-payments';

export const runtime = 'nodejs';

/** Another photo of the same long receipt; the receipt is then read again from all its photos. */
export const POST = route({ params: z.object({ id: z.uuid() }) })(async ({ req, user, params }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await addReceiptPart(user.id, params.id, await readReceiptPhoto(req));
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  after(() => matchWhenRead(user.id, params.id));
  return created(reply.data);
});
