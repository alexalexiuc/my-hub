import { McpServer } from '@modelcontextprotocol/server';
import { measurementTypeDefinitions } from '@my-hub/shared/constants';
import {
  DeleteMealSchema,
  deleteMealTool,
  GetMealsSchema,
  getMealsTool,
  LogMealSchema,
  logMealTool,
  UpdateMealSchema,
  updateMealTool,
} from './meals';
import { defineTool, toolResponse, registerTools } from '../../shared/toolsUtils';
import { getProfileTool, UpdateProfileSchema, updateProfileTool } from './profile';
import { GetDailySummarySchema, getDailySummaryTool } from './summary';
import { GetHistorySchema, getHistoryTool } from './history';
import { SetDaySchema, setDayTool } from './day';
import {
  DeleteMeasurementSchema,
  deleteMeasurementTool,
  GetMeasurementsSchema,
  getMeasurementsTool,
  LogMeasurementSchema,
  logMeasurementTool,
} from './measurement';
import {
  PlanWeekSchema,
  planWeekTool,
  GetWeeklyMenuSchema,
  getWeeklyMenuTool,
  SetMenuMealSchema,
  setMenuMealTool,
  RemoveMenuMealSchema,
  removeMenuMealTool,
  DeleteWeeklyMenuSchema,
  deleteWeeklyMenuTool,
  SetPrepNotesSchema,
  setPrepNotesTool,
  SetShoppingListSchema,
  setShoppingListTool,
} from './weekly-menu';

