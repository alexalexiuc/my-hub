/**
 * Calorie / TDEE calculation utilities
 * - ageOn(birthDate, date) — age in whole years on a date
 * - birthDateError(birthDate, today) — why a birth date can't be saved, or null
 * - profileAge(profile, date) — a profile's age on a date: from its birth date, else the age it was given
 * - calculateBMR(age, sex, heightCm, weightKg) — Basal Metabolic Rate via Mifflin-St Jeor; returns null if inputs missing
 * - calculateCalorieTargets(params) — derives tdee, goalCalories, minCalories, maxCalories from profile + goal settings
 * - profileToTargets(profile, weightKg?) — maps a (possibly partial/null) calorie profile + latest weight to calculateCalorieTargets
 * - hasDuplicateMealSlot(meals) — true if any (dayOfWeek, mealType) slot appears more than once in a weekly-menu meal list
 * - firstPlannableDay(weekStart, today) — the first day of a menu week that hasn't passed (0 = Monday … 7 = all past)
 * - dayTargetKcal(baseTarget, isGymDay, gymDayBonus) — one day's calorie target, including the gym-day bonus
 * - dayCalorieTargets(profile, weightKg, date) — the whole per-day rule: ceiling, floor, gym-day flag and bonus
 * - withGymDayOverride(day, isGymDay) — a day's range with the user's word on that date over the schedule
 * - goalCaloriesFromTdee(tdee, goalType, rateKg) — the daily calories a goal and rate ask for at a given TDEE
 * - gymDayExtraCarbsG(gymDayBonus) — the grams of carbs a gym-day calorie bonus adds to the carbs goal
 * - dayMacroTargets(goals, day) — one day's protein / carbs / fat goals, the gym-day bonus added to carbs
 * - signedWeeklyRateKg(goalType, rateKg) — the weekly weight-change target signed by the goal direction
 * - goalDirection(goalType) — which way the goal wants the scale to move (-1, 0, 1), independent of the rate
 * - isTowardGoal(delta, direction, maintainToleranceKg) — whether a weight change moves the way the goal wants
 * - gymDaysOfWeek(week) — which days of a Monday-to-Sunday week of ranges are gym days
 * - isLoggedDay(day) — whether a day has calories logged, so there is an intake to judge
 * - dayTargetStatus(day) — on target / under / over / not logged for one day's totals against its range
 * - summariseTargetAdherence(days, today, proteinGoalG) — days on target, streaks, average kcal, protein days
 * - defaultMealTypeForHour(hour) — the meal slot a new entry most likely belongs to at that hour
 * - latestWeightKg(measurements) — most recent weight value from a latest-per-type measurement list
 * - mealOrder(gymTime) — the order a day's meal slots are displayed in, with pre/post-workout placed around the training session
 * - ActivityLevelMultipliers — Record<ActivityLevel, number> mapping activity levels to TDEE multipliers
 * Types: CalorieTargets, CalorieTargetParams, CalorieProfileLike
 */

// ---------------------------------------------------------------------------
// Calorie / TDEE calculation utilities
// ---------------------------------------------------------------------------

import {
  ActivityLevel,
  ActivityLevels,
  Sex,
  GoalType,
  Sexes,
  GoalTypes,
  GymTime,
  GymTimes,
  MealType,
  MealTypes,
  MeasurementTypes,
  CalorieInputLimits,
  DEFAULT_GYM_DAY_CALORIE_BONUS,
  DayTargetStatus,
  DayTargetStatuses,
  GymDaySource,
  GymDaySources,
  DayOfWeek,
  DaysOfWeekValues,
} from '../constants';
import { dayOfWeekMon0, shiftDateStr } from './dates';
import { daysBetweenDateStr } from './weight-goal';

export const ActivityLevelMultipliers: Record<ActivityLevel, number> = {
  [ActivityLevels.Sedentary]: 1.2,
  [ActivityLevels.LightlyActive]: 1.375,
  [ActivityLevels.ModeratelyActive]: 1.55,
  [ActivityLevels.VeryActive]: 1.725,
  [ActivityLevels.ExtraActive]: 1.9,
};

/** Minimum safe daily calories used as a floor for weight-loss goals. */
export const MIN_SAFE_CALORIES = 1200;

