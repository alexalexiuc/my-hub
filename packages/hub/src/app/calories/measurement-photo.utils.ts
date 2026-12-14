import type { MeasurementWithType } from '@my-hub/shared/services';

/** Longest side of a stored measurement photo, in pixels. */
export const MEASUREMENT_PHOTO_MAX_SIDE = 1600;
const JPEG_QUALITY = 0.85;

/** Target size that fits `width` x `height` inside `maxSide`, never upscaling. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Re-encodes a picked photo as a JPEG at most MEASUREMENT_PHOTO_MAX_SIDE px on its longest side. A phone photo goes
 * from several MB to a few hundred KB, the EXIF rotation is applied to the pixels, and the metadata (GPS location,
 * camera) is dropped, since only the pixels are redrawn.
 */
export async function downscalePhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error("This browser can't read that image. Try a JPEG or PNG.");
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height, MEASUREMENT_PHOTO_MAX_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare the photo');
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('Could not prepare the photo');
    return blob;
  } finally {
    bitmap.close();
  }
}

/** URL of a measurement's photo; the stored path is in the query so a replaced photo is never served from cache. */
export function measurementPhotoUrl(m: Pick<MeasurementWithType, 'id' | 'photoPath'>): string | null {
  return m.photoPath ? `/api/calories/measurements/${m.id}/photo?v=${encodeURIComponent(m.photoPath)}` : null;
}
