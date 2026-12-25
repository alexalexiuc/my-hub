import { RECEIPT_PHOTO_MAX_BYTES } from '@my-hub/shared/constants';
import { routeHttpError } from './route';

/** The `photo` field of an upload form. */
export async function readReceiptPhoto(req: Request): Promise<Buffer> {
  // Checked before the body is read into memory; the form adds a little around the photo.
  if (Number(req.headers.get('content-length') ?? 0) > RECEIPT_PHOTO_MAX_BYTES + 10_000) {
    routeHttpError(413, { error: 'The photo is too large' });
  }
  const photo = (await req.formData()).get('photo');
  if (!(photo instanceof File) || photo.size === 0) routeHttpError(400, { error: 'photo is required' });
  if (photo.size > RECEIPT_PHOTO_MAX_BYTES) routeHttpError(413, { error: 'The photo is too large' });
  return Buffer.from(await photo.arrayBuffer());
}
