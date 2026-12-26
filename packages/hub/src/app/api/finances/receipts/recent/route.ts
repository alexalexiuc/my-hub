import { z } from 'zod';
import { ReceiptFilterStates } from '@my-hub/shared/constants';
import { route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, findReceiptScans, getRecentReceiptScans } from '@/lib/receipt-scan';
import { withPayments } from '@/lib/receipt-payments';
import { isoDateSchema } from '@/lib/schemas/common';

export const runtime = 'nodejs';

const query = z.object({
  /** `scannedAt` of the last scan already shown. */
  before: z.iso.datetime().optional(),
  search: z.string().trim().max(100).optional(),
  state: z.enum(ReceiptFilterStates).optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  /** With a filter, instead of `before`: `next` of the page before. */
  offset: z.coerce.number().int().min(0).optional(),
});

/** One page of the user's scans, newest first; with a filter only the ones that are read and fit it. */
export const GET = route({ query })(async ({ user, query: { before, offset, ...filters } }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  if (Object.values(filters).some(Boolean)) {
    const found = await findReceiptScans(user.id, filters, offset);
    return { ...found, scans: await withPayments(user.id, found.scans) };
  }
  const reply = await getRecentReceiptScans(user.id, before);
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  return { ...reply.data, scans: await withPayments(user.id, reply.data.scans) };
});
