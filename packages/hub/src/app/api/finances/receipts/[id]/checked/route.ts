import { z } from 'zod';
import { route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, confirmReceipt } from '@/lib/receipt-scan';
import { withPayments } from '@/lib/receipt-payments';

export const runtime = 'nodejs';

/** The user looked at a doubtful receipt and says it is right. */
export const POST = route({ params: z.object({ id: z.uuid() }) })(async ({ user, params }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  const reply = await confirmReceipt(user.id, params.id);
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  const [scan] = await withPayments(user.id, [reply.data]);
  return scan ?? reply.data;
});
