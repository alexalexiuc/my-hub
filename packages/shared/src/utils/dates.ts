/**
 * Date utilities
 * - isValidDate(d) — type guard: true if d is a non-NaN Date object
 * - dateToString(d) — format Date as YYYY-MM-DD using local time
 * - currentDateString(timezone?, now?) — explicit alias for localDateString(timezone, now)
 * - latestPossibleTodayStr(now?) — the furthest-ahead today anywhere (UTC+14), the bound for "no future dates"
 * - earliestPossibleTodayStr(now?) — the furthest-behind today anywhere (UTC−12): dates up to it have begun everywhere
 * - userTodayStr(timezone?, clientToday?, now?) — the user's today: profile timezone, else the client's today, else the server's
 * - latestTodayFor(timezone?, now?) — the user's today, or UTC+14's without a timezone: the bound for "is it in the future"
 * - earliestTodayFor(timezone?, now?) — the user's today, or UTC−12's without a timezone: the bound for "has it passed"
 * - dateStringDaysAgo(daysAgo, timezone?) — YYYY-MM-DD for N calendar days ago in resolved timezone
 * - localDateString(timezone?, now?) — today (or `now`'s date) as YYYY-MM-DD, resolved via UTC offset / IANA / local
 * - localHour(timezone?) — current hour (0-23) in the resolved timezone
 * - toUTCDateStr(d) — format Date as YYYY-MM-DD using UTC components
 * - addDays(d, n) — new Date shifted by n calendar days (UTC arithmetic)
 * - shiftDateStr(dateStr, n) — shift a YYYY-MM-DD string by n calendar days, all-UTC, returns YYYY-MM-DD
 * - addMinutes(date, minutes) — new Date shifted by n minutes
 * - addHours(date, hours) — new Date shifted by n hours
 * - shiftMonthStart(d, n) — first day of the month n months from d's month (UTC midnight; drops the day)
 * - addMonthsKeepDay(d, n) — same day of month n months later (UTC), clamped to the month's last day
 * - getISOWeek(d) — ISO 8601 week number (week 1 = week containing first Thursday)
 * - getLastMonday(referenceDate?) — start of the previous ISO week at UTC midnight
 * - getLastMonthStart(referenceDate?) — first day of the previous month at UTC midnight
 * - isoWeekAndYear(d) — { week, year } ISO week number and week-year for a UTC date
 * - monthLabel(monthStart) — "Month YYYY" string from a UTC month-start date
 * - shiftMonthStr(month, delta) — shift a YYYY-MM string by delta months, returns YYYY-MM
 * - formatMonthStr(month) — format a YYYY-MM string as "Month YYYY"
 * - formatMonthShortStr(month, withYear?) — format a YYYY-MM string as "Mon" (or "Mon YY")
 * - monthsBetweenStr(from, to) — whole calendar months between two YYYY-MM strings (signed)
 * - yearMonthRange(year, reference?) — { monthFrom, monthTo } for a calendar year, capped at the current month for the ongoing year
 * - shiftWeekStr(monday, delta) — shift a YYYY-MM-DD Monday by delta weeks, returns YYYY-MM-DD (UTC-safe)
 * - formatWeekRangeStr(weekStart, includeYear?) — format a YYYY-MM-DD Monday as "Mon D – Mon D[, YYYY]"
 * - weekLabel(weekStart) — "Week W, YYYY" string from an ISO week-start date
 * - calendarDays(startAt, endAt) — array of YYYY-MM-DD strings for each day start→end inclusive
 * - monthEndStr(month) — last day of a YYYY-MM month as YYYY-MM-DD (UTC)
 * - buildMonthGridDays(month) — Monday-to-Sunday full weeks covering a YYYY-MM month (+ MonthGridDay type)
 * - formatDayHeading(dateStr) — YYYY-MM-DD → locale short heading e.g. "Mon, 1 Jan"
 * - formatDayHeadingLong(dateStr) — YYYY-MM-DD → full heading e.g. "Monday 1 January"
 * - fmtDuration(ms) — milliseconds → human-readable duration e.g. "2h 30m" or "45 min"
 * - formatSegmentTime(datetime, timezone, now?) — timezone-aware relative time string + isSoon flag
 * - monthToDateRange(month) — YYYY-MM → { fromDate, toDate } as YYYY-MM-DD strings (UTC-safe)
 * - getMonthStart(date) — first day of the month at local midnight
 * - getMonthEnd(date) — last day of the month at local midnight
 * - startOfWeekMonday(date) — Monday of the week containing date, at local midnight
 * - dayOfWeekMon0(dateStr) — day index for a YYYY-MM-DD string, Monday-first (0=Mon … 6=Sun)
 * - weekStartStr(dateStr) — the Monday of a YYYY-MM-DD date's week, as YYYY-MM-DD
 * - utcMidnight(dateStr) — a YYYY-MM-DD date as a Date at UTC midnight
 * - utcWeekStart(d) — the Monday of d's UTC week, at UTC midnight
 * - isSameDay(a, b) — true if two dates fall on the same local calendar day
 * - toDate(value) — coerce unknown to Date; returns null on invalid input
 * - startOfDay(date) — copy of date with time set to 00:00:00.000 local
 * - toDateInputValue(value) — format for <input type="date"> as YYYY-MM-DD (local time)
 * - toDateTimeLocalValue(value) — format for <input type="datetime-local"> as YYYY-MM-DDTHH:mm (local time)
 * - getTimezoneNamePart(date, timezone, timeZoneName) — extract timezone name part via Intl
 * - normalizeOffset(offsetLabel) — parse GMT/UTC offset label → ±HH:MM or null
 * - getTimezoneBadge(date, timezone) — { short, offset } display badge for a timezone
 * - getFullDateTooltip(date, timezone) — full locale date+time+timezone string for a tooltip
 * - getCurrentWeekDays() — returns the 7 days of the current ISO week (Mon–Sun) with YYYY-MM-DD strings and short labels
 */
