import { McpServer } from '@modelcontextprotocol/server';
import { defineResource, registerResources } from '../../shared/toolsUtils';
import { getHistory7DaysResource } from './history-7days';
import { getHistory30DaysResource } from './history-30days';
import { getProfileResource } from './profile';
import { getTodayResource } from './today';

const caloriesResources = [
  defineResource({
    name: 'calories-profile',
    uri: 'calories://profile',
    description:
      "User's health profile: TDEE, calorie targets (goal, min, max), the TDEE measured from intake and weight (adaptive), and latest body measurements. Read when you need the user's calorie budget, body stats, or goal settings. Use the calories_get_profile tool instead when resources are not supported — it returns the same payload.",
    mimeType: 'application/json',
    callback: getProfileResource,
  }),
  defineResource({
    name: 'calories-today',
    uri: 'calories://today',
    description:
      "All meals logged today with totals (kcal, macros) and progress against the user's daily calorie targets.",
    mimeType: 'application/json',
    callback: getTodayResource,
  }),
  defineResource({
    name: 'calories-history-7days',
    uri: 'calories://history-7days',
    description:
      'Rolling 7-day summary (today and the 6 preceding days). Per-day calories and macros (protein, carbs, fat), weight logs for the period, and period totals and averages vs goal. The period target, room left and average count logged days only (loggedDays of totalDays): say so when some days are missing, and never present periodTarget as the target for the whole week. All three are null when nothing is logged (no data, not no calories left). Use for questions about recent progress, weekly trends, or short-term weight changes.',
    mimeType: 'application/json',
    callback: getHistory7DaysResource,
  }),
  defineResource({
    name: 'calories-history-30days',
    uri: 'calories://history-30days',
    description:
      'Rolling 30-day summary. Same structure as calories://history-7days, period figures over logged days only included, but covering the last 30 days. Use for longer-term trend analysis, monthly progress reviews, or patterns in calorie intake and weight.',
    mimeType: 'application/json',
    callback: getHistory30DaysResource,
  }),
];

export function registerCaloriesResources(server: McpServer): void {
  registerResources(server, caloriesResources);
}
