'use client';

import { formatCompact, formatMoney } from '@my-hub/shared/utils';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { tooltipBoxStyle } from '../ui';
import type { SupportedCurrency } from '@my-hub/shared/constants';
import type { MonthlyTrendSeries } from '@/app/api/finances/reporting/monthly-trend/route';

export type TrendLine = MonthlyTrendSeries & { label: string; color: string; highlighted: boolean };

type AllMonthsTrendChartProps = {
  lines: TrendLine[];
  currency: SupportedCurrency;
};

const DAY_TICKS = [1, 5, 10, 15, 20, 25, 30];

/** Cumulative spending per day, one line per month laid over a shared 1–31 day axis. */
export function AllMonthsTrendChart({ lines, currency }: AllMonthsTrendChartProps) {
  if (lines.length === 0) return null;

  const rows = Array.from({ length: 31 }, (_, i) => {
    const row: Record<string, number | null> = { day: i + 1 };
    for (const line of lines) row[line.month] = line.values[i] ?? null;
    return row;
  });

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={rows} margin={{ top: 14, right: 8, bottom: 0, left: 8 }}>
        <CartesianGrid horizontal vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
        <XAxis
          dataKey="day"
          axisLine={false}
          tickLine={false}
          tick={{ fill: 'var(--subtle)', fontSize: 10 }}
          ticks={DAY_TICKS}
          interval={0}
          padding={{ left: 4, right: 4 }}
        />
        <YAxis
          mirror
          orientation="left"
          width={40}
          axisLine={false}
          tickLine={false}
          tickCount={4}
          domain={[0, 'auto']}
          tick={{ fill: 'var(--subtle)', fontSize: 10, dy: -6, textAnchor: 'start' }}
          tickFormatter={(v: number) => formatCompact(v)}
        />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const entries = payload
              .filter(p => typeof p.value === 'number')
              .sort((a, b) => (b.value as number) - (a.value as number));
            return (
              <div style={tooltipBoxStyle}>
                <div style={{ color: 'var(--muted)', fontSize: 10, marginBottom: 4 }}>Day {label}</div>
                {entries.map(p => (
                  <div key={String(p.dataKey)} style={{ color: p.color as string, marginBottom: 2 }}>
                    {p.name}: {formatMoney(p.value as number, currency)}
                  </div>
                ))}
              </div>
            );
          }}
        />
        {lines.map(line => (
          <Line
            key={line.month}
            type="monotone"
            dataKey={line.month}
            name={line.label}
            stroke={line.color}
            strokeWidth={line.highlighted ? 2.5 : 1.25}
            strokeOpacity={line.highlighted ? 1 : 0.85}
            dot={false}
            activeDot={{ r: 3, fill: line.color, strokeWidth: 0 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