import { dayNamesShort } from '../constants/calendar';

/** Checks if the given value is a valid Date object or null */
export function isValidDate(d: unknown): d is Date {
  return d instanceof Date && !isNaN(d.getTime());
}

/** True when `value` is a real calendar date written as YYYY-MM-DD ('2026-02-30' and '2026-13-01' are not). */
export function isIsoDateStr(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = utcMidnight(value);
  return isValidDate(d) && toUTCDateStr(d) === value;
}

type SupportedDateFormat = 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'YYYY-MM';

/**
 * Formats a Date object as a YYYY-MM-DD string using the environment's local time.
 * Use this wherever a calendar date string is needed from a local Date value.
 */
export function dateToString(d: Date = new Date(), format: SupportedDateFormat = 'YYYY-MM-DD'): string {
  const YYYY = String(d.getFullYear()).padStart(4, '0');
  const MM = String(d.getMonth() + 1).padStart(2, '0');
  const DD = String(d.getDate()).padStart(2, '0');
  return format.replace('YYYY', YYYY).replace('MM', MM).replace('DD', DD);
}

/** Returns today's date string (YYYY-MM-DD) in the provided timezone, as of `now` (default: the current time). */
export function currentDateString(timezone?: string | null, now: Date = new Date()): string {
  return localDateString(timezone, now);
}

/**
 * The furthest-ahead calendar date anywhere on Earth as of `now` (UTC+14), as YYYY-MM-DD. A date
 * after it is in everyone's future, so it is the bound for "no future dates" checks on a server
 * that doesn't know the user's timezone. The server's UTC date would wrongly refuse a user east
 * of UTC logging their own today.
 */
export function latestPossibleTodayStr(now: Date = new Date()): string {
  return toUTCDateStr(addHours(now, 14));
}

/**
 * The furthest-behind calendar date anywhere on Earth as of `now` (UTC−12), as YYYY-MM-DD. A date
 * on or before it has begun everywhere, so a "no future dates" check needs the user's timezone
 * only for a later one.
 */
