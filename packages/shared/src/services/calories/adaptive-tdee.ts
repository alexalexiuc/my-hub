/**
 * Adaptive TDEE service.
 *
 * Exports:
 *   getAdaptiveTdee — a user's measured TDEE and suggested target over the last finished days
 */
import { AdaptiveTdeeRules, MeasurementTypes } from '../../constants';
import { estimateAdaptiveTdee, type AdaptiveTdee } from '../../utils/adaptive-tdee';
import { withGymDayOverride } from '../../utils/calories';
import { shiftDateStr } from '../../utils/dates';
import { getMeasurements } from '../measurements/measurements';
import { getDailySummariesForRange } from './day-summaries';
import { getDayTargetsForRange, type DayTargetInputs } from './day-targets';

/**
 * The user's TDEE measured from the last `AdaptiveTdeeRules.windowDays` finished days (yesterday
 * back), and the target it suggests; `insufficient_data` until there are enough weigh-ins and logged
 * days. Read-only: applying a suggestion is a profile update the user agrees to.
 *
 * @param today  - YYYY-MM-DD in the user's timezone; not part of the window.
 * @param inputs - The profile and latest weight the caller already loaded.
 */
export async function getAdaptiveTdee(userId: string, today: string, inputs: DayTargetInputs): Promise<AdaptiveTdee> {
  const { profile } = inputs;
  const start = shiftDateStr(today, -AdaptiveTdeeRules.windowDays);
  const end = shiftDateStr(today, -1);
  const weekAgo = shiftDateStr(today, -7);
  const [days, weighIns, targets] = await Promise.all([
    getDailySummariesForRange(userId, start, end),
    getMeasurements(userId, { typeKey: MeasurementTypes.Weight, dateFrom: start, dateTo: end, limit: 500 }),
    getDayTargetsForRange(userId, start, today, inputs),
  ]);

  const current = targets.get(today)!;
  return estimateAdaptiveTdee({
    days: days.map(day => ({ ...day, isGymDay: targets.get(day.date)!.isGymDay })),
    weighIns,
    goalType: profile?.goalType ?? null,
    goalWeeklyRateKg: profile?.goalWeeklyRateKg ?? null,
    gymDayBonus: current.gymDayBonus,
    currentTarget: withGymDayOverride(current, false).target,
    targetWeekAgo: withGymDayOverride(targets.get(weekAgo)!, false).target,
  });
}
