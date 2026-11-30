import { getMealsForDateRange } from './meals.js';
import { getCalorieProfile } from './profile.js';
import { getDayTargetsForRange } from './day-targets.js';
import { getMeasurements } from '../measurements/measurements.js';
import { findUserById } from '../users/users.js';
import {
  calculateBMR,
  calculateCalorieTargets,
  goalDirection,
  signedWeeklyRateKg,
  toUTCDateStr,
  addDays,
  getISOWeek,
  currentDateString,
  daysBetweenDateStr,
  dayTargetStatus,
  summariseTargetAdherence,
  shiftDateStr,
} from '../../utils/index.js';
import type { WeeklyReportData, DayData, WeightPoint } from '../email/templates/weekly-report/types.js';
import type {
  MonthlyReportData,
  WeekSummary,
  MeasurementSnapshot,
  MonthlyWeightPoint,
} from '../email/templates/monthly-report/types.js';
import { DayTargetStatuses, MeasurementTypes } from '../../constants/index.js';

// ─── Weekly report data ──────────────────────────────────────────────────────

/** Options for the report fetchers. */
export interface ReportDataOptions {
  /**
   * The period has ended and every day of it is judged. The worker sends at 08:00 server time,
   * when a user far west of UTC is still on the period's last day; judged by their own today,
   * that day would read "so far" in an email about a finished week or month.
   */
  periodOver?: boolean;
}

/** The date days are judged against: the day after a period that is over, else the user's own today. */
function reportToday(periodEndStr: string, timezone: string | null, periodOver: boolean): string {
  return periodOver ? shiftDateStr(periodEndStr, 1) : currentDateString(timezone);
}

/**
 * Fetches all data needed to build a weekly calorie report.
 * Returns null when no meal in the week carries a calorie count.
 */