export function earliestPossibleTodayStr(now: Date = new Date()): string {
  return toUTCDateStr(addHours(now, -12));
}

/**
 * The user's today as YYYY-MM-DD, for a date a request left out: in their profile timezone, or
 * without one the client's own today when it sent it (`clientToday`), and only failing both the
 * server's date, which is the wrong day for anyone far from it around midnight.
 */
export function userTodayStr(timezone?: string | null, clientToday?: string, now: Date = new Date()): string {
  if (timezone) return currentDateString(timezone, now);
  return clientToday ?? currentDateString(null, now);
}

/**
 * The latest date that can be the user's today, for "is it in the future" checks: their own today,
 * or without a timezone the furthest-ahead today anywhere. The server's date in that case refused a
 * user east of the server their own today, right after their midnight.
 */
export function latestTodayFor(timezone?: string | null, now: Date = new Date()): string {
  return timezone ? currentDateString(timezone, now) : latestPossibleTodayStr(now);
}

/**
 * The earliest date that can be the user's today, for "has it passed" checks: their own today, or
 * without a timezone the furthest-behind today anywhere, so a user west of the server isn't told
 * their day is over before it is.
 */
export function earliestTodayFor(timezone?: string | null, now: Date = new Date()): string {
  return timezone ? currentDateString(timezone, now) : earliestPossibleTodayStr(now);
}

/** Returns the date string for N calendar days ago in the provided timezone. */
export function dateStringDaysAgo(daysAgo: number, timezone?: string | null): string {
  const [year, month, day] = currentDateString(timezone).split('-').map(Number) as [number, number, number];
  return toUTCDateStr(addDays(new Date(Date.UTC(year, month - 1, day)), -daysAgo));
}

/** Returns true when the string is a UTC offset like "+2", "-5", "+5:30". */
function isOffsetString(s: string): boolean {
  return /^[+-]\d{1,2}(:\d{2})?$/.test(s);
}

/**
 * Parses a UTC offset string like "+2" or "-5:30" into total minutes from UTC.
 * Returns null when the string cannot be parsed.
 */
function offsetToMinutes(offsetStr: string): number | null {
  const match = offsetStr.match(/^([+-])(\d{1,2})(?::(\d{2}))?$/);
  if (!match) return null;
  const sign = match[1] === '+' ? 1 : -1;
  const hours = parseInt(match[2]!, 10);
  const mins = parseInt(match[3] ?? '0', 10);
  return sign * (hours * 60 + mins);
}

// Formatters per IANA zone: building an Intl.DateTimeFormat costs far more than using one, and these
// run on every render of the calories pages (and per row in date-labelled lists).
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const hourFormatters = new Map<string, Intl.DateTimeFormat>();

/** The cached formatter for `timezone`, built on first use; an invalid zone throws and is not cached. */
function cachedFormatter(
  cache: Map<string, Intl.DateTimeFormat>,
  timezone: string,
  build: () => Intl.DateTimeFormat,
): Intl.DateTimeFormat {
  let formatter = cache.get(timezone);
  if (!formatter) {
    formatter = build();
    cache.set(timezone, formatter);
  }
  return formatter;
}

const EMAIL_DATE_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

/** Minutes east of UTC for a UTC offset ("+2", "-5:30") or IANA name at `date`; missing or unparsable → 0. */
function zoneOffsetMinutes(date: Date, timezone?: string | null): number {
  if (!timezone) return 0;
  const offset = isOffsetString(timezone)
    ? timezone
    : getTimezoneNamePart(date, timezone, 'shortOffset').replace(/^GMT/, '');
  return (offset && offsetToMinutes(offset)) || 0;
}

/**
 * Formats a moment as wall-clock time in a user's timezone, for emails: `{ when: "Wed, 9 Dec 2026, 12:00",
 * time: "12:00", zone: "UTC+2" }`. `timezone` is a UTC offset ("+2", "-5:30") or an IANA name ("Europe/Chisinau");
 * missing or unparsable means UTC.
 */
