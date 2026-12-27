/**
 * Calorie tracker domain constants.
 * Keep these UI-safe (no DB/schema imports) so client components can import them directly.
 */
export const GoalTypes = {
  WeightLoss: 'weight_loss',
  WeightGain: 'weight_gain',
  Maintain: 'maintain',
} as const;

export type GoalType = (typeof GoalTypes)[keyof typeof GoalTypes];
export const GoalTypesValues: GoalType[] = Object.values(GoalTypes);

export const ActivityLevels = {
  /** Sedentary: little or no exercise */
  Sedentary: 'sedentary',
  /** LightlyActive: light exercise/sports 1-3 days/week */
  LightlyActive: 'lightly_active',
  /** ModeratelyActive: moderate exercise/sports 3-5 days/week */
  ModeratelyActive: 'moderately_active',
  /** VeryActive: hard exercise/sports 6-7 days a week */
  VeryActive: 'very_active',
  /** ExtraActive: very hard exercise/sports & physical job or 2x training */
  ExtraActive: 'extra_active',
} as const;

export type ActivityLevel = (typeof ActivityLevels)[keyof typeof ActivityLevels];
export const ActivityLevelsValues: ActivityLevel[] = Object.values(ActivityLevels);

export const Sexes = {
  Male: 'male',
  Female: 'female',
} as const;

export type Sex = (typeof Sexes)[keyof typeof Sexes];
export const SexesValues: Sex[] = Object.values(Sexes);

export const MealTypes = {
  Breakfast: 'breakfast',
  Lunch: 'lunch',
  Dinner: 'dinner',
  Snack: 'snack',
  PreWorkout: 'pre_workout',
  PostWorkout: 'post_workout',
  Other: 'other',
} as const;

export type MealType = (typeof MealTypes)[keyof typeof MealTypes];
/** Where a meal was logged. */
export const MealSources = { hub: 'hub', mcp: 'mcp' } as const;
export type MealSource = (typeof MealSources)[keyof typeof MealSources];

export const MealTypesValues: MealType[] = Object.values(MealTypes);

/** How one day's logged intake reads against that day's calorie range. */
export const DayTargetStatuses = {
  /** Within the day's floor and ceiling. */
  OnTarget: 'on_target',
  /** Below the day's floor. */
  Under: 'under',
  /** Above the day's ceiling. */
  Over: 'over',
  /** Nothing logged for the day. */
  NotLogged: 'not_logged',
  /** Something logged, but the profile can't produce a range to judge it against. */
  NoTarget: 'no_target',
} as const;

export type DayTargetStatus = (typeof DayTargetStatuses)[keyof typeof DayTargetStatuses];

/** What decided whether a date is a gym day. */
export const GymDaySources = {
  /** The weekly `gymDays` on the profile. */
  Schedule: 'schedule',
  /** The user said so for this one date (`calorie_day_overrides`). */
  Override: 'override',
} as const;

export type GymDaySource = (typeof GymDaySources)[keyof typeof GymDaySources];

/** When the measured TDEE is trusted, and how fast it may move the target (`estimateAdaptiveTdee`). */
export const AdaptiveTdeeRules = {
  /** Finished days looked at, ending yesterday. */
  windowDays: 28,
  /** Days with a weigh-in needed inside the window. */
  minWeighIns: 8,
  /** Days the first and last of those weigh-ins must be apart. */
  minWeighInSpanDays: 14,
  /** Share of the days from the first weigh-in to the last that must have calories logged, in percent. */
  minLoggedDaysPct: 80,
  /** Most the daily target may move in a week, in kcal. */
  maxWeeklyChangeKcal: 100,
} as const;

/** Whether there is enough data to measure the TDEE. */
export const AdaptiveTdeeStatuses = {
  Ready: 'ready',
  InsufficientData: 'insufficient_data',
} as const;

export type AdaptiveTdeeStatus = (typeof AdaptiveTdeeStatuses)[keyof typeof AdaptiveTdeeStatuses];

/** Default calorie bonus applied to a day's target when it's a gym day. Matches the `calorie_profiles.gym_day_calorie_bonus` column default — used as the fallback when a user has no profile row yet. */
export const DEFAULT_GYM_DAY_CALORIE_BONUS = 300;

/**
 * When in the day the user trains. Deliberately a coarse band rather than a clock time:
 * what changes a meal plan is which meals fall either side of the session, and no planner
 * produces a different week for 18:00 than for 18:30.
 */
export const GymTimes = {
  /** Trains before or around breakfast — breakfast is the post-workout meal. */
  Morning: 'morning',
  /** Trains around midday — lunch splits either side of the session. */
  Midday: 'midday',
  /** Trains after work — dinner is the post-workout meal, lunch is the fuel. */
  Evening: 'evening',
} as const;

export type GymTime = (typeof GymTimes)[keyof typeof GymTimes];
export const GymTimesValues: GymTime[] = Object.values(GymTimes);

/**
 * Upper bounds for user-entered calorie data, shared by the Hub API, its forms and the MCP tools.
 * Generous on purpose. They exist to turn a typo (10,000,000 kcal, an age of 500) into a clear
 * error instead of a corrupted target or a Postgres integer overflow, which used to surface as a 500.
 */
export const CalorieInputLimits = {
  /** One meal's calories. */
  mealKcal: 20_000,
  /** One meal's protein, carbs or fat, in grams. */
  mealMacroG: 2_000,
  /** A meal's description. */
  descriptionLength: 500,
  /** A meal's free-text notes. */
  notesLength: 2_000,
  ageMin: 13,
  ageMax: 120,
  heightCmMin: 50,
  heightCmMax: 272,
  /** Weekly loss or gain. The Hub form and the MCP tool cap it at the same value. */
  weeklyRateKgMin: 0.1,
  weeklyRateKgMax: 2,
  weightKgMin: 20,
  weightKgMax: 400,
  /** A daily calorie floor, ceiling or gym-day bonus. */
  dailyKcalMax: 20_000,
  /** A daily macro goal, in grams. */
  dailyMacroGMax: 2_000,
} as const;

/** UI labels for the gym-time bands, shared by the Hub settings form and MCP tool descriptions. */
export const GYM_TIME_LABELS: Record<GymTime, string> = {
  morning: 'Morning',
  midday: 'Midday',
  evening: 'Evening',
};

/**
 * Longest date range one calories list request serves, in days — a quarter. The Hub's calendar
 * clips a longer range to it and the meals list refuses one; longer views page by month.
 */
export const CALORIES_MAX_RANGE_DAYS = 92;
