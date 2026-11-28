import { z } from 'zod';
import { isoDateSchema, mondayDateSchema } from '@/lib/schemas/common';

// A malformed or non-Monday week used to be ignored silently and answered with last week's report.
export const WeeklyPreviewQuerySchema = z.object({
  weekStart: mondayDateSchema.optional(),
});

// A malformed date or a mid-month day used to be ignored silently and answered with last month's report.
export const MonthlyPreviewQuerySchema = z.object({
  monthStart: isoDateSchema.refine(d => d.endsWith('-01'), 'monthStart must be the first day of a month').optional(),
});
