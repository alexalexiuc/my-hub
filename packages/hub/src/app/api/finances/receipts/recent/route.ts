import { z } from 'zod';
import { route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, getRecentReceiptScans } from '@/lib/receipt-scan';
import { withPayments } from '@/lib/receipt-payments';

export const runtime = 'nodejs';

/** One page of the user's scans, newest first. */
export const GET = route({ query: z.object({ before: z.iso.datetime().optional() }) })(async ({ user, query }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await getRecentReceiptScans(user.id, query.before);
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  return { ...reply.data, scans: await withPayments(user.id, reply.data.scans) };
});
