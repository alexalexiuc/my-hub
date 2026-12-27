import { z } from 'zod';
import { ApiKeyScopes, MeasurementEntrySources, measurementTypeKeys } from '@my-hub/shared/constants';
import { logMeasurementsBatch } from '@my-hub/shared/services';
import { arrayfy, currentDateString } from '@my-hub/shared/utils';
import { created, route } from '@/lib/api/route';
import { pastOrTodayDateSchema } from '@/lib/schemas/common';

const itemSchema = z.object({
  typeKey: z.enum(measurementTypeKeys),
  value: z.number(),
  /** Defaults to the user's own today — a UTC date put a 21:00 weigh-in in New York on tomorrow. */
  date: pastOrTodayDateSchema.optional(),
  notes: z.string().max(500).optional(),
});

/** Adds one body measurement or a list of them. */
export const POST = route({
  apiKey: ApiKeyScopes.Measurements,
  body: z.union([itemSchema, z.array(itemSchema).min(1).max(50)]),
})(async ({ user, body }) => {
  const today = currentDateString(user.timezone);
  const items = arrayfy(body).map(item => ({ ...item, date: item.date ?? today }));
  const rows = await logMeasurementsBatch(user.id, items, MeasurementEntrySources.api);
  return created({ added: rows.length });
});
