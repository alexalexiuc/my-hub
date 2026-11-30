import { timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { created, route, routeHttpError } from '@/lib/api/route';
import { findUserById, getCalorieProfile, logMeasurementsBatch } from '@my-hub/shared/services';
import { measurementTypeKeys } from '@my-hub/shared/constants';
import { arrayfy, currentDateString } from '@my-hub/shared/utils';
import { pastOrTodayDateSchema } from '@/lib/schemas/common';

const itemSchema = z.object({
  typeKey: z.enum(measurementTypeKeys),
  value: z.number(),
  /** Defaults to the user's own today — a UTC date put a 21:00 weigh-in in New York on tomorrow. */
  date: pastOrTodayDateSchema.optional(),
  notes: z.string().optional(),
});

const paramsSchema = z.object({
  userId: z.string(),
});

const bodySchema = z.union([
  itemSchema,
  z.array(itemSchema).min(1, { message: 'At least one measurement is required' }),
]);

export const POST = route({ public: true, params: paramsSchema, body: bodySchema })(async ({ req, params, body }) => {
  const { userId } = params;

  // Extract Bearer token
  const authHeader = req.headers.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    routeHttpError(401, { error: 'Missing Authorization header' });
  }

  // Look up the calorie profile to retrieve the stored automation key
  const profile = await getCalorieProfile(userId);
  if (!profile || !profile.automationApiKey) {
    routeHttpError(401, { error: 'Unauthorized' });
  }

  // Constant-time comparison to prevent timing attacks
  const storedBuf = Buffer.from(profile.automationApiKey, 'utf8');
  const providedBuf = Buffer.from(token, 'utf8');
  const keysMatch = storedBuf.length === providedBuf.length && timingSafeEqual(storedBuf, providedBuf);
  if (!keysMatch) {
    routeHttpError(401, { error: 'Unauthorized' });
  }

  // A public route has no session user, so the timezone is a lookup — made only when an entry needs it.
  const entries = arrayfy(body);
  const today = entries.some(e => !e.date) ? currentDateString((await findUserById(userId))?.timezone) : '';
  const items = entries.map(item => ({ ...item, date: item.date ?? today }));
  const measurements = await logMeasurementsBatch(userId, items, 'automation');

  return created({ measurements });
});
