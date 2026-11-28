'use client';

import { cn } from '@/lib/utils';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { Card } from '@/components';
import { MACRO_COLORS } from './constants';
import { macroCalorieSplit, macroGoalState, pctOfTotal } from './calories.utils';

interface Props {
  protein: number;
  carbs: number;
  fat: number;
  goalProtein: number | null;
  goalCarbs: number | null;
  goalFat: number | null;
  /**
   * The day's logged calories, shown in the centre. The macros' own kcal (4/4/9 per gram) rarely
   * matches what was logged, and showing that figure there put 1,023 beside a logged 1,045.
   */
  kcal: number;
  /** Use the bordered-card-at-all-sizes style instead of the default mobile full-bleed — for
   * embedding inside a modal or another card, where full-bleed would break out of the parent's
   * own padding. */
  compact?: boolean;
}

export function MacroChart({ protein, carbs, fat, goalProtein, goalCarbs, goalFat, kcal, compact }: Props) {
  const { proteinCal, carbsCal, fatCal, total } = macroCalorieSplit(protein, carbs, fat);

  const data = [
    {
      name: 'Carbs',
      macro: 'carbs' as const,
      value: carbsCal,
      grams: carbs,
      goal: goalCarbs,
      color: MACRO_COLORS.carbs,
    },
    {
      name: 'Protein',
      macro: 'protein' as const,
      value: proteinCal,
      grams: protein,
      goal: goalProtein,
      color: MACRO_COLORS.protein,
    },
    { name: 'Fat', macro: 'fat' as const, value: fatCal, grams: fat, goal: goalFat, color: MACRO_COLORS.fat },
  ];

  const pct = (val: number) => pctOfTotal(val, total);

  return (
    <Card className="p-5" compact={compact}>
      <h2 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Macro split</h2>
      {total === 0 ? (
        <div className="flex h-32 items-center justify-center">
          <p className="text-sm text-[var(--subtle)]">No macros logged for this day</p>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          {/* Donut */}
          <div className="relative w-[130px] h-[130px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  cx="50%"
                  cy="50%"
                  innerRadius={38}
                  outerRadius={56}
                  dataKey="value"
                  strokeWidth={0}
                  animationDuration={800}
                >
                  {data.map(entry => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--card2)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    fontSize: 13,
                    color: 'var(--text)',
                  }}
                  formatter={(value, name) => {
                    const item = data.find(d => d.name === name);
                    return [`${item?.grams ?? 0}g (${value} kcal)`, name];
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-lg font-bold">{kcal}</span>
              <span className="text-[10px] text-[var(--subtle)]">kcal</span>
            </div>
          </div>

          {/* Legend */}
          <div className="flex-1 space-y-3">
            {data.map(entry => {
              const state = macroGoalState(entry.macro, entry.grams, entry.goal);
              const reachedFloor = state === 'reached';
              const exceeded = state === 'exceeded';
              const barColor = exceeded ? 'var(--red)' : reachedFloor ? 'var(--green)' : entry.color;
              return (
                <div key={entry.name} className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: barColor }} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-[var(--muted)]">{entry.name}</span>
                      <span
                        className={cn(
                          'text-xs',
                          exceeded
                            ? 'font-medium text-[var(--red)]'
                            : reachedFloor
                              ? 'font-medium text-[var(--green)]'
                              : 'text-[var(--subtle)]',
                        )}
                      >
                        {/* Grams first for every macro, so the three rows read alike. */}
                        {entry.goal !== null
                          ? `${entry.grams}g / ${entry.goal}g`
                          : `${entry.grams}g · ${pct(entry.value)}%`}
                      </span>
                    </div>
                    <div className="mt-0.5 h-1.5 w-full rounded-full bg-[var(--card2)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width:
                            entry.goal !== null
                              ? `${Math.min(100, Math.round((entry.grams / entry.goal) * 100))}%`
                              : `${pct(entry.value)}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}