export async function fetchWeeklyReportCaloriesData(
  userId: string,
  weekStart: Date,
  { periodOver = false }: ReportDataOptions = {},
): Promise<WeeklyReportData | null> {
  const weekEnd = addDays(weekStart, 6);
  const weekStartStr = toUTCDateStr(weekStart);
  const weekEndStr = toUTCDateStr(weekEnd);

  // One week prior for prior weight delta
  const priorWeekStartStr = toUTCDateStr(addDays(weekStart, -7));
  const priorWeekEndStr = toUTCDateStr(addDays(weekStart, -1));

  const [user, profile, meals, weightMeasurements, measurementsUpToWeekEnd, priorWeightMeasurements] =
    await Promise.all([
      findUserById(userId),
      getCalorieProfile(userId),
      getMealsForDateRange(userId, weekStartStr, weekEndStr),
      getMeasurements(userId, {
        typeKey: MeasurementTypes.Weight,
        dateFrom: weekStartStr,
        dateTo: weekEndStr,
        limit: 20,
      }),
      getMeasurements(userId, {
        dateTo: weekEndStr,
        limit: 500,
      }),
      getMeasurements(userId, {
        typeKey: MeasurementTypes.Weight,
        dateFrom: priorWeekStartStr,
        dateTo: priorWeekEndStr,
        limit: 7,
      }),
    ]);

  if (!user) return null;
  if (meals.length === 0) return null;
  // The in-app preview can show the week in progress; today and later are shown but not judged.
  const today = reportToday(weekEndStr, user.timezone, periodOver);

  // Build daily aggregates (Mon=0 … Sun=6)
  const dayMap = new Map<string, { kcal: number; protein: number; carbs: number; fat: number }>();
  for (const meal of meals) {
    const existing = dayMap.get(meal.date) ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    dayMap.set(meal.date, {
      kcal: existing.kcal + (meal.kcal ?? 0),
      protein: existing.protein + (meal.protein ?? 0),
      carbs: existing.carbs + (meal.carbs ?? 0),
      fat: existing.fat + (meal.fat ?? 0),
    });
  }
  // No finished day with calories — none carries a count, or only today is logged: there is no
  // logged day to judge, and a report built anyway reads "On track · Exactly on target" across zero
  // logged days. Finished days only, as the monthly report decides it.
  if (![...dayMap].some(([date, d]) => date < today && Math.round(d.kcal) > 0)) return null;

  // Latest value per measurement type up to week end. Rows arrive newest first, so the first one
  // seen for a type wins. Built before the day loop, because every day's target derives from the
  // latest weight.
  const latestMeasurements: Record<string, number | null> = {};
  for (const m of measurementsUpToWeekEnd) {
    if (latestMeasurements[m.typeKey] === undefined) {
      latestMeasurements[m.typeKey] = m.value;
    }
  }
  const latestWeight = latestMeasurements[MeasurementTypes.Weight] ?? null;
  // Frozen days as stored, so a goal changed since doesn't re-judge them; the rest against the same
  // profile and week-end weight as the rest of the report.
  const dayTargets = await getDayTargetsForRange(userId, weekStartStr, weekEndStr, { profile, weightKg: latestWeight });

  // BMR / TDEE — use latest weight measurement
  const bmr = calculateBMR(profile?.age ?? null, profile?.sex ?? null, profile?.heightCm ?? null, latestWeight);
  const targets = calculateCalorieTargets({
    age: profile?.age ?? null,
    sex: profile?.sex ?? null,
    heightCm: profile?.heightCm ?? null,
    weightKg: latestWeight,
    activityLevel: profile?.activityLevel ?? null,
    goalType: profile?.goalType ?? null,
    goalWeeklyRateKg: profile?.goalWeeklyRateKg ?? null,
    goalMinCalories: profile?.goalMinCalories ?? null,
    goalMaxCalories: profile?.goalMaxCalories ?? null,
  });

  const goalMaxCalories = profile?.goalMaxCalories ?? targets.maxCalories ?? 2000;
  const goalMinCalories = profile?.goalMinCalories ?? targets.minCalories ?? 1200;
  const tdee = targets.tdee ?? bmr ?? 2000;

  const days: DayData[] = [];
  for (let i = 0; i < 7; i++) {
    const date = toUTCDateStr(addDays(weekStart, i));
    const agg = dayMap.get(date);
    // The same per-day rule every Hub screen uses, so a gym day is judged against its own
    // raised ceiling here too rather than against a flat weekly figure.
    const range = dayTargets.get(date)!;
    const kcal = Math.round(agg?.kcal ?? 0);
    days.push({
      date,
      kcal,
      protein: agg?.protein ?? 0,
      carbs: agg?.carbs ?? 0,
      fat: agg?.fat ?? 0,
      // Meals with no calorie count are not a zero-calorie day. Treating them as logged
      // dragged the week's average down, counted the day as "on target" for eating nothing,
      // and produced a weekend-vs-weekday drift of thousands of kcal off a single blank entry.
      hasData: kcal > 0,
      target: range.target ?? goalMaxCalories,
      // The same fallback as the monthly report, so both emails judge a day alike.
      min: range.min ?? profile?.goalMinCalories ?? targets.minCalories ?? null,
      inProgress: date >= today,
    });
  }

  // Weight points (sorted by date asc)
  const weightPoints: WeightPoint[] = weightMeasurements
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(m => ({ date: m.date, value: m.value }));

  // Prior week latest weight
  const priorWeekWeight =
    priorWeightMeasurements.length > 0
      ? priorWeightMeasurements.sort((a, b) => b.date.localeCompare(a.date))[0]!.value
      : null;

  return {
    weekStart,
    weekEnd,
    weekNumber: getISOWeek(weekStart),
    year: weekStart.getUTCFullYear(),
    goalMaxCalories,
    goalMinCalories,
    // Signed for projection arithmetic only; direction is judged by goalDirection, which survives an unset rate.
    // No fallback rate either: inventing 0.5 kg/week for a profile that never set one had the
    // report projecting a weight change the user never asked for.
    goalWeeklyRateKg: signedWeeklyRateKg(profile?.goalType ?? null, profile?.goalWeeklyRateKg ?? null),
    goalDirection: goalDirection(profile?.goalType ?? null),
    bmr: Math.round(bmr ?? tdee),
    tdee: Math.round(tdee),
    days,
    weightPoints,
    latestMeasurements,
    priorWeekWeight,
    asOf: weekEndStr >= today ? today : undefined,
    userEmail: user.email,
  };
}

// ─── Monthly report data ─────────────────────────────────────────────────────

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Fetches all data needed to build a monthly calorie report.
 * Returns null when no finished day of the month has a logged meal.
 */