export function formatDateTimeInZone(
  date: Date,
  timezone?: string | null,
): { when: string; time: string; zone: string } {
  const minutes = zoneOffsetMinutes(date, timezone);
  const local = new Date(date.getTime() + minutes * 60000);
  const abs = Math.abs(minutes);
  const mm = abs % 60;
  const zone = minutes
    ? `UTC${minutes < 0 ? '-' : '+'}${Math.floor(abs / 60)}${mm ? `:${String(mm).padStart(2, '0')}` : ''}`
    : 'UTC';
  return {
    when: EMAIL_DATE_TIME_FORMAT.format(local).replace(/ at /, ', '),
    time: local.toISOString().slice(11, 16),
    zone,
  };
}

/**
 * Returns today's date as a YYYY-MM-DD string.
 *
 * Timezone resolution order:
 * 1. UTC offset string ("+2", "-5", "+5:30") — computed directly from UTC epoch.
 * 2. IANA timezone identifier ("Europe/Bucharest") — resolved via Intl.DateTimeFormat.
 * 3. Environment local time (browser local time in client components).
 *
 * @param now - The moment to read the date at; defaults to the current time.
 */
export function localDateString(timezone?: string | null, now: Date = new Date()): string {
  if (timezone) {
    if (isOffsetString(timezone)) {
      const offsetMinutes = offsetToMinutes(timezone);
      if (offsetMinutes !== null) {
        // Standard technique: shift the UTC epoch by the offset amount, then read UTC
        // components. Because UTC + offsetMs gives a Date whose UTC components equal
        // the local date/time in the target timezone (no DST adjustments needed for a
        // fixed offset).
        return toUTCDateStr(new Date(now.getTime() + offsetMinutes * 60000));
      }
    } else {
      try {
        return cachedFormatter(
          dateFormatters,
          timezone,
          () =>
            // 'en-CA' locale reliably formats dates as YYYY-MM-DD (ISO 8601)
            new Intl.DateTimeFormat('en-CA', { timeZone: timezone }),
        ).format(now);
      } catch {
        // Invalid IANA timezone — fall through to local time
      }
    }
  }
  return dateToString(now);
}

/**
 * Returns the current hour (0-23) in the resolved timezone.
 *
 * Timezone resolution order:
 * 1. UTC offset string ("+2", "-5", "+5:30").
 * 2. IANA timezone identifier.
 * 3. Environment local hour.
 *
 * @param now - The moment to read the hour at; defaults to the current time.
 */
export function localHour(timezone?: string | null, now: Date = new Date()): number {
  if (timezone) {
    if (isOffsetString(timezone)) {
      const offsetMinutes = offsetToMinutes(timezone);
      if (offsetMinutes !== null) {
        // Standard technique: shift the UTC epoch by the offset, then read UTC hours.
        // getUTCHours() on (Date.now() + offsetMs) equals the local hour in the target
        // fixed-offset timezone.
        return new Date(now.getTime() + offsetMinutes * 60000).getUTCHours();
      }
    } else {
      try {
        const parts = cachedFormatter(
          hourFormatters,
          timezone,
          () => new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: timezone }),
        ).formatToParts(now);
        const h = parts.find(p => p.type === 'hour');
        if (h) return parseInt(h.value, 10) % 24;
      } catch {
        // Invalid IANA timezone — fall through to local time
      }
    }
  }
  return now.getHours();
}

/**
 * Formats a UTC Date as a YYYY-MM-DD string using UTC components.
 * Use this wherever a calendar date in UTC is needed (e.g. report date ranges).
 */
export function toUTCDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Returns a new Date shifted by n calendar days using UTC date arithmetic. */
export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setUTCDate(out.getUTCDate() + n);
  return out;
}

/** Shifts a YYYY-MM-DD date string by n calendar days, all-UTC (parse, add, format). */
export function shiftDateStr(dateStr: string, n: number): string {
  return toUTCDateStr(addDays(new Date(dateStr), n));
}

/**
 * Returns the ISO 8601 week number for the given date (week starts on Monday).
 * Week 1 is the week containing the first Thursday of the year.
 */
