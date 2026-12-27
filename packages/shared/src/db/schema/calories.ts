import {
  pgTable,
  serial,
  text,
  timestamp,
  date,
  integer,
  real,
  jsonb,
  uuid,
  index,
  unique,
  boolean,
} from 'drizzle-orm/pg-core';
import type { ActivityLevel, GoalType, GymTime, MealSource, MealType, Sex } from '../../constants/calories';
import { users } from './users';
import type { DayOfWeek } from '../../constants/weekly-menu';

// ---------------------------------------------------------------------------
// Calorie Tracker tables
// ---------------------------------------------------------------------------

export const calorieProfiles = pgTable('calorie_profiles', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id),
  // Demographic & goal info for BMR/TDEE calculation (Mifflin-St Jeor)
  // Height is stored here (stable); weight and other changing measurements are in body_measurements table
  birthDate: date('birth_date'), // YYYY-MM-DD; the age is worked out from it
  age: integer('age'), // only for a profile without a birth date; null once it has one
  sex: text('sex').$type<Sex>(), // 'male' | 'female'
  heightCm: real('height_cm'), // cm — stable, stored directly on profile
  activityLevel: text('activity_level').$type<ActivityLevel>(), // 'sedentary' | 'lightly_active' | ...
  goalType: text('goal_type').$type<GoalType>(), // 'weight_loss' | 'weight_gain' | 'maintain'
  goalWeeklyRateKg: real('goal_weekly_rate_kg'), // kg/week for loss or gain
  // The fixed point the goal projection runs from. Without it the projection had to re-anchor to
  // each Monday's weigh-in, which silently forgave every missed week: a week that ended 1 kg high
  // became the next week's starting point, so a month of misses still showed "on track".
  goalStartDate: date('goal_start_date'), // YYYY-MM-DD the current goal run began
  goalStartWeightKg: real('goal_start_weight_kg'), // weight at goalStartDate, in kg
  // Optional finish line. Without it the goal is an open-ended rate; with it the run has a length,
  // so progress can be shown as a share of the whole journey and a finish date estimated.
  goalTargetWeightKg: real('goal_target_weight_kg'), // goal weight in kg
  goalMinCalories: integer('goal_min_calories'), // explicit daily minimum floor
  goalMaxCalories: integer('goal_max_calories'), // explicit daily maximum ceiling
  goalProtein: real('goal_protein'), // optional daily protein target in grams
  goalCarbs: real('goal_carbs'), // optional daily carbs target in grams
  goalFat: real('goal_fat'), // optional daily fat target in grams
  gymDays: jsonb('gym_days').$type<DayOfWeek[]>(), // days of week user goes to gym: 0=Mon … 6=Sun
  gymDayCalorieBonus: real('gym_day_calorie_bonus').default(300), // kcal added to the daily target on gym days
  gymTime: text('gym_time').$type<GymTime>(), // when in the day training happens: morning | midday | evening
  notes: text('notes'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const mealLogs = pgTable(
  'meal_logs',
  {
    id: serial('id').primaryKey(),
    mealId: text('meal_id').unique(), // UUID for external reference (delete by ID)
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    date: date('date').notNull(),
    loggedAt: timestamp('logged_at').notNull().defaultNow(),
    mealType: text('meal_type').$type<MealType>().notNull(), // breakfast | lunch | dinner | snack
    description: text('description').notNull(),
    kcal: integer('kcal'),
    protein: real('protein'),
    carbs: real('carbs'),
    fat: real('fat'),
    notes: text('notes'),
    data: jsonb('data'), // raw nutritional payload
    source: text('source').$type<MealSource>(), // where it was logged; null = before this was kept
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [
    index('idx_meal_logs_user').on(table.userId),
    index('idx_meal_logs_date').on(table.date),
    index('idx_meal_logs_user_date').on(table.userId, table.date.desc()),
  ],
);

// One finished day's calorie range, frozen once the day is over. Without it every past day was
// judged against the *current* profile and latest weight, so changing the goal (or losing 5 kg)
// silently rewrote last month's verdicts, streaks and reports.
export const calorieDayTargets = pgTable(
  'calorie_day_targets',
  {
    id: serial('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    date: date('date').notNull(),
    target: integer('target'), // the day's ceiling, gym-day bonus included; null = no target
    min: integer('min'), // the day's floor, gym-day bonus included; null = no floor
    isGymDay: boolean('is_gym_day').notNull(), // by the weekly schedule; a calorie_day_overrides row still wins
    gymDayBonus: integer('gym_day_bonus').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [unique('uq_calorie_day_targets_user_date').on(table.userId, table.date)],
);

// The user's word on one date, over the weekly `gymDays`: trained on a rest day, or skipped a gym day.
// Kept apart from calorie_day_targets, which stores only the schedule's answer, so removing an
// override brings that answer back even for a frozen day.
export const calorieDayOverrides = pgTable(
  'calorie_day_overrides',
  {
    id: serial('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    date: date('date').notNull(),
    isGymDay: boolean('is_gym_day').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [unique('uq_calorie_day_overrides_user_date').on(table.userId, table.date)],
);

// A dish the user pinned for one-tap logging. Kept apart from meal_logs: a favourite outlives the
// logs it came from, and pinning one must not depend on still having that history.
export const favouriteMeals = pgTable(
  'favourite_meals',
  {
    id: serial('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    description: text('description').notNull(),
    mealType: text('meal_type').$type<MealType>().notNull(),
    kcal: integer('kcal'),
    protein: real('protein'),
    carbs: real('carbs'),
    fat: real('fat'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [unique('uq_favourite_meals_user_description').on(table.userId, table.description)],
);

// ---------------------------------------------------------------------------
// Weekly Menu tables
// ---------------------------------------------------------------------------

export const weeklyMenus = pgTable(
  'weekly_menus',
  {
    menuId: text('menu_id').primaryKey(), // UUID for external reference
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    weekStart: date('week_start').notNull(), // Monday of the week
    title: text('title'),
    notes: text('notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => [
    // One menu per week: createWeeklyMenu serialises plans, and this catches anything that doesn't.
    unique('uq_weekly_menus_user_week').on(table.userId, table.weekStart),
  ],
);

export const weeklyMenuMeals = pgTable(
  'weekly_menu_meals',
  {
    id: serial('id').primaryKey(),
    menuId: text('menu_id')
      .notNull()
      .references(() => weeklyMenus.menuId, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull().$type<DayOfWeek>(), // 0=Monday … 6=Sunday
    mealType: text('meal_type').$type<MealType>().notNull(),
    description: text('description').notNull(),
    // Free-text ingredient lines for the dish, e.g. ["200g chicken breast", "1 red pepper"].
    // Null when unspecified. Deliberately unstructured — quantities/units stay in the string;
    // this is a cooking aid, not a normalised recipe model. The menu's groceries on the
    // shopping list (items with source "weekly-menu:<id>") stay the authored source of truth for what to buy.
    ingredients: text('ingredients').array(),
    kcal: integer('kcal'),
    protein: real('protein'),
    carbs: real('carbs'),
    fat: real('fat'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [
    index('idx_weekly_menu_meals_menu').on(table.menuId),
    // One meal per slot — addMealToMenu's onConflictDoNothing and the slot-addressed
    // update/delete service functions all rely on this invariant.
    unique('uq_weekly_menu_meal_slot').on(table.menuId, table.dayOfWeek, table.mealType),
  ],
);

export const weeklyMenuDayLogs = pgTable(
  'weekly_menu_day_logs',
  {
    id: serial('id').primaryKey(),
    menuId: text('menu_id')
      .notNull()
      .references(() => weeklyMenus.menuId, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull().$type<DayOfWeek>(), // 0=Monday … 6=Sunday
    mealType: text('meal_type').$type<MealType>().notNull(), // breakfast | lunch | dinner | snack
    loggedDate: date('logged_date').notNull(), // the calendar date it was logged for
    // The journal entry this marker created, so undoing a log removes exactly that row. Without
    // it the only link was (date, meal type, description), which also matches meals the user
    // entered by hand. Nullable: markers written before this column existed have no id, and the
    // entry may be deleted from the Today page independently (ON DELETE SET NULL).
    mealLogId: text('meal_log_id').references(() => mealLogs.mealId, { onDelete: 'set null' }),
    loggedAt: timestamp('logged_at').notNull().defaultNow(),
  },
  table => [unique('uq_weekly_menu_day_log').on(table.menuId, table.dayOfWeek, table.mealType)],
);
