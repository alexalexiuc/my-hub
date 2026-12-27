import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
  localHour,
  isValidDate,
  currentDateString,
  dateStringDaysAgo,
  addMinutes,
  addHours,
  toUTCDateStr,
  addDays,
  getISOWeek,
  getLastMonthStart,
  shiftMonthStart,
  addMonthsKeepDay,
  shiftDateStr,
  monthLabel,
  getLastMonday,
  isoWeekAndYear,
  weekLabel,
  calendarDays,
  dateToString,
  formatMonthShortStr,
  yearMonthRange,
  buildMonthGridDays,
  monthEndStr,
  isIsoDateStr,
  weekStartStr,
  formatDayHeadingLong,
  formatDateRangeStr,
  formatWeekRangeStr,
  latestPossibleTodayStr,
  earliestPossibleTodayStr,
  latestTodayFor,
  earliestTodayFor,
  utcMidnight,
  utcWeekStart,
  userTodayStr,
} from './dates';

describe('latestPossibleTodayStr', () => {
  it('is already tomorrow (UTC) once UTC+14 has passed midnight', () => {
    expect(latestPossibleTodayStr(new Date('2026-11-25T10:00:00Z'))).toBe('2026-11-26');
    expect(latestPossibleTodayStr(new Date('2026-11-25T09:00:00Z'))).toBe('2026-11-25');
  });
});

describe('earliestPossibleTodayStr', () => {
  it('is still yesterday (UTC) until UTC−12 reaches midnight', () => {
    expect(earliestPossibleTodayStr(new Date('2026-11-25T11:00:00Z'))).toBe('2026-11-24');
    expect(earliestPossibleTodayStr(new Date('2026-11-25T12:00:00Z'))).toBe('2026-11-25');
  });
});

describe('userTodayStr', () => {
  const now = new Date('2026-11-26T01:00:00Z'); // 20:00 on the 25th in New York

  it('prefers the profile timezone over the client', () => {
    expect(userTodayStr('-5', '2026-11-24', now)).toBe('2026-11-25');
  });

  it("falls back to the client's today without a profile timezone", () => {
    expect(userTodayStr(null, '2026-11-25', now)).toBe('2026-11-25');
  });
});

describe('utcMidnight / utcWeekStart', () => {
  it('reads a date string as UTC midnight', () => {
    expect(utcMidnight('2026-07-27').toISOString()).toBe('2026-07-27T00:00:00.000Z');
  });

  it("snaps to the Monday of the date's UTC week, a Sunday included", () => {
    expect(utcWeekStart(new Date('2026-08-02T23:30:00Z')).toISOString()).toBe('2026-07-27T00:00:00.000Z');
    expect(utcWeekStart(new Date('2026-07-27T00:00:00Z')).toISOString()).toBe('2026-07-27T00:00:00.000Z');
  });
});