export function getISOWeek(d: Date): number {
  return isoWeekAndYear(d).week;
}

/** Returns the start of the previous month at UTC midnight. */
export function getLastMonthStart(referenceDate: Date = new Date()): Date {
  return new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth() - 1, 1));
}

/**
 * Returns the first day of the month n months from d's (UTC) month, at UTC midnight. The day of month
 * is dropped: `shiftMonthStart(2026-03-15, 1)` → 2026-04-01. Use `addMonthsKeepDay` to keep the day.
 */
export function shiftMonthStart(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

/**
 * Shifts a date by n calendar months keeping its UTC day of month and time, clamped to the target
 * month's last day: 2026-01-31 + 1 → 2026-02-28, 2024-01-31 + 1 → 2024-02-29. For monthly schedules
 * (loan payment n is due n-1 months after the first one).
 */
export function addMonthsKeepDay(d: Date, n: number): Date {
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + n;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const out = new Date(d);
  out.setUTCFullYear(year, month, Math.min(d.getUTCDate(), lastDay));
  return out;
}

/** Formats a UTC month-start date as "Month YYYY" in English. */
export function monthLabel(monthStart: Date): string {
  return monthStart.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Parses a YYYY-MM string to a UTC Date at the first of that month. */
function parseMonthStr(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, 1));
}

/**
 * Shifts a YYYY-MM string by delta months and returns a new YYYY-MM string.
 * e.g. shiftMonthStr('2026-01', -1) → '2025-12'
 */
export function shiftMonthStr(month: string, delta: number): string {
  const d = shiftMonthStart(parseMonthStr(month), delta);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Formats a YYYY-MM string as "Month YYYY", e.g. '2026-05' → 'May 2026'. */
export function formatMonthStr(month: string): string {
  return monthLabel(parseMonthStr(month));
}

/**
 * Formats a YYYY-MM string as a short month label, e.g. '2026-05' → 'May'. Pass `withYear` for
 * a two-digit year suffix ('May 26') when the range can span more than one year.
 */
export function formatMonthShortStr(month: string, withYear = false): string {
  return parseMonthStr(month).toLocaleDateString('en-US', {
    month: 'short',
    timeZone: 'UTC',
    ...(withYear ? { year: '2-digit' as const } : {}),
  });
}

/**
 * First and last YYYY-MM of a calendar year. For the ongoing year the range stops at the current
 * month, so a year-to-date view does not trail empty future months; past and future years return
 * the full January–December span.
 */
export function yearMonthRange(year: number, reference: Date = new Date()): { monthFrom: string; monthTo: string } {
  const lastMonth = year === reference.getUTCFullYear() ? reference.getUTCMonth() + 1 : 12;
  return { monthFrom: `${year}-01`, monthTo: `${year}-${String(lastMonth).padStart(2, '0')}` };
}

/**
 * Whole calendar months from `from` to `to`, both YYYY-MM strings.
 * Negative when `to` precedes `from`.
 * e.g. monthsBetweenStr('2026-01', '2026-09') → 8
 */
export function monthsBetweenStr(from: string, to: string): number {
  const a = parseMonthStr(from);
  const b = parseMonthStr(to);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
}

/**
 * Shifts a YYYY-MM-DD Monday by delta weeks and returns a new YYYY-MM-DD Monday.
 * All-UTC (parse, add, format) — mixing a local parse with UTC day arithmetic drifts one day
 * across DST transitions.
 */
export function shiftWeekStr(monday: string, delta: number): string {
  return toUTCDateStr(addDays(new Date(monday), delta * 7));
}

/**
 * Formats two YYYY-MM-DD dates as e.g. "Jun 1 – Jun 7". Pass `includeYear` to append the year,
 * "Jun 1 – Jun 7, 2026"; a range across years names both, "Dec 28, 2026 – Jan 3, 2027".
 */
export function formatDateRangeStr(from: string, to: string, includeYear = false): string {
  const [start, end] = [new Date(from + 'T00:00:00'), new Date(to + 'T00:00:00')];
  const fmt = (d: Date, withYear: boolean) =>
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: withYear ? 'numeric' : undefined });
  const spansYears = start.getFullYear() !== end.getFullYear();
  return `${fmt(start, includeYear && spansYears)} – ${fmt(end, includeYear)}`;
}