const caloriesTools = [
  // ---- Meal tools ----
  defineTool({
    name: 'calories_log_meal',
    description:
      'Log a meal and its calorie content. Use this after analyzing a food photo or when the user describes what they ate. The model should estimate calories and optionally macros before calling this tool. If the meal consists of multiple distinct foods (e.g. burger + fries), use the items array to log them all in a single call instead of calling this tool multiple times. ' +
      'With items, each item is stored with its own numbers; top-level calories and macros are then optional, ' +
      'and a total that disagrees with the items is refused. Pass eatenAt for a meal logged after the fact. ' +
      "The remaining block reports the meal's date against its own range: isGymDay, dayTarget / dayMin " +
      '(gym-day bonus included), remainingCalories counted down from dayTarget (the ceiling) and ' +
      'remainingToMin counted down from dayMin (the floor; zero or below once it is reached). ' +
      "Its macro goals are the date's: on a gym day the calorie bonus is added to carbs (bonus ÷ 4 g), not to protein or fat. " +
      'If the user says they did or did not train that day and isGymDay disagrees, set it with calories_set_day. ' +
      'To correct a logged entry use calories_update_meal, not delete and log again.',
    inputSchema: LogMealSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: logMealTool,
  }),
  defineTool({
    name: 'calories_get_meals',
    description:
      'Retrieve individual meal entries with their mealIds, descriptions, calories, and macros. Without a date the newest meals come first (by date, then eatenAt, so a meal added later to a past day stays on that day); with a date the day reads from morning to evening. Pass order to change that. Use when you need the latest meals, or to inspect or delete specific entries (mealId is required for deletion). For calorie summaries and trends, use calories_get_history or calories://today instead.',
    inputSchema: GetMealsSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getMealsTool,
  }),
  defineTool({
    name: 'calories_update_meal',
    description:
      'Correct a logged meal entry by its mealId: calories, macros, description, meal type, notes or when it ' +
      'was eaten. Only the fields passed change; null clears a macro or the notes. Use it when the user ' +
      'corrects a meal ("it was baked, not fried", "that was 300 g") instead of deleting and re-logging. ' +
      'A meal logged as items is one entry per item: update each entry that changed. eatenAt moves the ' +
      'entry to the date it falls on. Returns the entry and the same remaining block as calories_log_meal, ' +
      "for the entry's date.",
    inputSchema: UpdateMealSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: true },
    callback: updateMealTool,
  }),
  defineTool({
    name: 'calories_delete_meal',
    description:
      'Delete a meal entry by its mealId, when it should not be in the journal at all. To fix its numbers, ' +
      'description, type or time, use calories_update_meal instead.',
    inputSchema: DeleteMealSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: deleteMealTool,
  }),
  // ---- Profile tools ----
  defineTool({
    name: 'calories_get_profile',
    description:
      "Read the user's health profile and daily targets: age, sex, height, activity level, goal " +
      '(type, weekly rate, baseline and goal weight), calorie bounds, macro targets, gym days, ' +
      'gym-day calorie bonus (added to carbs on gym days) and training time band, plus the calculated BMR/TDEE-derived targets ' +
      '(tdee, goalCalories, minCalories, maxCalories) and the latest reading of every body measurement ' +
      '(weight, height, waist, …). ' +
      'adaptive is the TDEE measured from the last 28 finished days of logged calories and weigh-ins, over the days between the first and last weigh-in. With status ' +
      '"insufficient_data" there is no number: say what is missing (weighIns, weighInSpanDays or loggedDaysPct ' +
      'against its …Required value) and do not estimate one. With "ready", suggestedGoalCalories is the rest-day ' +
      'ceiling it suggests (at most 100 kcal a week away from the current one; the gym-day bonus comes on top). ' +
      'It is only a proposal: never apply it unless the user agrees, then save it with calories_update_profile as ' +
      'goalMaxCalories, moving goalMinCalories by the same amount if a minimum is set. ' +
      "Call this before anything that depends on the user's calorie budget, body stats or goal settings — " +
      'planning meals, judging whether a day is on target, or answering "how much should I eat". ' +
      'Same payload as the calories://profile resource; use this tool instead when resources are not ' +
      'supported or not loaded. ' +
      'Returns an empty profile object if the user has not set one up yet — say so and point them at ' +
      'Calories → Settings rather than inventing targets. ' +
      'To change any of these values use calories_update_profile; for measurement history over time use ' +
      'calories_get_measurements.',
    annotations: { readOnlyHint: true },
    callback: getProfileTool,
  }),
  defineTool({
    name: 'calories_update_profile',
    description:
      'Save or update health profile (birth date or age, sex, height, activity level, goal) and daily targets (calorie bounds, macro targets). ' +
      'Computes BMR and TDEE via the Mifflin-St Jeor equation. ' +
      'IMPORTANT: Always ask the user what their goal is (weight_loss, weight_gain, or maintain) before calling this tool. ' +
      'For weight_loss or weight_gain, also ask for the weekly rate in kg. ' +
      'Height (heightCm) is stored on the profile and only needs to be set once. ' +
      'If the user specifies macros as percentages, convert them to grams using goalMaxCalories as the reference (protein & carbs = 4 kcal/g, fat = 9 kcal/g). ' +
      'gymDays is the usual week; for a single date that differs use calories_set_day instead. ' +
      'Weight and other changing body measurements are logged separately via calories_log_measurement. ' +
      'To read the current profile without changing it, use calories_get_profile — every field is optional here, ' +
      'so only pass what the user actually wants to change.',
    inputSchema: UpdateProfileSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: updateProfileTool,
  }),
  // ---- Day tools ----
  defineTool({
    name: 'calories_set_day',
    description:
      'Say whether one date is a gym day, whatever the weekly schedule (gymDays) says: isGymDay false for a ' +
      'skipped session, true for training on a rest day, null to follow the schedule again. Use it when the user ' +
      'mentions it ("no gym today", "I trained yesterday") — do not change gymDays for a one-off. Works for past ' +
      "and future dates, and moves that date's calorie range and carbs goal by the gym-day bonus everywhere: " +
      'summaries, history, the Hub and the reports. Returns the same remaining block as calories_log_meal for ' +
      'the date, with gymDaySource "override" or "schedule".',
    inputSchema: SetDaySchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: setDayTool,
  }),
  // ---- Summary tools ----
  defineTool({
    name: 'calories_get_daily_summary',
    description:
      'Get a full calorie and macro summary for a specific date, broken down by meal type. ' +
      'Shows progress against daily targets and whether the goal was met. ' +
      "Targets are this date's: isGymDay says whether it is a training day (gymDaySource override = set with calories_set_day), dayTarget / dayMin are the " +
      "day's ceiling and floor with the gym-day bonus (gymDayBonusApplied) already added, and " +
      'remainingCalories counts down from dayTarget, remainingToMin from dayMin (zero or below once the floor ' +
      'is reached). goalCalories / minCalories / maxCalories are the ' +
      'profile-level values before the bonus — judge the day by dayTarget / dayMin, not by those. ' +
      "macroTargets are the date's macro goals: the profile's, with a gym day's bonus added to carbs. " +
      'Use this tool for a single date. For multi-day trends use calories_get_history.',
    inputSchema: GetDailySummarySchema.shape,
    annotations: { readOnlyHint: true },
    callback: getDailySummaryTool,
  }),
  defineTool({
    name: 'calories_get_history',
    description:
      'Get a calorie and weight history for a date range. Returns per-day calorie and macro totals, ' +
      'weight logs, period totals and averages vs goal. ' +
      'Each day carries its own isGymDay, dayTarget / dayMin (gym-day bonus included) and a status ' +
      '(on_target, under, over, not_logged, no_target) judged against that range — null for today and later, which are not finished; periodTarget sums ' +
      "the counted days' own dayTarget — each day's ceiling (max calories, or goal calories without a max, plus the gym-day " +
      'bonus), not goalCalories × days, so periodRemaining is room under the ceilings, not under the goal. ' +
      'Past days with nothing logged are left out of periodTarget and periodRemaining; today and later dates in the ' +
      'range always count, eaten yet or not. averageDailyCalories covers logged days only (loggedDays of totalDays). ' +
      'A null means no data, not no calories left. For the room left today alone use calories_get_daily_summary. ' +
      'startDate and endDate both default to today when omitted. ' +
      'Use instead of the calories://history-7days and calories://history-30days resources when ' +
      'a custom date range is needed or when resources are not supported.',
    inputSchema: GetHistorySchema.shape,
    annotations: { readOnlyHint: true },
    callback: getHistoryTool,
  }),
  // ---- Measurement tools ----
  defineTool({
    name: 'calories_log_measurement',
    description:
      'Log a body measurement (weight, height, waist, etc.). Each entry is timestamped so you can track progress over time. Use calories_get_measurement_types to see available types.',
    inputSchema: LogMeasurementSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: logMeasurementTool,
  }),
  defineTool({
    name: 'calories_get_measurements',
    description:
      'Retrieve logged body measurements. Filter by type, date range, or get all. Useful for tracking progress.',
    inputSchema: GetMeasurementsSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getMeasurementsTool,
  }),
  defineTool({
    name: 'calories_get_measurement_types',
    description: 'List all available measurement types with their units (weight in kg, height in cm, etc.)',
    annotations: { readOnlyHint: true },
    callback: async () => {
      return toolResponse(measurementTypeDefinitions.map(t => ({ key: t.key, label: t.label, unit: t.unit })));
    },
  }),
  defineTool({
    name: 'calories_delete_measurement',
    description: 'Delete a measurement entry by its ID.',
    inputSchema: DeleteMeasurementSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: deleteMeasurementTool,
  }),
  // ---- Weekly menu tools ----
  defineTool({
    name: 'calories_plan_week',
    description:
      'Plan a full week of meals for a specific week, saving them as a weekly menu. ' +
      'Use this when the user asks you to plan meals for a week, create a menu, or suggest what to eat. ' +
      'IMPORTANT: Before calling this tool, follow these steps in order: ' +
      '1. Call calories_get_weekly_menu (without weekStart) to fetch the last few weeks of menus. ' +
      'Use this history to respect the meals the user clearly repeats (their staples). ' +
      'Absent such a signal — including the very first menu, when there is no history at all — plan for VARIETY by ' +
      'default: vary the dish across the week in every slot, and never put the same breakfast, lunch or dinner on all ' +
      'seven days. The user should have to ask for repetition, not for variety. ' +
      'The one thing that earns a repeat is batch cooking that genuinely saves work: cook one large batch and eat it ' +
      'on 2-3 days (e.g. roast 1 kg chicken on Sunday for Mon/Thu/Sun), and say so in prepNotes. Repeating a dish that ' +
      'needs no real prep (cereal, yoghurt, toast) saves nothing and only makes the week monotonous. ' +
      'Do not swing the other way either — 28 entirely different dishes is unrealistic to shop for and cook. ' +
      '2. Call calories_get_profile (or read the calories://profile resource) ' +
      "to know the user's daily calorie target (min/max), macro goals (protein, carbs, fat), goal type (weight_loss, weight_gain, maintain), " +
      "and any dietary notes. Plan every day's meals to hit those targets. " +
      "Then call calories_get_weekly_menu with the weekStart you are planning and use its gymDays, not the profile's. " +
      'If no profile is set, proceed with creating a balanced default menu anyway, ' +
      'but inform the user that no calorie goal is configured and their meals were not tailored to specific targets — ' +
      'suggest they set up their profile under Calories → Settings to get personalised menus in future. ' +
      'Plan all 7 days with breakfast, lunch, dinner, and snack. Include estimated calories and macros for each meal, ' +
      'plus per-meal ingredients for any dish that needs cooking. ' +
      '3. On gym days, shape the day around the profile\'s gymTime ("morning" | "midday" | "evening"): keep the meal ' +
      'before training lighter and carb-led so it digests in time, and make the meal after it the largest and most ' +
      'protein-heavy. Morning training makes breakfast the recovery meal (a small pre_workout snack before it, if any); ' +
      'evening training makes dinner the recovery meal and lunch the fuel. Add explicit pre_workout / post_workout ' +
      'meals only where they earn their place — do not add four extra slots a week for the sake of it. ' +
      'If gymDays are set but gymTime is null, ask the user when they train rather than guessing. ' +
      "A gym day's extra calories go to carbs: its carbs target is macros.carbs + gymDayExtraCarbsG; protein and fat stay the same. " +
      'In the SAME call, also provide prepNotes (batch-cooking / "cook once, eat twice" guidance) and a shoppingList ' +
      "(the same ingredients aggregated across the week with quantities — per-meal amounts stay on each meal's " +
      "ingredients field) so the whole week is planned in one go. The groceries go on the user's shopping list " +
      '(shared with family when that list is shared); tell the user which list the response names. ' +
      'The menu is saved to the hub and the user can view it under Calories → Weekly Menu. ' +
      'If a menu already exists for that week it is re-planned in place: days that have already passed keep their ' +
      'meals and logged ticks, and everything from today on is replaced. ' +
      "The tool returns userTargets and any warnings if days exceed or fall below the user's calorie targets. " +
      'To adjust a single meal afterwards use calories_set_menu_meal; to update just the notes or shopping list use ' +
      'calories_set_prep_notes or calories_set_shopping_list — do not re-plan the whole week.',
    inputSchema: PlanWeekSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: planWeekTool,
  }),
  defineTool({
    name: 'calories_get_weekly_menu',
    description:
      'Retrieve a saved weekly meal plan. Pass weekStart (Monday YYYY-MM-DD) to get a specific week, or omit to list all saved menus. ' +
      "With weekStart, gymDays (0=Mon … 6=Sun) are that week's real gym days, calories_set_day changes included, " +
      "returned even without a menu; without it, the profile's usual days. " +
      "Never save one week's gymDays to the profile.",
    inputSchema: GetWeeklyMenuSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getWeeklyMenuTool,
  }),
  defineTool({
    name: 'calories_set_menu_meal',
    description:
      'Set a single meal slot in an existing weekly menu — adds the meal if the slot is empty, or ' +
      'replaces the existing dish if that (day, mealType) slot is already filled. ' +
      'Use this whenever the user wants to change one specific meal without re-planning the whole week — ' +
      'e.g. "change my Thursday lunch", "I don\'t feel like salmon tonight, give me something else", or ' +
      'add a pre-workout / post-workout meal to a day. ' +
      'Before calling: ' +
      '1. Call calories_get_weekly_menu with the weekStart to get the menuId and see any current meal in that slot. ' +
      "2. Generate a dish that fits the same calorie slot and the user's dietary profile. " +
      '3. Call this tool with the meal details. ' +
      'Only the specified slot is affected — all other days and meals remain untouched. ' +
      'The whole slot is overwritten, so re-send ingredients and macros with every call — anything omitted is cleared. ' +
      "Swapping a dish does not update the week's groceries; if the new ingredients change what the user needs " +
      'to buy, follow up with calories_set_shopping_list.',
    inputSchema: SetMenuMealSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: setMenuMealTool,
  }),
  defineTool({
    name: 'calories_remove_menu_meal',
    description:
      'Remove a single meal slot from an existing weekly menu without replacing the whole week. ' +
      'Use this when the user wants to drop a specific planned meal — e.g. "remove my Tuesday snack". ' +
      'Before calling: get the menuId by calling calories_get_weekly_menu with the weekStart. ' +
      'To replace a meal with a different one, use calories_set_menu_meal instead. ' +
      'To clear an entire week, use calories_delete_weekly_menu.',
    inputSchema: RemoveMenuMealSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: true },
    callback: removeMenuMealTool,
  }),
  defineTool({
    name: 'calories_delete_weekly_menu',
    description:
      'Delete an entire weekly meal plan and all of its meals. ' +
      "Use this when the user wants to clear or remove a whole week's menu. " +
      'Before calling: get the menuId by calling calories_get_weekly_menu (with or without weekStart). ' +
      'This cannot be undone. To replace a week with a new plan instead, use calories_plan_week (it re-plans ' +
      'that week from today on). To remove just one meal, use calories_remove_menu_meal.',
    inputSchema: DeleteWeeklyMenuSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: true },
    callback: deleteWeeklyMenuTool,
  }),
  defineTool({
    name: 'calories_set_prep_notes',
    description:
      "Set or update the week's prep & cooking notes on an existing menu without re-planning the meals. " +
      'Use this for batch-cooking and "cook once, eat twice" guidance — e.g. "Roast 1kg chicken Sunday → ' +
      'Mon lunch, Thu & Sun dinner." Before calling, get the menuId from calories_get_weekly_menu. ' +
      'Pass an empty string to clear the notes.',
    inputSchema: SetPrepNotesSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: setPrepNotesTool,
  }),
  defineTool({
    name: 'calories_set_shopping_list',
    description:
      "Replace a menu's groceries on the user's shopping list — ingredients aggregated across all planned meals, " +
      'one entry per product with a quantity (e.g. {"text": "chicken breast", "quantity": "1 kg"}). ' +
      'Use this when the user asks for the shopping list of a menu, or after editing the menu. Before calling, get ' +
      "the menuId from calories_get_weekly_menu. The menu's groceries not bought yet are replaced; bought ones and " +
      'things added by hand stay. Pass an empty array to remove the unbought ones. Tell the user which list.',
    inputSchema: SetShoppingListSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: setShoppingListTool,
  }),
];

export function registerCaloriesTools(server: McpServer): void {
  registerTools(server, caloriesTools);
}
