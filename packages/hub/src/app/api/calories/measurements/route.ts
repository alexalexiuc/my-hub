import { z } from 'zod';
import { route, created } from '@/lib/api/route';
import { getMeasurements, logMeasurement } from '@my-hub/shared/services';
import type { MeasurementTypeKey } from '@my-hub/shared/types';
import type { MeasurementEntrySource } from '@my-hub/shared/types';
import { MeasurementEntrySources, measurementTypeKeys } from '@my-hub/shared/constants';
import { isoDateSchema } from '@/lib/schemas/common';
import { userTodayStr } from '@my-hub/shared/utils';

const GetQuerySchema = z.object({
  type: z.enum(measurementTypeKeys).optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
  limit: z.coerce.number().int().positive().max(5000).default(100),
  entrySource: z.enum(MeasurementEntrySources).optional(),
});

const PostBodySchema = z.object({
  typeKey: z.enum(measurementTypeKeys),
  value: z.number(),
  date: isoDateSchema.optional(),
  /** The client's own today, the date an omitted `date` takes when the profile has no timezone. */
  localDate: isoDateSchema.optional(),
  notes: z.string().optional(),
});

export const GET = route({ query: GetQuerySchema })(async ({ user, query }) => {
  const measurements = await getMeasurements(user.id, {
    typeKey: query.type as MeasurementTypeKey | undefined,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    limit: query.limit,
    entrySource: query.entrySource as MeasurementEntrySource | undefined,
  });
  return { measurements };
});

export const POST = route({ body: PostBodySchema })(async ({ user, body }) => {
  const measurement = await logMeasurement(
    {
      userId: user.id,
      typeKey: body.typeKey,
      // The user's own today: the UTC date is already tomorrow on a New York evening.
      date: body.date ?? userTodayStr(user.timezone, body.localDate),
      value: body.value,
      notes: body.notes ?? null,
      entrySource: 'hub',
    },
    { timezone: user.timezone },
  );

  return created({ measurement });
});
