import { describe, expect, it } from 'vitest';
import { MonthlyPreviewQuerySchema, WeeklyPreviewQuerySchema } from './reports.schemas';

// Bad parameters used to be ignored silently and answered with the previous period's report.
describe('report preview queries', () => {
  it('takes a Monday for the week, or nothing', () => {
    expect(WeeklyPreviewQuerySchema.safeParse({ weekStart: '2026-11-23' }).success).toBe(true);
    expect(WeeklyPreviewQuerySchema.safeParse({}).success).toBe(true);
    expect(WeeklyPreviewQuerySchema.safeParse({ weekStart: '2026-11-24' }).success).toBe(false);
    expect(WeeklyPreviewQuerySchema.safeParse({ weekStart: 'garbage' }).success).toBe(false);
  });

  it('takes the first of a real month, or nothing', () => {
    expect(MonthlyPreviewQuerySchema.safeParse({ monthStart: '2026-11-01' }).success).toBe(true);
    expect(MonthlyPreviewQuerySchema.safeParse({ monthStart: '2026-11-15' }).success).toBe(false);
    expect(MonthlyPreviewQuerySchema.safeParse({ monthStart: '2026-13-01' }).success).toBe(false);
  });
});
