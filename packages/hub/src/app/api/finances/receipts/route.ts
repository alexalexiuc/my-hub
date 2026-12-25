import { created, route, routeHttpError } from '@/lib/api/route';
import { canScanReceipts, startReceiptScan } from '@/lib/receipt-scan';
import { RECEIPT_PHOTO_MAX_BYTES } from '@my-hub/shared/constants';

export const runtime = 'nodejs';

/** Whether to show the scan button. */
export const GET = route(async ({ user }) => ({ enabled: await canScanReceipts(user.id) }));

export const POST = route(async ({ req, user }) => {
  if (!(await canScanReceipts(user.id))) routeHttpError(403, { error: 'Receipt scanning is not available' });
  // Checked before the body is read into memory; the form adds a little around the photo.
  if (Number(req.headers.get('content-length') ?? 0) > RECEIPT_PHOTO_MAX_BYTES + 10_000) {
    routeHttpError(413, { error: 'The photo is too large' });
  }
  const photo = (await req.formData()).get('photo');
  if (!(photo instanceof File) || photo.size === 0) routeHttpError(400, { error: 'photo is required' });
  if (photo.size > RECEIPT_PHOTO_MAX_BYTES) routeHttpError(413, { error: 'The photo is too large' });

  const reply = await startReceiptScan(user.id, Buffer.from(await photo.arrayBuffer()));
  if (!reply.ok) routeHttpError(reply.status, { error: reply.error });
  return created(reply.data);
});