/**
 * Calorie targets derived from the user's profile and goal settings.
 *
 * - `tdee`         – raw TDEE (BMR × activity multiplier), no goal adjustment
 * - `goalCalories` – primary daily target after applying goal offset
 * - `minCalories`  – explicit floor (from goalMinCalories override)
 * - `maxCalories`  – explicit ceiling (from goalMaxCalories override); for
 *                    weight-loss goals this equals goalCalories when no
 *                    override is set, acting as the "do not exceed" cap
 */
export interface CalorieTargets {
  tdee: number | null;
  goalCalories: number | null;
  minCalories: number | null;
  maxCalories: number | null;
}

export interface CalorieTargetParams {
  age: number | null;
  sex: Sex | null;
  heightCm: number | null;
  weightKg: number | null;
  activityLevel: ActivityLevel | null;
  goalType: GoalType | null; // 'weight_loss' | 'weight_gain' | 'maintain'
  goalWeeklyRateKg: number | null; // kg/week
  goalMinCalories: number | null;
  goalMaxCalories: number | null;
}

/** Age in whole years on `date` of someone born on `birthDate`, both YYYY-MM-DD. Negative before the birth. */
export function ageOn(birthDate: string, date: string): number {
  const years = Number(date.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return date.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

/** Why a birth date can't be saved (an age outside `CalorieInputLimits`, or not born yet), or null when it can. */
export function birthDateError(birthDate: string, today: string): string | null {
  const { ageMin, ageMax } = CalorieInputLimits;
  const age = ageOn(birthDate, today);
  return age < ageMin || age > ageMax ? `Birth date must give an age between ${ageMin} and ${ageMax}` : null;
}

/** A profile's age on `date`: worked out from its birth date, else the fixed age it was given. */
export function profileAge(
  profile: { birthDate?: string | null; age?: number | null } | null | undefined,
  date: string,
): number | null {
  return profile?.birthDate ? ageOn(profile.birthDate, date) : (profile?.age ?? null);
}

/**
 * Calculate BMR using the Mifflin-St Jeor equation.
 * Returns null if any required input is missing.
 */
export function calculateBMR(
  age: number | null,
  sex: Sex | null,
  heightCm: number | null,
  weightKg: number | null,
): number | null {
  if (!age || !sex || !heightCm || !weightKg) return null;
  if (sex === Sexes.Male) {
    return 10 * weightKg + 6.25 * heightCm - 5 * age + 5;
  }
  if (sex === Sexes.Female) {
    return 10 * weightKg + 6.25 * heightCm - 5 * age - 161;
  }
  return null;
}

/** Energy in a kilogram of body weight, in kcal. */
export const KCAL_PER_KG = 7700;

/**
 * The daily calories a goal asks for at a given TDEE:
 *   weight_loss : TDEE − (rateKg × 7700 / 7)  [floored at MIN_SAFE_CALORIES]
 *   weight_gain : TDEE + (rateKg × 7700 / 7)
 *   maintain    : TDEE
 *   no goal     : TDEE
 */
export function goalCaloriesFromTdee(tdee: number, goalType: GoalType | null, goalWeeklyRateKg: number | null): number {
  const dailyOffset = goalWeeklyRateKg ? Math.round((goalWeeklyRateKg * KCAL_PER_KG) / 7) : 0;
  if (goalType === GoalTypes.WeightLoss && dailyOffset) return Math.max(tdee - dailyOffset, MIN_SAFE_CALORIES);
  if (goalType === GoalTypes.WeightGain) return tdee + dailyOffset;
  return tdee;
}

/**
 * Derive all calorie targets from profile demographics and goal settings; `goalCalories` is
 * `goalCaloriesFromTdee` at the formula's TDEE.
 *
 * Overrides:
 *   goalMaxCalories replaces goalCalories as the returned maxCalories.
 *   goalMinCalories is passed through as minCalories.
 */
export function calculateCalorieTargets(params: CalorieTargetParams): CalorieTargets {
  const { age, sex, heightCm, weightKg, activityLevel, goalType, goalWeeklyRateKg, goalMinCalories, goalMaxCalories } =
    params;

  const bmr = calculateBMR(age, sex, heightCm, weightKg);
  if (bmr === null) {
    return {
      tdee: null,
      goalCalories: null,
      minCalories: goalMinCalories ?? null,
      maxCalories: goalMaxCalories ?? null,
    };
  }

  const multiplier = activityLevel ? (ActivityLevelMultipliers[activityLevel as ActivityLevel] ?? 1.2) : 1.2;
  const tdee = Math.round(bmr * multiplier);

  const goalCalories = goalCaloriesFromTdee(tdee, goalType, goalWeeklyRateKg);

  // Explicit overrides take precedence
  const maxCalories = goalMaxCalories ?? goalCalories;
  const minCalories = goalMinCalories ?? null;

  return { tdee, goalCalories, minCalories, maxCalories };
}

/**
 * Any object carrying the profile fields needed for target calculation —
 * a DB `CalorieProfile` row, an API payload, or a partial client-side shape.
 * Every field may be absent or null.
 */
export type CalorieProfileLike = Partial<Omit<CalorieTargetParams, 'weightKg'>>;

/**
 * Maps a (possibly partial or missing) calorie profile plus the latest weight
 * measurement to `calculateCalorieTargets`. Single home for the profile→params
 * field mapping so call sites don't each repeat the nine `?? null` lines.
 */
export function profileToTargets(
  profile: CalorieProfileLike | null | undefined,
  weightKg?: number | null,
): CalorieTargets {
  return calculateCalorieTargets({
    age: profile?.age ?? null,
    sex: profile?.sex ?? null,
    heightCm: profile?.heightCm ?? null,
    weightKg: weightKg ?? null,
    activityLevel: profile?.activityLevel ?? null,
    goalType: profile?.goalType ?? null,
    goalWeeklyRateKg: profile?.goalWeeklyRateKg ?? null,
    goalMinCalories: profile?.goalMinCalories ?? null,
    goalMaxCalories: profile?.goalMaxCalories ?? null,
  });
}

/**
 * Converts macro grams to total kilocalories.
 * Protein: 4 kcal/g, Carbs: 4 kcal/g, Fat: 9 kcal/g.
 */
export function calculateMacroKcal(proteinG: number, carbsG: number, fatG: number): number {
  return Math.round(proteinG * 4 + carbsG * 4 + fatG * 9);
}

/**
 * True if `meals` contains more than one entry for the same (dayOfWeek, mealType) slot.
 * Single source of truth for the weekly-menu "one meal per slot" rule — used by the Hub
 * create-menu validation, CreateMenuModal's live duplicate hint, and the MCP
 * create-weekly-menu tool, so every write path agrees on what counts as a duplicate.
 */
export function hasDuplicateMealSlot(meals: { dayOfWeek: number; mealType: string }[]): boolean {
  return new Set(meals.map(m => `${m.dayOfWeek}:${m.mealType}`)).size !== meals.length;
}

/**
 * R-02's cutoff: the first day of `weekStart`'s week that is not before `today`, the user's own
 * today (0 = Monday … 7 = the whole week has passed). Every day before it is read-only as a plan.
 * One rule for the menu service and the MCP plan-the-week tool, so they agree on which days get written.
 */
export function firstPlannableDay(weekStart: string, today: string): number {
  return Math.min(7, Math.max(0, daysBetweenDateStr(weekStart, today)));
}

/**
 * The calorie target for a single day: the base daily target, plus the gym-day bonus when the
 * user trains that day. Every surface that shows a day's target has to apply this — a day shown
 * as over target on one screen and on track on another is the same day counted two ways.
 */
export function dayTargetKcal(baseTarget: number, isGymDay: boolean, gymDayBonus: number): number {
  return isGymDay ? baseTarget + gymDayBonus : baseTarget;
}

/**
 * The grams of carbs a gym-day calorie bonus adds to the carbs goal: all of it, at 4 kcal/g. The
 * extra calories are there to fuel the session and refill glycogen, which is carbs; protein needs
 * follow body weight, not the day, and extra fat does nothing for training.
 */
export function gymDayExtraCarbsG(gymDayBonus: number): number {
  return Math.round(gymDayBonus / 4);
}

/** One day's macro goals in grams; null where the profile sets none. */
export interface DayMacroTargets {
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

/**
 * One day's protein / carbs / fat goals: the profile's, with a gym day's calorie bonus added to
 * carbs (`gymDayExtraCarbsG`) so the macros add up to that day's calories. Pass the day's range
 * (`dayCalorieTargets`, or a frozen one from `getDayTargets`). Without one (a past day still loading)
 * whether it was a gym day is unknown, so carbs is null; protein and fat are the profile's every day.
 */
export function dayMacroTargets(
  goals: { goalProtein?: number | null; goalCarbs?: number | null; goalFat?: number | null } | null | undefined,
  day: Pick<DayCalorieTargets, 'isGymDay' | 'gymDayBonus'> | null | undefined,
): DayMacroTargets {
  const carbs = goals?.goalCarbs ?? null;
  return {
    protein: goals?.goalProtein ?? null,
    carbs: carbs === null || !day ? null : carbs + (day.isGymDay ? gymDayExtraCarbsG(day.gymDayBonus) : 0),
    fat: goals?.goalFat ?? null,
  };
}

/** A calorie profile plus the training fields a day's target depends on. Every field may be absent. */
export type DayTargetProfileLike = CalorieProfileLike & {
  birthDate?: string | null;
  gymDays?: number[] | null;
  gymDayCalorieBonus?: number | null;
};

export interface DayCalorieTargets {
  /** Ceiling for the day, bonus included. Null when the profile can't produce a target. */
  target: number | null;
  /** Floor for the day, bonus included. Null when the profile sets no minimum. */
  min: number | null;
  isGymDay: boolean;
  /** Whether the weekly schedule or the user's word on this date decided `isGymDay`. */
  gymDaySource: GymDaySource;
  gymDayBonus: number;
}

/**
 * Everything a screen needs to judge one day's intake: the ceiling, the floor, and whether the
 * bonus applied. By the weekly schedule only: a date the user overrode (`calorie_day_overrides`)
 * is resolved by the `getDayTargets*` services, so prefer their answer where one is at hand.
 *
 * This is the whole rule, not just the addition — which base target counts, how the training day
 * is decided, and what the bonus falls back to. Each of those was restated per screen, and the
 * copies disagreed: that is exactly how the same day came to read as over target on one tab and
 * on track on another.
 *
 * With a birth date, the age is the one on `date`, so a birthday never moves the days before it (R-03).
 */
export function dayCalorieTargets(
  profile: DayTargetProfileLike | null | undefined,
  weightKg: number | null,
  date: string,
): DayCalorieTargets {
  const targets = profileToTargets({ ...profile, age: profileAge(profile, date) }, weightKg);
  const base = targets.maxCalories ?? targets.goalCalories;
  const isGymDay = (profile?.gymDays ?? []).includes(dayOfWeekMon0(date));
  const gymDayBonus = profile?.gymDayCalorieBonus ?? DEFAULT_GYM_DAY_CALORIE_BONUS;

  return {
    target: base === null ? null : dayTargetKcal(base, isGymDay, gymDayBonus),
    min: targets.minCalories === null ? null : dayTargetKcal(targets.minCalories, isGymDay, gymDayBonus),
    isGymDay,
    gymDaySource: GymDaySources.Schedule,
    gymDayBonus,
  };
}

/**
 * A day's range with the user's word on that date put over the weekly schedule: the bonus is added
 * or taken off when the two disagree. Works on a live or a frozen range alike, as both carry the
 * bonus. `undefined` (no override for the date) returns the day unchanged.
 */
export function withGymDayOverride(day: DayCalorieTargets, isGymDay: boolean | undefined): DayCalorieTargets {
  if (isGymDay === undefined) return day;
  const shift = (Number(isGymDay) - Number(day.isGymDay)) * day.gymDayBonus;
  return {
    ...day,
    target: day.target === null ? null : day.target + shift,
    min: day.min === null ? null : day.min + shift,
    isGymDay,
    gymDaySource: GymDaySources.Override,
  };
}

/** The gym days (0=Mon … 6=Sun) in a week of ranges as `getWeekDayTargets` returns it, Monday first. */
export function gymDaysOfWeek(week: Pick<DayCalorieTargets, 'isGymDay'>[]): DayOfWeek[] {
  return DaysOfWeekValues.filter(d => week[d]?.isGymDay);
}

/** One day's totals plus its range — the shape `GET /api/calories/calendar` returns per day. */
export interface TargetDayLike {
  date: string;
  kcal: number;
  protein: number;
  mealCount: number;
  /** The day's ceiling, gym-day bonus included. */
  target: number | null;
  /** The day's floor, gym-day bonus included. */
  min: number | null;
}

/**
 * Whether a day counts as logged. A day whose meals carry no calories does not: there is no intake
 * to judge, and calling it "under" would penalise a day that was simply logged without numbers.
 */
export function isLoggedDay(day: Pick<TargetDayLike, 'kcal' | 'mealCount'>): boolean {
  return day.mealCount > 0 && day.kcal !== 0;
}

/**
 * Judges one day's intake against its own range (from `dayCalorieTargets`). The single owner of
 * the on-target rule, so the month grid, the Today strip and the streak count agree on a day.
 * A day that isn't `isLoggedDay` is not logged, never under.
 */
export function dayTargetStatus(day: Pick<TargetDayLike, 'kcal' | 'mealCount' | 'target' | 'min'>): DayTargetStatus {
  if (!isLoggedDay(day)) return DayTargetStatuses.NotLogged;
  if (day.target === null && day.min === null) return DayTargetStatuses.NoTarget;
  if (day.target !== null && day.kcal > day.target) return DayTargetStatuses.Over;
  if (day.min !== null && day.kcal < day.min) return DayTargetStatuses.Under;
  return DayTargetStatuses.OnTarget;
}

export interface TargetAdherenceSummary {
  /** Finished days with calories logged (see `dayTargetStatus`). */
  loggedDays: number;
  onTargetDays: number;
  /** On-target run ending yesterday; 0 when yesterday wasn't on target or isn't in the data. */
  currentStreak: number;
  /** Longest on-target run among the days given. */
  bestStreak: number;
  /** Average kcal over the logged finished days, or null when none. */
  avgKcal: number | null;
  /** Logged finished days that reached the protein goal, or null when no goal is set. */
  proteinHitDays: number | null;
}

/**
 * Month-level (or any range) adherence: days on target, streaks, average intake, protein days.
 *
 * Only finished days count — today is still in progress, so judging it would break a streak at
 * breakfast. A finished day with nothing logged breaks a streak but is left out of `loggedDays`
 * and the average, which describe the days actually tracked.
 */
export function summariseTargetAdherence(
  days: TargetDayLike[],
  today: string,
  proteinGoalG: number | null,
): TargetAdherenceSummary {
  const finished = days.filter(d => d.date < today).sort((a, b) => a.date.localeCompare(b.date));
  let run = 0;
  let bestStreak = 0;
  let onTargetDays = 0;
  let loggedDays = 0;
  let kcalSum = 0;
  let proteinHits = 0;

  for (const day of finished) {
    const status = dayTargetStatus(day);
    if (status !== DayTargetStatuses.NotLogged) {
      loggedDays += 1;
      kcalSum += day.kcal;
      if (proteinGoalG && day.protein >= proteinGoalG) proteinHits += 1;
    }
    if (status === DayTargetStatuses.OnTarget) {
      onTargetDays += 1;
      run += 1;
      bestStreak = Math.max(bestStreak, run);
    } else {
      run = 0;
    }
  }

  const last = finished[finished.length - 1];
  return {
    loggedDays,
    onTargetDays,
    currentStreak: last && last.date === shiftDateStr(today, -1) ? run : 0,
    bestStreak,
    avgKcal: loggedDays > 0 ? Math.round(kcalSum / loggedDays) : null,
    proteinHitDays: proteinGoalG ? proteinHits : null,
  };
}

/**
 * The meal slot a new entry most likely belongs to at a local clock hour (0–23) — the meal-log
 * form's default, so logging lunch at 13:00 doesn't start from whatever slot was hard-coded.
 */
export function defaultMealTypeForHour(hour: number): MealType {
  if (hour >= 4 && hour < 11) return MealTypes.Breakfast;
  if (hour >= 11 && hour < 15) return MealTypes.Lunch;
  if (hour >= 17 && hour < 22) return MealTypes.Dinner;
  return MealTypes.Snack;
}

/** The most recent weight value from a latest-per-type measurement list, or null if never recorded. */
export function latestWeightKg(measurements: { typeKey: string; value: number }[]): number | null {
  return measurements.find(m => m.typeKey === MeasurementTypes.Weight)?.value ?? null;
}

/**
 * The meal that follows the training session, per gym-time band. `pre_workout` and
 * `post_workout` are positioned relative to this anchor rather than being pinned to fixed
 * indexes, so a new band only needs an entry here.
 */
const GYM_TIME_ANCHOR: Record<GymTime, MealType> = {
  [GymTimes.Morning]: MealTypes.Breakfast,
  [GymTimes.Midday]: MealTypes.Lunch,
  [GymTimes.Evening]: MealTypes.Dinner,
};

/** The three fixed meals in clock order, plus the two that have no fixed moment in the day. */
const BASE_ORDER: MealType[] = [
  MealTypes.Breakfast,
  MealTypes.Lunch,
  MealTypes.Dinner,
  MealTypes.Snack,
  MealTypes.Other,
];

/** Order used when no gym-time band is set — the pre/post pair kept together at the tail. */
const ANCHORLESS_ORDER: MealType[] = [
  MealTypes.Breakfast,
  MealTypes.Lunch,
  MealTypes.Dinner,
  MealTypes.Snack,
  MealTypes.PreWorkout,
  MealTypes.PostWorkout,
  MealTypes.Other,
];

/**
 * The order a day's meal slots are displayed in, given when the user trains.
 *
 * `gymTime` identifies the meal that follows the session (morning → breakfast, midday → lunch,
 * evening → dinner), and the `pre_workout` / `post_workout` pair is spliced in immediately
 * before it: both happen either side of a session that ends just before that meal. A single
 * fixed order instead puts a morning trainer's pre-workout meal after dinner.
 *
 * `snack` and `other` stay at the tail in every case — neither has a fixed moment in the day.
 *
 * Returns every slot type, whether or not the day uses it; callers index into the result and
 * skip what they haven't planned.
 */
export function mealOrder(gymTime: GymTime | null): MealType[] {
  // No band set means no anchor to derive. Guessing a session time the user never gave would
  // reorder their plan on the strength of a default.
  if (!gymTime) return ANCHORLESS_ORDER;
  const anchor = GYM_TIME_ANCHOR[gymTime];
  return BASE_ORDER.flatMap(mealType =>
    mealType === anchor ? [MealTypes.PreWorkout, MealTypes.PostWorkout, mealType] : [mealType],
  );
}

/**
 * A goal's weekly weight-change target, signed by its direction: negative to lose, positive to
 * gain, zero to maintain or when the goal cannot imply a rate.
 *
 * The profile stores the rate as a magnitude, which leaves the sign to be reapplied by whoever
 * uses it — and every reader that forgot defaulted to losing. The weekly report projected a
 * gaining user lighter each week and printed their goal as a negative number.
 */
export function signedWeeklyRateKg(goalType: GoalType | null | undefined, rateKg: number | null | undefined): number {
  if (goalType === GoalTypes.Maintain) return 0;
  if (!rateKg || rateKg <= 0) return 0;
  if (goalType === GoalTypes.WeightLoss) return -rateKg;
  if (goalType === GoalTypes.WeightGain) return rateKg;
  return 0;
}

/**
 * Whether a weight change moves the way a goal wants: at or above zero when gaining, at or below
 * zero when losing, and within `maintainToleranceKg` of zero when maintaining. Which sign counts
 * as progress depends entirely on the goal, so every "ahead / behind plan" judgement goes through
 * here rather than assuming a loss.
 *
 * @param delta               Weight change in kg (positive = heavier), against a projection or across a period.
 * @param direction           The goal's direction, as `goalDirection` returns it; only its sign is read.
 * @param maintainToleranceKg How far from zero still counts as holding steady.
 */
export function isTowardGoal(delta: number, direction: number, maintainToleranceKg: number): boolean {
  if (direction > 0) return delta >= 0;
  if (direction < 0) return delta <= 0;
  return Math.abs(delta) < maintainToleranceKg;
}

/** Which way a goal wants the scale to move: -1 to lose, 1 to gain, 0 to maintain or with no goal. */
export type GoalDirection = -1 | 0 | 1;

/**
 * A goal's direction, read from its type alone. Kept apart from `signedWeeklyRateKg`, which is 0
 * whenever no rate is set: a gain or loss goal without a rate still has a direction, and judging
 * it by the rate's sign treated it as "maintain".
 */
export function goalDirection(goalType: GoalType | null | undefined): GoalDirection {
  if (goalType === GoalTypes.WeightLoss) return -1;
  if (goalType === GoalTypes.WeightGain) return 1;
  return 0;
}