describe('latestTodayFor / earliestTodayFor', () => {
  const now = new Date('2026-11-25T23:00:00Z');

  it("use the user's own today when they have a timezone", () => {
    expect(latestTodayFor('America/New_York', now)).toBe('2026-11-25');
    expect(earliestTodayFor('Europe/Chisinau', now)).toBe('2026-11-26');
  });

  it('fall back to the widest bound in each direction without one', () => {
    expect(latestTodayFor(null, now)).toBe('2026-11-26');
    expect(earliestTodayFor(undefined, now)).toBe('2026-11-25');
  });
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-23T00:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('isValidDate', () => {
  it('returns true for valid Date objects', () => {
    expect(isValidDate(new Date('2026-03-23T00:00:00.000Z'))).toBe(true);
    expect(isValidDate(new Date())).toBe(true);
  });

  it('returns false for invalid Date objects', () => {
    expect(isValidDate(new Date('invalid-date'))).toBe(false);
  });

  it('returns false for non-Date values', () => {
    expect(isValidDate(undefined)).toBe(false);
    expect(isValidDate(null)).toBe(false);
    expect(isValidDate('2026-03-23T00:00:00.000Z')).toBe(false);
    expect(isValidDate(123)).toBe(false);
    expect(isValidDate({})).toBe(false);
  });
});

describe('currentDateString', () => {
  it('returns today in local time when timezone is omitted', () => {
    const now = new Date();
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(currentDateString()).toBe(expected);
  });

  it('supports fixed UTC offset strings', () => {
    vi.setSystemTime(new Date('2026-03-23T23:30:00.000Z'));

    expect(currentDateString('+2')).toBe('2026-03-24');
    expect(currentDateString('-3')).toBe('2026-03-23');
  });

  it('falls back to local date for an invalid IANA timezone', () => {
    expect(currentDateString('Invalid/Timezone')).toBe(currentDateString());
  });

  it('reads the date at a given moment instead of the clock', () => {
    const at = new Date('2026-11-22T23:30:00.000Z');
    expect(currentDateString('+2', at)).toBe('2026-11-23');
    expect(currentDateString('Pacific/Auckland', at)).toBe('2026-11-23');
    expect(currentDateString('America/New_York', at)).toBe('2026-11-22');
  });
});

describe('dateStringDaysAgo', () => {
  it('returns the same date when daysAgo is 0', () => {
    expect(dateStringDaysAgo(0, '+0')).toBe('2026-03-23');
  });

  it('subtracts days correctly within the same month', () => {
    expect(dateStringDaysAgo(7, '+0')).toBe('2026-03-16');
  });

  it('crosses month/year boundaries correctly', () => {
    vi.setSystemTime(new Date('2026-01-02T12:00:00.000Z'));
    expect(dateStringDaysAgo(3, '+0')).toBe('2025-12-30');
  });

  it('respects timezone when computing the reference current date', () => {
    vi.setSystemTime(new Date('2026-03-23T12:30:00.000Z'));
    // In +14 timezone current date is 2026-03-24, so one day ago is 2026-03-23.
    expect(dateStringDaysAgo(1, '+14')).toBe('2026-03-23');
  });
});

describe('addMinutes', () => {
  it('adds minutes to a date', () => {
    const date = new Date('2026-03-23T00:00:00.000Z');
    const result = addMinutes(date, 30);
    expect(result.getTime()).toBe(new Date('2026-03-23T00:30:00.000Z').getTime());
  });

  it('handles negative minutes', () => {
    const date = new Date('2026-03-23T00:00:00.000Z');
    const result = addMinutes(date, -15);
    expect(result.getTime()).toBe(new Date('2026-03-22T23:45:00.000Z').getTime());
  });
});

describe('addHours', () => {
  it('adds hours to a date', () => {
    const date = new Date('2026-03-23T00:00:00.000Z');
    const result = addHours(date, 2);
    expect(result.getTime()).toBe(new Date('2026-03-23T02:00:00.000Z').getTime());
  });

  it('handles negative hours', () => {
    const date = new Date('2026-03-23T00:00:00.000Z');
    const result = addHours(date, -1);
    expect(result.getTime()).toBe(new Date('2026-03-22T23:00:00.000Z').getTime());
  });
});

describe('toUTCDateStr', () => {
  it('formats a UTC midnight date as YYYY-MM-DD', () => {
    expect(toUTCDateStr(new Date('2026-03-23T00:00:00.000Z'))).toBe('2026-03-23');
  });

  it('uses UTC components, not local time', () => {
    // 2026-01-01T00:30:00Z is still Jan 1 in UTC
    expect(toUTCDateStr(new Date('2026-01-01T00:30:00.000Z'))).toBe('2026-01-01');
  });

  it('does not bleed into the next day for late-UTC times', () => {
    expect(toUTCDateStr(new Date('2026-12-31T23:59:59.000Z'))).toBe('2026-12-31');
  });
});

describe('addDays', () => {
  it('adds positive days', () => {
    expect(toUTCDateStr(addDays(new Date('2026-03-23T00:00:00.000Z'), 1))).toBe('2026-03-24');
  });

  it('subtracts days with negative n', () => {
    expect(toUTCDateStr(addDays(new Date('2026-03-23T00:00:00.000Z'), -1))).toBe('2026-03-22');
  });

  it('crosses month boundaries', () => {
    expect(toUTCDateStr(addDays(new Date('2026-01-31T00:00:00.000Z'), 1))).toBe('2026-02-01');
  });

  it('crosses year boundaries', () => {
    expect(toUTCDateStr(addDays(new Date('2026-12-31T00:00:00.000Z'), 1))).toBe('2027-01-01');
  });

  it('does not mutate the original date', () => {
    const original = new Date('2026-03-23T00:00:00.000Z');
    addDays(original, 5);
    expect(toUTCDateStr(original)).toBe('2026-03-23');
  });
});

describe('getISOWeek', () => {
  it('returns week 1 for 2026-01-01 (Thursday)', () => {
    expect(getISOWeek(new Date('2026-01-01T00:00:00.000Z'))).toBe(1);
  });

  it('returns week 53 for 2026-12-31 (Thursday — last week of 2026)', () => {
    expect(getISOWeek(new Date('2026-12-31T00:00:00.000Z'))).toBe(53);
  });

  it('returns week 1 for 2024-01-01 (Monday)', () => {
    expect(getISOWeek(new Date('2024-01-01T00:00:00.000Z'))).toBe(1);
  });

  it('returns correct week mid-year', () => {
    // 2026-04-06 is a Monday — start of week 15
    expect(getISOWeek(new Date('2026-04-06T00:00:00.000Z'))).toBe(15);
    // 2026-04-12 is a Sunday — end of week 15
    expect(getISOWeek(new Date('2026-04-12T00:00:00.000Z'))).toBe(15);
    // 2026-04-13 is a Monday — start of week 16
    expect(getISOWeek(new Date('2026-04-13T00:00:00.000Z'))).toBe(16);
  });

  it('handles Sunday as end of week (not start)', () => {
    // 2026-03-29 is a Sunday — end of week 13
    expect(getISOWeek(new Date('2026-03-29T00:00:00.000Z'))).toBe(13);
    // 2026-03-30 is a Monday — start of week 14
    expect(getISOWeek(new Date('2026-03-30T00:00:00.000Z'))).toBe(14);
  });
});

describe('getLastMonthStart', () => {
  it('returns first day of previous month in UTC', () => {
    const reference = new Date('2026-04-15T10:30:00.000Z');
    expect(toUTCDateStr(getLastMonthStart(reference))).toBe('2026-03-01');
  });

  it('crosses year boundary', () => {
    const reference = new Date('2026-01-10T12:00:00.000Z');
    expect(toUTCDateStr(getLastMonthStart(reference))).toBe('2025-12-01');
  });
});

describe('shiftMonthStart', () => {
  it('moves month start forward by one month', () => {
    expect(toUTCDateStr(shiftMonthStart(new Date('2026-03-01T00:00:00.000Z'), 1))).toBe('2026-04-01');
  });

  it('moves month start backward by one month', () => {
    expect(toUTCDateStr(shiftMonthStart(new Date('2026-03-01T00:00:00.000Z'), -1))).toBe('2026-02-01');
  });

  it('drops the day of month', () => {
    expect(toUTCDateStr(shiftMonthStart(new Date('2026-03-15T00:00:00.000Z'), 1))).toBe('2026-04-01');
  });
});

describe('addMonthsKeepDay', () => {
  const shift = (date: string, n: number) => toUTCDateStr(addMonthsKeepDay(new Date(date), n));

  it('keeps the day of month', () => {
    expect(shift('2024-01-15', 1)).toBe('2024-02-15');
    expect(shift('2024-01-15', 23)).toBe('2025-12-15');
    expect(shift('2024-03-15', -3)).toBe('2023-12-15');
  });

  it("clamps to the target month's last day", () => {
    expect(shift('2026-01-31', 1)).toBe('2026-02-28');
    expect(shift('2024-01-31', 1)).toBe('2024-02-29');
    expect(shift('2026-03-31', 1)).toBe('2026-04-30');
    expect(shift('2026-05-31', -3)).toBe('2026-02-28');
  });

  it('does not drift once clamped: each payment is derived from the first one', () => {
    expect(shift('2026-01-31', 2)).toBe('2026-03-31');
    expect(shift('2026-01-30', 1)).toBe('2026-02-28');
    expect(shift('2026-01-30', 2)).toBe('2026-03-30');
  });

  it('gives a 24-month loan schedule from 2024-01-01 ending 2025-12-01', () => {
    const rows = Array.from({ length: 24 }, (_, i) => shift('2024-01-01', i));
    expect(rows[0]).toBe('2024-01-01');
    expect(rows[12]).toBe('2025-01-01');
    expect(rows[23]).toBe('2025-12-01');
    expect(new Set(rows).size).toBe(24);
  });

  it('keeps the time of day and does not mutate the input', () => {
    const d = new Date('2026-01-31T10:30:00.000Z');
    expect(addMonthsKeepDay(d, 1).toISOString()).toBe('2026-02-28T10:30:00.000Z');
    expect(d.toISOString()).toBe('2026-01-31T10:30:00.000Z');
  });
});

describe('shiftDateStr', () => {
  it('moves forward and back across month, year and leap-day boundaries', () => {
    expect(shiftDateStr('2026-08-01', -1)).toBe('2026-07-31');
    expect(shiftDateStr('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDateStr('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftDateStr('2026-08-01', 0)).toBe('2026-08-01');
  });

  it('steps whole weeks, as the calorie week navigation does', () => {
    expect(shiftDateStr('2026-08-03', -7)).toBe('2026-07-27');
    expect(shiftDateStr('2026-07-27', 7)).toBe('2026-08-03');
  });

  // The Hub used to shift via local noon + local date; across DST changes that gives the same dates.
  it('is unaffected by DST changes (EU and US, spring and autumn)', () => {
    expect(shiftDateStr('2026-03-28', 1)).toBe('2026-03-29');
    expect(shiftDateStr('2026-03-29', 1)).toBe('2026-03-30');
    expect(shiftDateStr('2026-10-25', -1)).toBe('2026-10-24');
    expect(shiftDateStr('2026-10-24', 2)).toBe('2026-10-26');
    expect(shiftDateStr('2026-03-08', 1)).toBe('2026-03-09');
    expect(shiftDateStr('2026-11-01', -1)).toBe('2026-10-31');
  });
});

describe('monthLabel', () => {
  it('formats month start as Month YYYY', () => {
    expect(monthLabel(new Date('2026-03-01T00:00:00.000Z'))).toBe('March 2026');
  });
});

describe('getLastMonday', () => {
  it('returns Monday of previous week for a mid-week reference date', () => {
    const reference = new Date('2026-04-15T10:30:00.000Z'); // Wednesday
    expect(toUTCDateStr(getLastMonday(reference))).toBe('2026-04-06');
  });

  it('returns previous Monday when reference date is Monday', () => {
    const reference = new Date('2026-04-13T10:30:00.000Z');
    expect(toUTCDateStr(getLastMonday(reference))).toBe('2026-04-06');
  });

  it('handles Sunday correctly as end of week', () => {
    const reference = new Date('2026-04-12T10:30:00.000Z');
    expect(toUTCDateStr(getLastMonday(reference))).toBe('2026-03-30');
  });
});

describe('isoWeekAndYear', () => {
  it('returns ISO week and ISO week-year', () => {
    expect(isoWeekAndYear(new Date('2021-01-01T00:00:00.000Z'))).toEqual({ week: 53, year: 2020 });
  });

  it('returns expected week/year mid-year', () => {
    expect(isoWeekAndYear(new Date('2026-04-13T00:00:00.000Z'))).toEqual({ week: 16, year: 2026 });
  });
});

describe('weekLabel', () => {
  it('formats ISO week label', () => {
    expect(weekLabel(new Date('2026-04-13T00:00:00.000Z'))).toBe('Week 16, 2026');
  });
});

describe('calendarDays', () => {
  it('returns array of date strings between start and end dates', () => {
    const start = new Date('2026-03-01T00:00:00.000Z');
    const end = new Date('2026-03-05T00:00:00.000Z');
    expect(calendarDays(start, end)).toEqual(['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05']);
  });

  it('handles same start and end date', () => {
    const date = new Date('2026-03-01T00:00:00.000Z');
    expect(calendarDays(date, date)).toEqual(['2026-03-01']);
  });

  it('handles end date before start date by returning empty array', () => {
    const start = new Date('2026-03-05T00:00:00.000Z');
    const end = new Date('2026-03-01T00:00:00.000Z');
    expect(calendarDays(start, end)).toEqual([]);
  });
});

describe('dateToString', () => {
  it('formats date as YYYY-MM-DD by default', () => {
    expect(dateToString(new Date('2026-03-23T00:00:00.000Z'))).toBe('2026-03-23');
  });

  it('formats date as MM/DD/YYYY', () => {
    expect(dateToString(new Date('2026-03-23T00:00:00.000Z'), 'MM/DD/YYYY')).toBe('03/23/2026');
  });

  it('formats date as YYYY-MM', () => {
    expect(dateToString(new Date('2026-03-23T00:00:00.000Z'), 'YYYY-MM')).toBe('2026-03');
  });
});

describe('formatMonthShortStr', () => {
  it('formats a YYYY-MM string as a short month name', () => {
    expect(formatMonthShortStr('2026-05')).toBe('May');
    expect(formatMonthShortStr('2026-01')).toBe('Jan');
    expect(formatMonthShortStr('2025-12')).toBe('Dec');
  });

  it('appends a two-digit year when asked', () => {
    expect(formatMonthShortStr('2026-05', true)).toBe('May 26');
    expect(formatMonthShortStr('2025-12', true)).toBe('Dec 25');
  });

  it('does not drift across the UTC month boundary', () => {
    expect(formatMonthShortStr('2026-03')).toBe('Mar');
  });
});

describe('yearMonthRange', () => {
  it('caps the ongoing year at the current month', () => {
    // System time is fixed to 2026-03-23 by the suite-level beforeEach.
    expect(yearMonthRange(2026)).toEqual({ monthFrom: '2026-01', monthTo: '2026-03' });
  });

  it('returns the full span for a past year', () => {
    expect(yearMonthRange(2024)).toEqual({ monthFrom: '2024-01', monthTo: '2024-12' });
  });

  it('returns the full span for a future year', () => {
    expect(yearMonthRange(2030)).toEqual({ monthFrom: '2030-01', monthTo: '2030-12' });
  });

  it('honours an explicit reference date', () => {
    expect(yearMonthRange(2025, new Date('2025-11-05T00:00:00.000Z'))).toEqual({
      monthFrom: '2025-01',
      monthTo: '2025-11',
    });
  });
});

describe('buildMonthGridDays', () => {
  it('pads a month that starts on a Saturday back to the preceding Monday', () => {
    const days = buildMonthGridDays('2026-08');
    expect(days[0]!.date).toBe('2026-07-27');
    expect(days[0]!.inMonth).toBe(false);
    expect(days.find(d => d.date === '2026-08-01')!.inMonth).toBe(true);
  });

  it('pads a month that ends on a Monday forward to the following Sunday', () => {
    const days = buildMonthGridDays('2026-08');
    expect(days[days.length - 1]!.date).toBe('2026-09-06');
    expect(days[days.length - 1]!.inMonth).toBe(false);
    expect(days.find(d => d.date === '2026-08-31')!.inMonth).toBe(true);
  });

  it('always returns a whole number of 7-day weeks', () => {
    expect(buildMonthGridDays('2026-08')).toHaveLength(42);
    // February 2026 starts on a Sunday (max leading pad) and has 28 days — 5 weeks, not 6.
    expect(buildMonthGridDays('2026-02')).toHaveLength(35);
  });

  it('marks every day exactly once as in-month or padding, with no gaps or duplicates', () => {
    const days = buildMonthGridDays('2026-02');
    const dates = days.map(d => d.date);
    expect(new Set(dates).size).toBe(dates.length);
    const inMonthDates = days.filter(d => d.inMonth).map(d => d.date);
    expect(inMonthDates).toHaveLength(28);
    expect(inMonthDates[0]).toBe('2026-02-01');
    expect(inMonthDates[inMonthDates.length - 1]).toBe('2026-02-28');
  });
});

describe('monthEndStr', () => {
  it('returns the last day of the month, leap years included', () => {
    expect(monthEndStr('2026-02')).toBe('2026-02-28');
    expect(monthEndStr('2028-02')).toBe('2028-02-29');
    expect(monthEndStr('2026-12')).toBe('2026-12-31');
  });
});

describe('isIsoDateStr', () => {
  it('accepts real YYYY-MM-DD dates only', () => {
    expect(isIsoDateStr('2028-02-29')).toBe(true);
    expect(isIsoDateStr('2026-02-29')).toBe(false);
    expect(isIsoDateStr('2026-13-01')).toBe(false);
    expect(isIsoDateStr('2026-1-01')).toBe(false);
  });
});

describe('weekStartStr', () => {
  it('returns the Monday of the week a date falls in, the date itself on a Monday', () => {
    expect(weekStartStr('2026-10-22')).toBe('2026-10-19'); // Thursday
    expect(weekStartStr('2026-10-25')).toBe('2026-10-19'); // Sunday
    expect(weekStartStr('2026-10-19')).toBe('2026-10-19');
    expect(weekStartStr('2026-11-01')).toBe('2026-10-26'); // across a month boundary
  });
});

describe('formatDateRangeStr', () => {
  it('names the year once within a year, and both across years', () => {
    expect(formatDateRangeStr('2026-01-05', '2026-03-31')).toBe('Jan 5 – Mar 31');
    expect(formatDateRangeStr('2026-01-05', '2026-03-31', true)).toBe('Jan 5 – Mar 31, 2026');
    expect(formatDateRangeStr('2025-01-01', '2026-12-31', true)).toBe('Jan 1, 2025 – Dec 31, 2026');
  });
});

describe('formatWeekRangeStr', () => {
  it('formats the week, with the year when asked', () => {
    expect(formatWeekRangeStr('2026-06-01')).toBe('Jun 1 – Jun 7');
    expect(formatWeekRangeStr('2026-06-01', true)).toBe('Jun 1 – Jun 7, 2026');
  });

  // Read "Dec 28 – Jan 3, 2026": the January days are in 2027.
  it('names both years for a week across New Year', () => {
    expect(formatWeekRangeStr('2026-12-28', true)).toBe('Dec 28, 2026 – Jan 3, 2027');
    expect(formatWeekRangeStr('2026-12-28')).toBe('Dec 28 – Jan 3');
  });
});

describe('formatDayHeadingLong', () => {
  it('spells the weekday and month out in full', () => {
    expect(formatDayHeadingLong('2026-10-22')).toBe('Thursday 22 October');
  });
});

describe('localHour', () => {
  it('reads the hour at a given moment, in an IANA zone or a fixed offset', () => {
    const at = new Date('2026-12-19T22:30:00Z');
    expect(localHour('Europe/Chisinau', at)).toBe(0);
    expect(localHour('+2', at)).toBe(0);
    expect(localHour('-5', at)).toBe(17);
  });
});
