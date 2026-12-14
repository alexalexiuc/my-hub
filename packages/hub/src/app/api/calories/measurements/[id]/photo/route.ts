import { NextResponse } from 'next/server';
import { z } from 'zod';
import { route, routeHttpError, noContent } from '@/lib/api/route';
import { clearMeasurementPhoto, getMeasurementById, setMeasurementPhoto } from '@my-hub/shared/services';
import {
  MEASUREMENT_PHOTO_MAX_MB,
  MEASUREMENT_PHOTO_MIME_EXTENSIONS,
  type MeasurementPhotoMime,
} from '@my-hub/shared/constants';
import { readMeasurementPhoto, removeMeasurementPhoto, saveMeasurementPhoto } from '@/lib/measurement-photos';

export const runtime = 'nodejs';

const ParamsSchema = z.object({ id: z.coerce.number().int().positive() });

function isPhotoMime(mime: string): mime is MeasurementPhotoMime {
  return Object.hasOwn(MEASUREMENT_PHOTO_MIME_EXTENSIONS, mime);
}

/** The photo itself, for <img src>. Private: only the owner's session can read it. */
export const GET = route({ params: ParamsSchema })(async ({ user, params }) => {
  const measurement = await getMeasurementById(params.id, user.id);
  if (!measurement?.photoPath) routeHttpError(404, { error: 'No photo' });
  const file = await readMeasurementPhoto(measurement.photoPath);
  return new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': measurement.photoMimeType ?? 'application/octet-stream',
      // The file name is a fresh UUID per upload, and the page asks for it with ?v=<path>, so it never changes.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

/** Attaches (or replaces) the photo: multipart form with a `photo` file. */
export const POST = route({ params: ParamsSchema })(async ({ req, user, params }) => {
  const form = await req.formData();
  const photo = form.get('photo');
  if (!(photo instanceof File)) routeHttpError(400, { error: 'photo is required' });
  if (!isPhotoMime(photo.type)) routeHttpError(400, { error: 'Photo must be a JPEG, PNG or WebP image' });
  if (photo.size > MEASUREMENT_PHOTO_MAX_MB * 1024 * 1024) {
    routeHttpError(400, { error: `Photo is larger than ${MEASUREMENT_PHOTO_MAX_MB} MB` });
  }

  const photoPath = await saveMeasurementPhoto(user.id, photo.type, Buffer.from(await photo.arrayBuffer()));
  const result = await setMeasurementPhoto(params.id, user.id, {
    photoPath,
    photoMimeType: photo.type,
    photoByteSize: photo.size,
  });
  if (!result) {
    await removeMeasurementPhoto(photoPath);
    routeHttpError(404, { error: 'Not found' });
  }
  await removeMeasurementPhoto(result.previousPhotoPath);
  return { measurement: result.measurement };
});

export const DELETE = route({ params: ParamsSchema })(async ({ user, params }) => {
  const removed = await clearMeasurementPhoto(params.id, user.id);
  if (removed === undefined) routeHttpError(404, { error: 'Not found' });
  await removeMeasurementPhoto(removed);
  return noContent();
});
