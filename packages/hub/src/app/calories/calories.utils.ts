import type { FavouriteMeal, MealLog } from '@my-hub/shared/types';
import type { RecentMealSuggestion } from '@my-hub/shared/services';
import { DayTargetStatuses, type DayTargetStatus, type MealType } from '@my-hub/shared/constants';
import {
  buildWeightTrend,
  dailyGoalDeltaKg,
  daysBetweenDateStr,
  goalJourney,
  projectGoalDate,
  projectedWeightOn,
  resolveGoalAnchor,
  shiftDateStr,
  trendOn,
  trendRateKgPerWeek,
  type GoalAnchor,
  type GoalJourney,
  type WeightSample,
} from '@my-hub/shared/utils';

/** A weight entry, reduced to what the goal-progress maths needs. */
export type WeightPoint = WeightSample;

/** A YYYY-MM-DD date as epoch milliseconds at UTC midnight, for plotting on a numeric time axis. */
export function dateToTs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

/**
 * Evenly spaced tick positions across a time axis, inclusive of both ends.
 *
 * The axis domain is the selected window rather than the data, so ticks have to be generated from
 * the domain too — deriving them from the points would put the last tick at the last weigh-in and
 * hide the fact that the rest of the window is empty.
 */
export function timeAxisTicks(startTs: number, endTs: number, count = 6): number[] {
  if (!(endTs > startTs) || count < 2) return [startTs];
  const step = (endTs - startTs) / (count - 1);
  return Array.from({ length: count }, (_, i) => Math.round(startTs + step * i));
}

/** A tick's label, e.g. "Oct 26": month and day, in UTC to match how the timestamps were built. */
export function formatAxisDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * A YYYY-MM-DD date for running text, e.g. "Sep 5" (or "Sat, Sep 5" with `weekday`), with the year
 * added only when it isn't this one ("Sep 5, 2025") — a reading from last June read as this June.
 */
export function formatMonthDay(date: string, { weekday = false, now = new Date() } = {}): string {
  const sameYear = date.slice(0, 4) === String(now.getFullYear());
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: weekday ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
    timeZone: 'UTC',
  });
}

/** One plotted day on the goal-progress chart. */
export interface GoalProgressPoint {
  date: string;
  /** Epoch ms — the x position, so gaps between weigh-ins render to scale. */
  ts: number;
  label: string;
  /** What the scale said, plotted faintly so the reading is still visible. */
  actual: number;
  /** The smoothed weight — what the goal is actually judged on. */
  trend: number;
  /** The cumulative goal line on this date. */
  projected: number;
}

/** Everything the goal-progress card renders, derived in one pass. */
export interface GoalProgressView {
  points: GoalProgressPoint[];
  anchor: GoalAnchor;
  /** Smoothed weight at the most recent weigh-in — the figure to compare against the goal. */
  currentTrendKg: number;
  /** The most recent raw weigh-in, shown alongside so the card matches the scale. */
  currentActualKg: number;
  /** Where the goal line sits today, however long ago the last weigh-in was. */
  projectedTodayKg: number;
  /** Trend minus projection: negative is below the line. */
  deltaKg: number;
  /** Total change since the anchor, on the trend. */
  totalChangeKg: number;
  /** The rate actually being achieved, or null before there are two weigh-ins to fit. */
  actualRateKgPerWeek: number | null;
  /** The goal's own rate, signed to match `actualRateKgPerWeek`. */
  goalRateKgPerWeek: number;
  /** Trend movement over the last seven days — the week in isolation, as secondary context. */
  weeklyChangeKg: number | null;
  /** Distance covered towards a target weight, or null when no usable target is set. */
  journey: GoalJourney | null;
  /** When the target is reached at the rate actually being achieved. */
  etaAtActualRate: string | null;
  /** When the plan said the target would be reached. */
  etaAtGoalRate: string | null;
  /**
   * The selected window's bounds as epoch ms. The chart's x-domain, not the data's extent: a
   * window whose earlier half holds no weigh-ins must read as empty rather than silently
   * shrinking to fit what there is.
   */
  windowStartTs: number;
  windowEndTs: number;
  /** Weigh-ins in the window. Below two, a slope and a trend line say nothing. */
  pointCount: number;
  /** Days between the window's start and its first weigh-in — how much of it is empty. */
  emptyLeadingDays: number;
}

