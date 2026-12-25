import { created, route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, startReceiptScan } from '@/lib/receipt-scan';
import { readReceiptPhoto } from '@/lib/api/receipt-photo';

export const runtime = 'nodejs';

/** Whether to show the scan button. */
export const GET = route(async ({ user }) => ({ enabled: await canScanReceipts(user.id) }));

export const POST = route(async ({ req, user }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await startReceiptScan(user.id, await readReceiptPhoto(req));
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  return created(reply.data);
});