export async function fetchMonthlyReportCaloriesData(
  userId: string,
  monthStart: Date,
  { periodOver = false }: ReportDataOptions = {},
): Promise<MonthlyReportData | null> {
  const year = monthStart.getUTCFullYear();
  const month = monthStart.getUTCMonth() + 1; // 1-12
  const daysInMonth = getDaysInMonth(year, month);
  const monthEnd = new Date(Date.UTC(year, month - 1, daysInMonth));
  const monthStartStr = toUTCDateStr(monthStart);
  const monthEndStr = toUTCDateStr(monthEnd);

  const [user, profile, meals, weightMeasurements, allMeasurements] = await Promise.all([
    findUserById(userId),
    getCalorieProfile(userId),
    getMealsForDateRange(userId, monthStartStr, monthEndStr),
    getMeasurements(userId, {
      typeKey: MeasurementTypes.Weight,
      dateFrom: monthStartStr,
      dateTo: monthEndStr,
      limit: 62,
    }),
    getMeasurements(userId, { dateFrom: monthStartStr, dateTo: monthEndStr, limit: 500 }),
  ]);

  if (!user) return null;
  const today = reportToday(monthEndStr, user.timezone, periodOver);

  // Aggregate per day
  const dayMap = new Map<string, { kcal: number; protein: number; carbs: number; fat: number }>();
  for (const meal of meals) {
    const existing = dayMap.get(meal.date) ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    dayMap.set(meal.date, {
      kcal: existing.kcal + (meal.kcal ?? 0),
      protein: existing.protein + (meal.protein ?? 0),
      carbs: existing.carbs + (meal.carbs ?? 0),
      fat: existing.fat + (meal.fat ?? 0),
    });
  }
  // No finished day with calories (only today logged, say): every figure would be a zero across zero days.
  if (![...dayMap].some(([date, d]) => date < today && Math.round(d.kcal) > 0)) return null;

  // BMR / TDEE
  const latestWeight =
    weightMeasurements.length > 0 ? weightMeasurements.sort((a, b) => b.date.localeCompare(a.date))[0]!.value : null;
  // Each day against its own ceiling (gym-day bonus included); frozen days as stored.
  const dayTargets = await getDayTargetsForRange(userId, monthStartStr, monthEndStr, {
    profile,
    weightKg: latestWeight,
  });

  const bmr = calculateBMR(profile?.age ?? null, profile?.sex ?? null, profile?.heightCm ?? null, latestWeight);
  const targets = calculateCalorieTargets({
    age: profile?.age ?? null,
    sex: profile?.sex ?? null,
    heightCm: profile?.heightCm ?? null,
    weightKg: latestWeight,
    activityLevel: profile?.activityLevel ?? null,
    goalType: profile?.goalType ?? null,
    goalWeeklyRateKg: profile?.goalWeeklyRateKg ?? null,
    goalMinCalories: profile?.goalMinCalories ?? null,
    goalMaxCalories: profile?.goalMaxCalories ?? null,
  });

  const goalMaxCalories = profile?.goalMaxCalories ?? targets.maxCalories ?? 2000;
  const tdee = targets.tdee ?? bmr ?? 2000;

  /*
   * Judged by the rule Progress uses (`summariseTargetAdherence`), so the report and the Progress
   * tab give the same month the same numbers. It used to count today's half-eaten day, call any day
   * under the ceiling "on target" (a floor-breaking 600 kcal day included), measure the streak as
   * days logged rather than days on target, and take the deficit from one flat ceiling.
   */
  const finishedDays = Math.min(daysInMonth, Math.max(0, daysBetweenDateStr(monthStartStr, today)));
  const days = [...dayTargets.entries()].map(([date, range]) => {
    const agg = dayMap.get(date);
    return {
      date,
      kcal: Math.round(agg?.kcal ?? 0),
      protein: agg?.protein ?? 0,
      carbs: agg?.carbs ?? 0,
      fat: agg?.fat ?? 0,
      mealCount: agg ? 1 : 0,
      // The same flat fallback as the rest of the report when a day has no range of its own.
      target: range.target ?? goalMaxCalories,
      min: range.min ?? profile?.goalMinCalories ?? targets.minCalories ?? null,
    };
  });
  // Counts, streak and average intake come from the shared rule. The macro averages and the
  // deficit, which it doesn't compute, use the days it judged.
  const adherence = summariseTargetAdherence(days, today, null);
  const judged = days.filter(d => d.date < today && dayTargetStatus(d) !== DayTargetStatuses.NotLogged);
  const average = (pick: (d: (typeof judged)[number]) => number) =>
    judged.reduce((s, d) => s + pick(d), 0) / judged.length;
  const avgCarbs = average(d => d.carbs);
  const avgProtein = average(d => d.protein);
  const avgFat = average(d => d.fat);
  // Each day against its own ceiling, gym-day bonus included.
  const monthlyDeficit = judged.reduce((s, d) => s + d.target - d.kcal, 0);
  const finishedLogged = new Set(judged.map(d => d.date));

  // Week-by-week breakdown
  const weeks: WeekSummary[] = [];
  let weekStart = new Date(monthStart);
  // Align to Monday of the week containing month start
  const dayOfWeek = weekStart.getUTCDay(); // 0=Sun
  const daysBack = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  weekStart = addDays(weekStart, -daysBack);

  while (weekStart <= monthEnd) {
    const weekEnd = addDays(weekStart, 6);
    const effectiveStart = weekStart < monthStart ? monthStart : weekStart;
    const effectiveEnd = weekEnd > monthEnd ? monthEnd : weekEnd;

    let weekKcal = 0;
    let weekDaysWithData = 0;
    const current = new Date(effectiveStart);
    while (current <= effectiveEnd) {
      const dateStr = toUTCDateStr(current);
      const agg = finishedLogged.has(dateStr) ? dayMap.get(dateStr) : undefined;
      if (agg) {
        weekKcal += agg.kcal;
        weekDaysWithData++;
      }
      current.setUTCDate(current.getUTCDate() + 1);
    }

    const startLabel = effectiveStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const endLabel = effectiveEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

    weeks.push({
      label: `${startLabel}\u2013${endLabel}`,
      avgDailyKcal: weekDaysWithData > 0 ? Math.round(weekKcal / weekDaysWithData) : 0,
      hasData: weekDaysWithData > 0,
    });

    weekStart = addDays(weekEnd, 1);
  }

  // Weight trend
  const weightPoints: MonthlyWeightPoint[] = weightMeasurements
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(m => ({ date: m.date, value: m.value }));

  // Body composition: start and end of month
  function getSnapshot(dateStr: string): MeasurementSnapshot {
    const byType = new Map<string, { value: number; date: string }>();
    // Find nearest measurement at or before dateStr for each type
    for (const m of allMeasurements) {
      if (m.date <= dateStr) {
        const existing = byType.get(m.typeKey);
        if (existing === undefined || m.date > existing.date) {
          byType.set(m.typeKey, { value: m.value, date: m.date });
        }
      }
    }
    return {
      weight: byType.get(MeasurementTypes.Weight)?.value ?? null,
      bodyFat: byType.get(MeasurementTypes.BodyFat)?.value ?? null,
      waist: byType.get(MeasurementTypes.Waist)?.value ?? null,
      chest: byType.get(MeasurementTypes.Chest)?.value ?? null,
      neck: byType.get(MeasurementTypes.Neck)?.value ?? null,
    };
  }

  const startMeasurements = getSnapshot(monthStartStr);
  // A month in progress is snapshotted as of today, not as of a date that has not come yet.
  const endMeasurements = getSnapshot(monthEndStr < today ? monthEndStr : today);

  const monthLabel = monthStart.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  return {
    monthStart,
    monthEnd,
    monthLabel,
    year,
    totalDaysInMonth: daysInMonth,
    finishedDays: finishedDays < daysInMonth ? finishedDays : undefined,
    daysLogged: adherence.loggedDays,
    longestStreak: adherence.bestStreak,
    goalMaxCalories,
    // Signed for projection arithmetic only; direction is judged by goalDirection, which survives an unset rate.
    // No fallback rate either: inventing 0.5 kg/week for a profile that never set one had the
    // report projecting a weight change the user never asked for.
    goalWeeklyRateKg: signedWeeklyRateKg(profile?.goalType ?? null, profile?.goalWeeklyRateKg ?? null),
    goalDirection: goalDirection(profile?.goalType ?? null),
    bmr: Math.round(bmr ?? tdee),
    tdee: Math.round(tdee),
    avgDailyKcal: adherence.avgKcal ?? 0,
    daysOnTarget: adherence.onTargetDays,
    monthlyDeficit,
    avgCarbs,
    avgProtein,
    avgFat,
    weeks,
    weightPoints,
    startMeasurements,
    endMeasurements,
    userEmail: user.email,
  };
}