/**
 * Formats a week's date range as e.g. "Jun 1 – Jun 7" from its Monday start date.
 * Pass `includeYear` to append the year, e.g. "Jun 1 – Jun 7, 2026"; a week across New Year names
 * both, "Dec 28, 2026 – Jan 3, 2027".
 */
export function formatWeekRangeStr(weekStart: string, includeYear = false): string {
  return formatDateRangeStr(weekStart, shiftDateStr(weekStart, 6), includeYear);
}

/** Returns the start (Monday) of the previous ISO week at UTC midnight. */
export function getLastMonday(referenceDate: Date = new Date()): Date {
  const todayUtc = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate()),
  );
  const dayOfWeek = todayUtc.getUTCDay();
  const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  todayUtc.setUTCDate(todayUtc.getUTCDate() - daysSinceMonday - 7);
  return todayUtc;
}

/** Returns ISO week number and ISO week-year for a UTC date. */
export function isoWeekAndYear(d: Date): { week: number; year: number } {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { week, year: date.getUTCFullYear() };
}

/** Formats an ISO week start date as "Week W, YYYY". */
export function weekLabel(weekStart: Date): string {
  const { week, year } = isoWeekAndYear(weekStart);
  return `Week ${week}, ${year}`;
}

/** Returns a new Date shifted by the given number of minutes. */
export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Returns a new Date shifted by the given number of hours. */
export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}

/** Returns an array of YYYY-MM-DD strings for each calendar day from start to end (inclusive). */
export function calendarDays(startAt: Date, endAt: Date): string[] {
  const days: string[] = [];
  const cur = new Date(startAt);
  cur.setUTCHours(0, 0, 0, 0);
  const end = new Date(endAt);
  end.setUTCHours(0, 0, 0, 0);
  while (cur <= end) {
    days.push(toUTCDateStr(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return days;
}

/** Last day of a YYYY-MM month as YYYY-MM-DD, all-UTC, e.g. '2026-02' → '2026-02-28'. */
export function monthEndStr(month: string): string {
  return shiftDateStr(`${shiftMonthStr(month, 1)}-01`, -1);
}

export interface MonthGridDay {
  date: string;
  /** False for the leading/trailing days borrowed from the adjacent month to fill the grid. */
  inMonth: boolean;
}

/**
 * Full weeks of YYYY-MM-DD strings covering `month` (YYYY-MM), padded with the trailing days of
 * the surrounding months so the grid always starts on a Monday and ends on a Sunday — a fixed
 * 7-column week layout only works if every row is a complete week.
 */
export function buildMonthGridDays(month: string): MonthGridDay[] {
  const firstOfMonth = `${month}-01`;
  const lastOfMonth = monthEndStr(month);
  const gridStart = weekStartStr(firstOfMonth);
  const gridEnd = shiftDateStr(lastOfMonth, 6 - dayOfWeekMon0(lastOfMonth));
  return calendarDays(utcMidnight(gridStart), utcMidnight(gridEnd)).map(date => ({
    date,
    inMonth: date >= firstOfMonth && date <= lastOfMonth,
  }));
}

/**
 * Formats a YYYY-MM-DD date string as a short locale heading, e.g. "Mon, 1 Jan".
 * The date is interpreted as a local (wall-clock) date with no timezone conversion.
 */
export function formatDayHeading(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Formats a YYYY-MM-DD date string as a full heading, e.g. "Monday 1 January" — for accessible
 * names, where an abbreviation is read out letter by letter or clipped.
 */
export function formatDayHeadingLong(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

/**
 * Formats a duration given in milliseconds as a human-readable string.
 * Examples: 2700000 → "45 min", 7200000 → "2h", 9000000 → "2h 30m".
 */
export function fmtDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Formats a datetime ISO string as a timezone-aware relative time string.
 * Returns `{ text, isSoon }` where `isSoon` is true when the event is within 3 hours in the future.
 * The `timezone` parameter is an IANA timezone string; pass null to fall back to UTC.
 * Falls back to an absolute date+time string for past events and events more than 24 hours away.
 */
export function formatSegmentTime(
  datetime: string,
  timezone: string | null,
  now: Date = new Date(),
): { text: string; isSoon: boolean } {
  const target = new Date(datetime);
  const diffMs = target.getTime() - now.getTime();
  const THREE_HOURS = 3 * 60 * 60 * 1000;
  const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
  const isSoon = diffMs > 0 && diffMs <= THREE_HOURS;

  const tz = timezone ?? 'UTC';
  const timeFormatter = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: tz,
  });
  const dateFormatter = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: tz,
  });

  const timeStr = timeFormatter.format(target);

  if (diffMs < 0) {
    return { text: `${dateFormatter.format(target)} · ${timeStr}`, isSoon: false };
  }

  // Check if target is tomorrow in the given timezone
  const tzFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
  const tomorrowDateStr = tzFmt.format(addDays(now, 1));

  if (tzFmt.format(target) === tomorrowDateStr) {
    return { text: `Tomorrow · ${timeStr}`, isSoon: false };
  }

  if (diffMs <= TWENTY_FOUR_HOURS) {
    const totalMinutes = Math.round(diffMs / 60000);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h === 0) return { text: `In ${m} min`, isSoon };
    return { text: `In ${h} h ${m} min`, isSoon };
  }

  return { text: `${dateFormatter.format(target)} · ${timeStr}`, isSoon: false };
}

