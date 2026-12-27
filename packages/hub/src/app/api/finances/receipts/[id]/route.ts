import { z } from 'zod';
import { deleteReceipts } from '@my-hub/shared/services';
import { noContent, route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, discardReceiptScan, getReceiptScan } from '@/lib/receipt-scan';
import { withPayments } from '@/lib/receipt-payments';

export const runtime = 'nodejs';

export const GET = route({ params: z.object({ id: z.uuid() }) })(async ({ user, params }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await getReceiptScan(user.id, params.id);
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  const [scan] = await withPayments(user.id, [reply.data]);
  return scan ?? reply.data;
});

/** Discards a scan: its photos, and what Finances got from it. */
export const DELETE = route({ params: z.object({ id: z.uuid() }) })(async ({ user, params: { id } }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  // The reader first: once it has forgotten the scan, no list can store it again.
  const reply = await discardReceiptScan(user.id, id);
  // Not there any more: an earlier try may have failed halfway.
  if (!reply.ok && reply.status !== 404) routeHttpError(reply.status, { error: reply.error });
  await deleteReceipts(user.id, reply.ok ? reply.data.ids : [id]);
  return noContent();
});
