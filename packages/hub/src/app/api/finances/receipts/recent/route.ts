import { route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, getRecentReceiptScans } from '@/lib/receipt-scan';

export const runtime = 'nodejs';

/** The user's latest scans, newest first. */
export const GET = route(async ({ user }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await getRecentReceiptScans(user.id);
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  return reply.data;
});
