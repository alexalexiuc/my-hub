import { z } from 'zod';
import { dayOfWeekMon0, isIsoDateStr, latestPossibleTodayStr } from '@my-hub/shared/utils';

/**
 * A calendar date as YYYY-MM-DD — the form every date column and date query param in this app
 * uses. Defined once so the contract and its error message cannot drift between endpoints; it
 * had been re-declared per route file, which is how two calories endpoints ended up validating
 * dates differently from a third that did not validate them at all. It checks for a real calendar
 * date, not just the shape: '2026-02-30' used to pass a regex and crash Postgres with a 500.
 */
export const isoDateSchema = z.string().refine(isIsoDateStr, 'must be a real date as YYYY-MM-DD');

/**
 * A real date that is today or earlier somewhere on Earth: for things that have happened (a meal
 * eaten, a day logged). Bounded by UTC+14 rather than the server's day, since a route doesn't know
 * the user's timezone.
 */
export const pastOrTodayDateSchema = isoDateSchema.refine(d => d <= latestPossibleTodayStr(), "can't be in the future");

/** A real date that is a Monday — a week's start (FR-15). Any other day used to be accepted. */
export const mondayDateSchema = isoDateSchema.refine(d => dayOfWeekMon0(d) === 0, 'must be a Monday');

/** A calendar month as YYYY-MM (month 01–12) — the query shape for month views. */
export const isoMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'must be YYYY-MM');

/**
 * A numeric text input that may be left blank. `type="number"` only constrains what most browsers
 * let you type — it does not stop a pasted value, and a bare `z.string()` lets "abc" through as
 * `NaN`, which serialises to `null` and saves silently.
 *
 * `allowZero` because the two meal forms disagree on purpose: a logged meal may legitimately be
 * 0 kcal (water, black coffee), while a *planned* menu meal of 0 is a slot someone forgot to fill.
 */
export const optionalNumber = (
  label: string,
  {
    allowZero = true,
    integer = false,
    max,
  }: {
    allowZero?: boolean;
    /** Refuse decimals with a message, rather than leaving them to be rounded silently on save. */
    integer?: boolean;
    max?: number;
  } = {},
) =>
  z.string().superRefine((v, ctx) => {
    if (v.trim() === '') return;
    const n = Number(v);
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (!Number.isFinite(n) || (allowZero ? n < 0 : n <= 0)) fail(`${label} must be a positive number`);
    else if (integer && !Number.isInteger(n)) fail(`${label} must be a whole number`);
    else if (max !== undefined && n > max) fail(`${label} can't be more than ${max}`);
  });
