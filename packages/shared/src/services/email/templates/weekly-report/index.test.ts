import { describe, expect, it } from 'vitest';
import { buildWeeklyReportHtml } from './index';
import type { BuildWeeklyReportHtmlData, DayData } from './types';

const WEEK_START = new Date('2026-11-23T00:00:00Z');

function day(i: number, kcal: number, extra: Partial<DayData> = {}): DayData {
  const date = new Date(WEEK_START.getTime() + i * 86_400_000).toISOString().slice(0, 10);
  return { date, kcal, protein: 0, carbs: 0, fat: 0, hasData: kcal > 0, target: 2000, ...extra };
}

function report(overrides: Partial<BuildWeeklyReportHtmlData>): string {
  return buildWeeklyReportHtml({
    weekStart: WEEK_START,
    weekEnd: new Date('2026-11-29T00:00:00Z'),
    weekNumber: 48,
    year: 2026,
    goalMaxCalories: 2000,
    goalMinCalories: 1500,
    goalWeeklyRateKg: -0.5,
    goalDirection: -1,
    bmr: 1700,
    tdee: 2500,
    days: Array.from({ length: 7 }, (_, i) => day(i, 1800)),
    weightPoints: [],
    latestMeasurements: {},
    priorWeekWeight: null,
    ...overrides,
  });
}

/** The visible text of the rendered report, tags and CSS stripped. */
function text(html: string): string {
  return html
    .replace(/<style>[\s\S]*?<\/style>/, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
}

describe('buildWeeklyReportHtml', () => {
  // Monday morning of the current week: one breakfast logged, nothing finished yet.
  it('does not judge a week whose days are all still to come', () => {
    const days = Array.from({ length: 7 }, (_, i) => day(i, i === 0 ? 690 : 0, { inProgress: true }));
    const out = text(report({ days, asOf: '2026-11-23' }));

    expect(out).toContain('In progress');
    expect(out).not.toContain('Rebuild consistency');
    expect(out).not.toMatch(/Days on target 1 \/ 1/);
    expect(out).not.toContain('Calories under target');
    expect(out).toContain('Up to Nov 23, 2026');
  });

  it('counts only finished days in the logged badge', () => {
    const days = Array.from({ length: 7 }, (_, i) => day(i, i < 3 ? 1800 : 0, { inProgress: i >= 2 }));
    expect(text(report({ days }))).toContain('2/2 logged');
  });

  // The badge used to read "On track" right above "behind plan".
  it('says "Behind plan" when intake is fine but the scale is behind the projection', () => {
    const out = text(
      report({
        priorWeekWeight: 90,
        weightPoints: [{ date: '2026-11-29', value: 90.3 }],
      }),
    );
    expect(out).toContain('Behind plan');
    expect(out).not.toContain('On track');
    expect(out).toContain('behind plan');
  });

  it('says "On track" when both intake and the scale are on plan', () => {
    const out = text(report({ priorWeekWeight: 90, weightPoints: [{ date: '2026-11-29', value: 89.4 }] }));
    expect(out).toContain('On track');
  });

  // A finished week whose last weigh-in is Wednesday's: measured against Sunday's full-week loss,
  // a reading on pace for Wednesday read as behind.
  it('judges a finished week’s last weigh-in against the plan line on its own day', () => {
    const out = text(
      report({
        weightPoints: [
          { date: '2026-11-23', value: 80 },
          { date: '2026-11-25', value: 79.8 },
        ],
      }),
    );
    expect(out).toContain('On track');
    expect(out).not.toContain('Behind plan');
  });

  // With no Monday or prior-week weight, the week starts at its first reading; the plan line used
  // to start on Monday anyway, so a lone Thursday reading compared with itself was "Behind plan".
  it('does not judge the scale from a single weigh-in compared with itself', () => {
    const out = text(report({ weightPoints: [{ date: '2026-11-26', value: 80 }] }));
    expect(out).not.toContain('Behind plan');
    expect(out).not.toContain('behind plan');
  });

  // A prior-week weight exists, but the start is Monday's own reading: with no later one there is
  // nothing to compare it with, though it used to be measured against itself as "on plan".
  it('does not compare a lone Monday reading with itself when last week has a weight', () => {
    const out = text(report({ priorWeekWeight: 90, weightPoints: [{ date: '2026-11-23', value: 89 }] }));
    expect(out).toContain('Need more weigh-ins');
  });

  // The projected end and the chart's plan line start where the verdict's does: on Thursday.
  it('projects the end of the week from the first reading’s day, not a full week from Monday', () => {
    const out = text(report({ weightPoints: [{ date: '2026-11-26', value: 80 }] }));
    // 80 kg less half a week of 0.5 kg/week, not the full 0.5 (79.5).
    expect(out).toMatch(/Projected end-of-week 79\.(75|8) kg/);
  });

  it('measures the plan from the day of the first reading when the week has no starting weight', () => {
    const out = text(
      report({
        weightPoints: [
          { date: '2026-11-26', value: 80 },
          { date: '2026-11-29', value: 79.75 },
        ],
      }),
    );
    expect(out).toContain('On track');
    expect(out).not.toContain('Behind plan');
  });

  // The shared rule: a day below its floor is not on target, the same verdict monthly and Progress give.
  it('does not count a day under the floor as on target', () => {
    const days = Array.from({ length: 7 }, (_, i) => day(i, i === 0 ? 600 : 1800, { min: 1500 }));
    expect(text(report({ days }))).toContain('Days on target 6 / 7');
  });
});