export interface GoalProgressInput {
  /** The user's full weight history, any order. Smoothing needs all of it, not just the window. */
  weightHistory: WeightPoint[];
  profile: { goalStartDate?: string | null; goalStartWeightKg?: number | null } | null | undefined;
  goalType: string | null;
  goalWeeklyRateKg: number | null;
  /** Optional finish line. Absent leaves the goal an open-ended rate, as before. */
  goalTargetWeightKg?: number | null;
  /** Earliest date to plot. Anything before it still feeds the trend, it just isn't drawn. */
  windowStart: string;
  /** Today as YYYY-MM-DD, passed in so the maths stays pure and testable. */
  today: string;
}

/**
 * Builds the goal-progress chart and its headline figures.
 *
 * Two things make this differ from a plain week view, and both are deliberate:
 *
 * 1. The projection runs from a fixed anchor (see `resolveGoalAnchor`), not from the current
 *    week's first weigh-in. A week that ends over target stays over target — it does not become
 *    the next week's baseline, which is what used to let a month of misses still read "on track".
 * 2. The goal is judged on the smoothed trend, not the raw reading. Daily scale noise is larger
 *    than a week of goal progress, so comparing single readings mostly compares water.
 *
 * Smoothing runs over the whole history before the window is applied, so the line entering the
 * window on the left is already warm rather than restarting at whatever that day's reading was.
 *
 * @returns null when there is no goal rate, no anchor, or no weigh-in inside the window.
 */
export function buildGoalProgressView(input: GoalProgressInput): GoalProgressView | null {
  const { weightHistory, profile, goalType, goalWeeklyRateKg, goalTargetWeightKg, windowStart, today } = input;

  const dailyDelta = dailyGoalDeltaKg(goalType, goalWeeklyRateKg);
  if (dailyDelta === null) return null;

  const anchor = resolveGoalAnchor(profile, weightHistory);
  if (!anchor) return null;

  const trend = buildWeightTrend(weightHistory);
  const windowed = trend.filter(p => p.date >= windowStart && p.date <= today);
  const latest = windowed.at(-1) ?? trend.at(-1);
  if (!latest) return null;

  const points: GoalProgressPoint[] = windowed.map(p => ({
    date: p.date,
    ts: dateToTs(p.date),
    label: p.date.slice(5),
    actual: p.value,
    trend: p.trend,
    projected: projectedWeightOn(anchor, dailyDelta, p.date),
  }));

  const projectedTodayKg = projectedWeightOn(anchor, dailyDelta, today);
  const actualRateKgPerWeek = trendRateKgPerWeek(windowed);
  const goalRateKgPerWeek = dailyDelta * 7;

  // Taken from the full trend rather than the window: a 4-week view still has seven days behind
  // its left edge, and reading the week from the window would lose them at the boundary.
  const weekAgoTrend = trendOn(trend, shiftDateStr(latest.date, -7));
  const weeklyChangeKg = weekAgoTrend === null ? null : latest.trend - weekAgoTrend;

  const journey =
    goalTargetWeightKg == null ? null : goalJourney(anchor, goalTargetWeightKg, latest.trend, Math.sign(dailyDelta));

  return {
    points,
    anchor,
    currentTrendKg: latest.trend,
    currentActualKg: latest.value,
    projectedTodayKg,
    deltaKg: latest.trend - projectedTodayKg,
    totalChangeKg: latest.trend - anchor.weightKg,
    actualRateKgPerWeek,
    goalRateKgPerWeek,
    weeklyChangeKg,
    journey,
    // Only meaningful once a target exists; without one there is no finish line to reach.
    etaAtActualRate: journey ? projectGoalDate(latest.trend, goalTargetWeightKg!, actualRateKgPerWeek, today) : null,
    etaAtGoalRate: journey ? projectGoalDate(latest.trend, goalTargetWeightKg!, goalRateKgPerWeek, today) : null,
    windowStartTs: dateToTs(windowStart),
    windowEndTs: dateToTs(today),
    pointCount: points.length,
    emptyLeadingDays: points[0]
      ? daysBetweenDateStr(windowStart, points[0].date)
      : daysBetweenDateStr(windowStart, today),
  };
}