/**
 * Converts a YYYY-MM month string to a { fromDate, toDate } date range (both YYYY-MM-DD).
 * Computed in UTC so server timezone does not affect the result.
 */
export function monthToDateRange(month: string): { fromDate: string; toDate: string } {
  const [y, m] = month.split('-').map(Number);
  return {
    fromDate: `${month}-01`,
    toDate: toUTCDateStr(new Date(Date.UTC(y!, m!, 0))),
  };
}

// TODO: These functions use local-time methods (getFullYear, getMonth) and are unsafe when the
// input Date was parsed from a UTC date string (e.g. new Date("2024-01-01")). Audit callers and
// consider adding UTC-based variants or making these UTC-safe internally.

/** Returns a new Date set to the first day of the month containing `date`, at local midnight. */
export function getMonthStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** Returns a new Date set to the last day of the month containing `date`, at local midnight. */
export function getMonthEnd(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

/**
 * Returns the Monday that starts the ISO week containing `date`, at local midnight.
 * If `date` is a Sunday it steps back 6 days.
 */
export function startOfWeekMonday(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Day-of-week index for a YYYY-MM-DD string in the Monday-first convention this codebase uses
 * everywhere (0=Mon … 6=Sun) — as opposed to `Date.getDay()`, which is Sunday-first. Parsed at
 * local midnight so the index matches the calendar day the string names, not UTC's.
 *
 * Exists so the Sun=0 → Mon=0 correction lives in one place: it was being re-derived inline at
 * every call site, each with its own comment explaining the `+ 6) % 7`.
 */
export function dayOfWeekMon0(dateStr: string): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  return ((new Date(`${dateStr}T00:00:00`).getDay() + 6) % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

/**
 * The Monday of the week containing a YYYY-MM-DD date, as YYYY-MM-DD. String arithmetic only, so
 * the result never depends on the timezone the code runs in.
 */
export function weekStartStr(dateStr: string): string {
  return shiftDateStr(dateStr, -dayOfWeekMon0(dateStr));
}

/** A YYYY-MM-DD date as a Date at UTC midnight of that day, the form UTC-addressed periods take. */
export function utcMidnight(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00Z`);
}

/** The Monday of `d`'s week, judged by its UTC date, as a Date at UTC midnight. */
export function utcWeekStart(d: Date): Date {
  return utcMidnight(weekStartStr(toUTCDateStr(d)));
}

/** Returns true if `a` and `b` fall on the same local calendar day (year + month + date). */
export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * Coerces an unknown value to a Date.
 * Returns null if the value is falsy or results in an invalid date.
 */
export function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Returns a copy of `date` with the local time set to 00:00:00.000. */
export function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function localISOValue(value: Date | string | null | undefined, length: 10 | 16): string {
  if (!value) return '';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, length);
}

/**
 * Formats a date value as a YYYY-MM-DD string suitable for `<input type="date">`.
 * Uses local time (adjusted for the environment's UTC offset). Returns '' for invalid input.
 */
export function toDateInputValue(value: Date | string | null | undefined): string {
  return localISOValue(value, 10);
}

/**
 * Formats a date value as a YYYY-MM-DDTHH:mm string suitable for `<input type="datetime-local">`.
 * Uses local time (adjusted for the environment's UTC offset). Returns '' for invalid input.
 */
export function toDateTimeLocalValue(value: Date | string | null | undefined): string {
  return localISOValue(value, 16);
}

/**
 * Extracts a timezone name part (e.g. 'short', 'shortOffset', 'long') from a date using Intl.
 * Returns an empty string if the timezone is invalid or the part is unavailable.
 */
export function getTimezoneNamePart(
  date: Date,
  timezone: string,
  timeZoneName: 'short' | 'shortOffset' | 'long',
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: timezone,
      timeZoneName,
    }).formatToParts(date);
    return parts.find(item => item.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

/**
 * Normalises a raw timezone offset label (e.g. "GMT+2", "UTC-05:30") to ±HH:MM format.
 * Returns null if the label cannot be parsed, or '+00:00' for UTC/empty labels.
 */
export function normalizeOffset(offsetLabel: string): string | null {
  const cleaned = offsetLabel.trim().replace(/^GMT/i, '').replace(/^UTC/i, '');
  if (!cleaned) return '+00:00';
  const match = cleaned.match(/^([+-])(\d{1,2})(?::?(\d{2}))?$/);
  if (!match) return null;
  const [, sign = '+', hours = '0', minutes = '00'] = match;
  const hh = hours.padStart(2, '0');
  const mm = minutes.padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

/**
 * Derives display badge info for a timezone: a short name (e.g. "EEST") and a ±HH:MM offset.
 * Pass `null` for `timezone` to represent UTC explicitly.
 */
export function getTimezoneBadge(date: Date, timezone: string | null): { short: string; offset: string | null } {
  if (timezone === null) {
    return { short: 'UTC', offset: '+00:00' };
  }
  const shortName = getTimezoneNamePart(date, timezone, 'short');
  const offsetRaw = getTimezoneNamePart(date, timezone, 'shortOffset');
  const offset = normalizeOffset(offsetRaw);
  return { short: shortName || timezone, offset };
}

/**
 * Returns the 7 days of an ISO week (Mon–Sun) as YYYY-MM-DD strings with short labels.
 * Today is labelled "Today"; all other days use short weekday names (Mon, Tue…).
 *
 * Pass a `weekStart` (YYYY-MM-DD Monday) to describe any week; omit it for the current one. The
 * week is a parameter rather than a second function because only the starting Monday differs —
 * the labelling convention, including the "Today" case, has to stay identical across screens.
 */
export function getCurrentWeekDays(weekStart?: string): { date: string; label: string }[] {
  const days: { date: string; label: string }[] = [];
  const today = new Date();
  const monday = weekStart ? new Date(`${weekStart}T00:00:00`) : startOfWeekMonday(today);
  const cursor = new Date(monday);
  for (let i = 0; i < 7; i += 1) {
    days.push({
      date: dateToString(cursor),
      label: cursor.toDateString() === today.toDateString() ? 'Today' : dayNamesShort[(cursor.getDay() + 6) % 7]!,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

/**
 * Returns a full locale date+time+timezone string for use as a tooltip.
 * Falls back to the ISO string if the timezone is invalid.
 */
export function getFullDateTooltip(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: timezone,
      timeZoneName: 'long',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}
