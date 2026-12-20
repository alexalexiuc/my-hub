import { z } from 'zod';
import { SupportedCurrencies } from '@my-hub/shared/constants';
import { isIsoDateStr } from '@my-hub/shared/utils';

/**
 * A real calendar date as YYYY-MM-DD — '2026-02-30' matches the shape but would crash Postgres.
 * The regex stays alongside the refine: JSON Schema leaves refinements out, and the pattern is what
 * tells the model the format.
 */
export const yyyyMmDdSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
  .refine(isIsoDateStr, 'Must be a real date as YYYY-MM-DD');

export const supportedCurrencySchema = z
  .string()
  .trim()
  .transform(value => value.toUpperCase())
  .pipe(z.enum(SupportedCurrencies, { error: 'Unsupported currency' }));

/** A moment as an ISO 8601 datetime with a UTC offset or Z, e.g. "2026-12-19T13:30:00+02:00". */
export const isoDateTimeSchema = z.string().datetime({ offset: true });
