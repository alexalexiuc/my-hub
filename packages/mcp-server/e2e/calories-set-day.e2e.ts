import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getE2eEnv } from './helpers/env.js';
import { generateToken } from './helpers/token.js';
import { createMcpClient, parseToolResult, type McpClient } from './helpers/mcp-client.js';

interface DayFields {
  isGymDay: boolean;
  gymDaySource: 'override' | 'schedule';
  dayTarget: number | null;
  dayMin: number | null;
}

interface ProfileSnapshot {
  profile: {
    goalMinCalories?: number;
    goalMaxCalories?: number;
    goalCarbsG?: number;
    gymDays?: number[];
    gymDayCalorieBonus?: number;
  };
  adaptive: { status: string; tdee: number | null; weighInsRequired: number };
}

/**
 * One date set apart from the weekly gym days: the summary and the history must both follow it, and
 * go back to the schedule when it is removed. Dates far in the future, so nothing is frozen there.
 */
describe('calories — calories_set_day', () => {
  let client: McpClient;
  let saved: ProfileSnapshot['profile'] = {};
  const tuesday = '2099-01-06';
  const thursday = '2099-01-08';

  const call = async <T>(name: string, args: Record<string, unknown>) =>
    parseToolResult<T>(await client.callTool({ name, arguments: args }));
  const setDay = async (date: string, isGymDay: boolean | null) =>
    (await call<{ remaining: DayFields & { macros: { goalCarbsG: number } } }>('calories_set_day', { date, isGymDay }))
      .remaining;
  const inSummary = (date: string) => call<DayFields>('calories_get_daily_summary', { date });
  const inHistory = async (date: string) =>
    (await call<{ days: DayFields[] }>('calories_get_history', { startDate: date, endDate: date })).days[0]!;

  beforeAll(async () => {
    const { baseUrl } = getE2eEnv();
    client = await createMcpClient(baseUrl, '/calories/mcp', await generateToken());
    saved = (await call<ProfileSnapshot>('calories_get_profile', {})).profile;
    await call('calories_update_profile', {
      goalMinCalories: 2700,
      goalMaxCalories: 2800,
      goalCarbsG: 340,
      gymDays: [0, 2, 3, 4],
      gymDayCalorieBonus: 300,
    });
  });

  afterAll(async () => {
    try {
      await setDay(tuesday, null);
      await setDay(thursday, null);
      await call('calories_update_profile', {
        goalMinCalories: saved.goalMinCalories ?? null,
        goalMaxCalories: saved.goalMaxCalories ?? null,
        goalCarbsG: saved.goalCarbsG ?? null,
        gymDays: saved.gymDays ?? null,
        gymDayCalorieBonus: saved.gymDayCalorieBonus ?? null,
      });
    } catch {
      // best-effort cleanup — never fail the run on it
    }
    await client.close();
  });

  it('takes the bonus off a skipped gym day, in the summary and the history alike', async () => {
    const skipped = { isGymDay: false, gymDaySource: 'override', dayTarget: 2800, dayMin: 2700 };
    expect(await setDay(thursday, false)).toMatchObject({ ...skipped, macros: { goalCarbsG: 340 } });
    expect(await inSummary(thursday)).toMatchObject(skipped);
    expect(await inHistory(thursday)).toMatchObject(skipped);
  });

  it("gives a week's own gym days before it has a menu, and the usual ones without a week", async () => {
    expect(await call('calories_get_weekly_menu', { weekStart: '2099-01-05' })).toMatchObject({ gymDays: [0, 2, 4] });
    expect(await call('calories_get_weekly_menu', {})).toMatchObject({ gymDays: [0, 2, 3, 4] });
  });

  it('adds the bonus to a rest day trained on, and survives a change of the weekly days', async () => {
    const trained = { isGymDay: true, gymDaySource: 'override', dayTarget: 3100, dayMin: 3000 };
    expect(await setDay(tuesday, true)).toMatchObject({ ...trained, macros: { goalCarbsG: 415 } });
    await call('calories_update_profile', { gymDays: [3] });
    expect(await inSummary(tuesday)).toMatchObject(trained);
  });

  it('replaces an earlier answer, and follows the schedule again on null', async () => {
    expect(await setDay(thursday, true)).toMatchObject({ isGymDay: true, gymDaySource: 'override', dayTarget: 3100 });
    expect(await setDay(tuesday, null)).toMatchObject({ isGymDay: false, gymDaySource: 'schedule', dayTarget: 2800 });
    expect(await inHistory(tuesday)).toMatchObject({ gymDaySource: 'schedule', dayTarget: 2800 });
  });

  it('reports the measured TDEE state with the profile', async () => {
    const { adaptive } = await call<ProfileSnapshot>('calories_get_profile', {});
    expect(['ready', 'insufficient_data']).toContain(adaptive.status);
    expect(adaptive.weighInsRequired).toBe(8);
    if (adaptive.status === 'insufficient_data') expect(adaptive.tdee).toBeNull();
  });
});