/**
 * A goal-completion estimate as a month and year ("around Dec 2026"), or a month and day when it
 * is close enough that the day means something.
 *
 * Deliberately coarser than the underlying date: the estimate divides a noisy achieved rate into a
 * remaining distance, so printing "2026-12-02" would claim a precision the arithmetic does not
 * have. Inside a month, the day is still useful and the error is small enough to survive it.
 */
export function formatEtaDate(date: string, today: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;

  const within60Days = daysBetweenDateStr(today, date) <= 60;
  return within60Days
    ? `around ${parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
    : `around ${parsed.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`;
}

/**
 * Weekly averages of a weigh-in series, oldest first, labelled by the week's first date.
 *
 * A year of daily weigh-ins drawn point-per-day is an unreadable smear on a phone; one point per
 * week keeps the shape of the trend while staying legible. Only used above a threshold — short
 * ranges are plotted as recorded.
 */
export function averageWeeklyWeights(samples: WeightPoint[]): WeightPoint[] {
  const ordered = [...samples].sort((a, b) => a.date.localeCompare(b.date));
  const first = ordered[0];
  if (!first) return [];

  const buckets = new Map<number, { date: string; sum: number; count: number }>();
  for (const sample of ordered) {
    const week = Math.floor(daysBetweenDateStr(first.date, sample.date) / 7);
    const bucket = buckets.get(week);
    if (bucket) {
      bucket.sum += sample.value;
      bucket.count += 1;
    } else {
      buckets.set(week, { date: sample.date, sum: sample.value, count: 1 });
    }
  }

  return [...buckets.values()].map(b => ({ date: b.date, value: b.sum / b.count }));
}

export interface CalorieDonutState {
  isOver: boolean;
  isUnder: boolean;
  remaining: number | null;
  arcColor: string;
  chartData: { value: number; key: string }[];
  overflowData: { value: number; key: string }[];
}

/**
 * Derives all display state needed to render a calorie donut chart.
 * @param eaten - Total calories consumed
 * @param cap - Daily calorie cap (max target), or null if no goal set
 * @param min - Daily minimum target, or null if none
 */
export function calcCalorieDonutState(eaten: number, cap: number | null, min: number | null = null): CalorieDonutState {
  const isOver = cap !== null && eaten > cap;
  const isUnder = min !== null && eaten < min;
  const remaining = cap !== null ? Math.max(cap - eaten, 0) : null;
  // Theme tokens, not fixed hex: the light theme swaps them for darker shades that read on white.
  const arcColor = cap !== null ? (isOver ? 'var(--red)' : isUnder ? 'var(--amber)' : 'var(--green)') : 'var(--card3)';

  const chartData =
    cap !== null
      ? isOver
        ? [{ value: cap, key: 'eaten' }]
        : [
            { value: eaten, key: 'eaten' },
            { value: remaining!, key: 'remaining' },
          ]
      : [{ value: 1, key: 'empty' }];

  const overflowAmount = isOver && cap !== null ? Math.min(eaten - cap, cap) : 0;
  const overflowData =
    isOver && cap !== null
      ? [
          { value: overflowAmount, key: 'overflow' },
          { value: cap - overflowAmount, key: 'overflow-empty' },
        ]
      : [
          { value: 0, key: 'overflow' },
          { value: 0, key: 'overflow-empty' },
        ];

  return {
    isOver,
    isUnder,
    remaining,
    arcColor,
    chartData,
    overflowData,
  };
}

export interface MacroCalorieSplit {
  proteinCal: number;
  carbsCal: number;
  fatCal: number;
  total: number;
}

/**
 * Converts grams of each macro to their calorie contribution (protein/carbs = 4 kcal/g, fat = 9
 * kcal/g), for anything that needs to render a macro split (donut chart, calendar day bar).
 */
export function macroCalorieSplit(protein: number, carbs: number, fat: number): MacroCalorieSplit {
  const proteinCal = protein * 4;
  const carbsCal = carbs * 4;
  const fatCal = fat * 9;
  return { proteinCal, carbsCal, fatCal, total: proteinCal + carbsCal + fatCal };
}

/**
 * Where one macro stands against its daily goal. Protein's goal is a floor to reach; carbs' and
 * fat's are caps not to pass. Null when there is no goal, or the macro is inside it. The one rule
 * Today's macro chart and the dashboard widget colour by, so the same day can't read green in one
 * and red in the other.
 */
export function macroGoalState(
  macro: 'protein' | 'carbs' | 'fat',
  grams: number,
  goal: number | null,
): 'reached' | 'exceeded' | null {
  if (goal === null || goal <= 0) return null;
  if (macro === 'protein') return grams >= goal ? 'reached' : null;
  return grams > goal ? 'exceeded' : null;
}

/**
 * A value's share of a total as a rounded percentage, 0 when the total is 0 — the "what % of the
 * day's macro calories is this one" math shared by the macro donut legend and the calendar day
 * cell's per-macro lines.
 */
export function pctOfTotal(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

/**
 * Groups an array of meal logs by their meal type.
 * @param meals - Array of meal log entries to group
 */
export function groupByMealType(meals: MealLog[]): Record<MealType, MealLog[]> {
  const groups: Record<MealType, MealLog[]> = {} as Record<MealType, MealLog[]>;
  for (const meal of meals) {
    (groups[meal.mealType as MealType] ??= []).push(meal);
  }
  return groups;
}

/**
 * Formats a date string as a human-readable label ("Today", "Yesterday", or short date).
 * @param date - ISO date string (YYYY-MM-DD)
 * @param today - The user's today in the profile timezone: `useCaloriesToday()` when rendering, so the
 *   first render matches the server's HTML; `caloriesToday()` in event handlers.
 */
export function formatDateLabel(date: string, today: string): string {
  if (date === today) return 'Today';
  if (date === shiftDateStr(today, -1)) return 'Yesterday';
  return formatMonthDay(date, { weekday: true });
}

/** `formatDateLabel` for the middle of a sentence: "from yesterday", but "from Fri, Nov 13". */
export function formatDateInSentence(date: string, today: string): string {
  const label = formatDateLabel(date, today);
  return label === 'Today' || label === 'Yesterday' ? label.toLowerCase() : label;
}

/**
 * Converts a percentage of total calories to grams for a given macro.
 * @param pct - The percentage string (e.g. "30")
 * @param kcalPerG - Calories per gram for the macro (protein/carbs = 4, fat = 9)
 * @param maxCalNum - The daily calorie target
 */
export function pctToGrams(pct: string, kcalPerG: number, maxCalNum: number): string {
  if (!pct || !maxCalNum) return '';
  return String(Math.round(((Number(pct) / 100) * maxCalNum) / kcalPerG));
}

/**
 * Converts grams of a macro to a percentage of total daily calories.
 * @param g - The grams string (e.g. "150")
 * @param kcalPerG - Calories per gram for the macro (protein/carbs = 4, fat = 9)
 * @param maxCalNum - The daily calorie target
 */
export function gramsToPct(g: string, kcalPerG: number, maxCalNum: number): string {
  if (!g || !maxCalNum) return '';
  return String(Math.round(((Number(g) * kcalPerG) / maxCalNum) * 100));
}

export interface MacroSummaryData {
  used: number;
  remaining: number;
  isOver: boolean;
}

/**
 * Computes the used/remaining macro percentage summary for the profile edit form.
 * Returns null when there is nothing to display (e.g. grams mode without a calorie target).
 */
export function computeMacroSummary(
  macroMode: 'g' | '%',
  goalProtein: string,
  goalCarbs: string,
  goalFat: string,
  maxCalNum: number | null,
): MacroSummaryData | null {
  if (macroMode === '%') {
    const used = (Number(goalProtein) || 0) + (Number(goalCarbs) || 0) + (Number(goalFat) || 0);
    return { used, remaining: 100 - used, isOver: used > 100 };
  }
  if (macroMode === 'g' && maxCalNum) {
    const used =
      (Number(gramsToPct(goalProtein, 4, maxCalNum)) || 0) +
      (Number(gramsToPct(goalCarbs, 4, maxCalNum)) || 0) +
      (Number(gramsToPct(goalFat, 9, maxCalNum)) || 0);
    return { used, remaining: 100 - used, isOver: used > 100 };
  }
  return null;
}

/**
 * Recent-meal suggestions reordered so the ones last logged as `mealType` come first, with the
 * rest following in their original (most-recent-first) order.
 *
 * Reordered rather than filtered: a dish you normally eat at lunch is still a legitimate snack,
 * and hiding it the moment the meal-type selector changes would make the row's contents jump
 * around while the user is looking at it. Leading with the likely ones is enough of a hint.
 */
export function sortSuggestionsForMealType<T extends { mealType: MealType }>(
  suggestions: T[],
  mealType: MealType,
): T[] {
  return [...suggestions.filter(s => s.mealType === mealType), ...suggestions.filter(s => s.mealType !== mealType)];
}

export interface MealTotals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** A day's logged totals — kcal summed as stored, macros rounded to whole grams for display. */
export function sumMealTotals(meals: Pick<MealLog, 'kcal' | 'protein' | 'carbs' | 'fat'>[]): MealTotals {
  const sum = (pick: (m: (typeof meals)[number]) => number | null) => meals.reduce((s, m) => s + (pick(m) ?? 0), 0);
  return {
    kcal: sum(m => m.kcal),
    protein: Math.round(sum(m => m.protein)),
    carbs: Math.round(sum(m => m.carbs)),
    fat: Math.round(sum(m => m.fat)),
  };
}

/**
 * Theme colour for a day's target verdict: red past the ceiling, accent below the floor, green in
 * between, a neutral line for nothing logged or nothing to judge against. The single palette for
 * month cells, the seven-day dots, the legend and the day detail's bar.
 */
export function dayStatusColor(status: DayTargetStatus): string {
  if (status === DayTargetStatuses.OnTarget) return 'var(--green)';
  if (status === DayTargetStatuses.Over) return 'var(--red)';
  if (status === DayTargetStatuses.Under) return 'var(--accent)';
  if (status === DayTargetStatuses.NoTarget) return 'var(--subtle)';
  return 'var(--border)';
}

/** A quick-pick chip: a recent or pinned meal, carrying its favourite id when pinned. */
export type QuickPickMeal = RecentMealSuggestion & { favouriteId: number | null };

/**
 * The log-a-meal quick-pick row: pinned meals first (in pin order), then recent meals that aren't
 * already pinned. Descriptions are compared case-insensitively, the same way recent meals are
 * deduplicated, so a pinned dish never shows twice.
 */
export function mergeFavouritesWithRecent(
  favourites: FavouriteMeal[],
  recent: RecentMealSuggestion[],
): QuickPickMeal[] {
  const pinned = new Set(favourites.map(f => f.description.toLowerCase()));
  return [
    ...favourites.map(f => ({
      description: f.description,
      mealType: f.mealType,
      kcal: f.kcal,
      protein: f.protein,
      carbs: f.carbs,
      fat: f.fat,
      favouriteId: f.id,
    })),
    ...recent.filter(r => !pinned.has(r.description.toLowerCase())).map(r => ({ ...r, favouriteId: null })),
  ];
}
