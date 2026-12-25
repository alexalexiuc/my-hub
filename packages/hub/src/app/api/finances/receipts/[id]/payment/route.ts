import { z } from 'zod';
import { getReceiptPaymentOptions, setReceiptPayment } from '@my-hub/shared/services';
import { route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts } from '@/lib/receipt-scan';

export const runtime = 'nodejs';

const params = z.object({ id: z.uuid() });

/** Payments the user can choose from. */
export const GET = route({ params })(async ({ user, params: { id } }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  return { payments: await getReceiptPaymentOptions(user.id, id) };
});

/** Links the receipt to a payment, or removes the link (`null`). */
export const PUT = route({ params, body: z.object({ transactionId: z.number().int().positive().nullable() }) })(async ({
  user,
  params: { id },
  body,
}) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  return { payment: await setReceiptPayment(user.id, id, body.transactionId) };
});
