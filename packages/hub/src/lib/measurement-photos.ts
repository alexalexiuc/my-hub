import 'server-only';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { MEASUREMENT_PHOTO_MIME_EXTENSIONS, type MeasurementPhotoMime } from '@my-hub/shared/constants';
import { hubEnvConfig } from '@/config/env';

/** Resolves a stored relative path inside the photos root; refuses anything that would escape it. */
function resolvePhotoPath(relativePath: string): string {
  const root = path.resolve(hubEnvConfig.MEASUREMENT_PHOTOS_ROOT);
  const absolute = path.resolve(root, relativePath);
  if (!absolute.startsWith(root + path.sep)) throw new Error('Photo path escapes the photos root');
  return absolute;
}

/** Writes a photo for `userId` under a fresh name and returns its path relative to the photos root. */
export async function saveMeasurementPhoto(userId: string, mime: MeasurementPhotoMime, data: Buffer): Promise<string> {
  const relativePath = path.join(userId, `${randomUUID()}.${MEASUREMENT_PHOTO_MIME_EXTENSIONS[mime]}`);
  const absolute = resolvePhotoPath(relativePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, data);
  return relativePath;
}

export function readMeasurementPhoto(relativePath: string): Promise<Buffer> {
  return readFile(resolvePhotoPath(relativePath));
}

/** Deletes one stored photo; a file that is already gone is not an error. */
export async function removeMeasurementPhoto(relativePath: string | null | undefined): Promise<void> {
  if (!relativePath) return;
  await rm(resolvePhotoPath(relativePath), { force: true });
}

/** Deletes every photo of a user (account wipe). */
export async function removeAllUserMeasurementPhotos(userId: string): Promise<void> {
  await rm(resolvePhotoPath(userId), { recursive: true, force: true });
}
