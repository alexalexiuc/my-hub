import { after } from 'next/server';
import { z } from 'zod';
import { created, route, routeHttpError } from '@/lib/api/route';
import { readReceiptPhoto } from '@/lib/api/receipt-photo';
import { canScanReceipts, retakeReceipt } from '@/lib/receipt-scan';
import { matchWhenRead } from '@/lib/receipt-payments';

export const runtime = 'nodejs';

/** A better photo in the place of the old one(s); the receipt is then read again. */
export const POST = route({ params: z.object({ id: z.uuid() }) })(async ({ req, user, params }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await retakeReceipt(user.id, params.id, await readReceiptPhoto(req));
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  after(() => matchWhenRead(user.id, params.id));
  return created(reply.data);
});
