'use client';

import { cn } from '@/lib/utils';
import { dayTargetStatus, formatDayHeadingLong } from '@my-hub/shared/utils';
import { dayStatusColor, macroCalorieSplit } from '../calories.utils';
import { MACRO_COLORS } from '../constants';
import { MenuStatusBadge } from './MenuStatusBadge';
import { MenuStatusIcon } from './MenuStatusIcon';
import { MENU_STATUS_LABEL, menuDayStatus } from './calendar.utils';
import type { CalendarDay } from './types';
import type { MonthGridDay } from '@my-hub/shared/utils';
import type { DayRelation } from './calendar.utils';

type DayCellProps = {
  day: MonthGridDay;
  summary?: CalendarDay;
  isToday: boolean;
  isPast: boolean;
  onSelect: (date: string) => void;
};

/**
 * One month-grid cell: the day number and, once meals are logged, the kcal total tinted by the
 * day's `dayTargetStatus` verdict through `dayStatusColor` — the same colour the seven-day dots,
 * the legend and the day detail's bar use, so a day reads the same wherever it appears.
 *
 * Desktop and mobile render genuinely different layouts rather than the same content resized: a
 * square desktop cell only has room for a thin macro bar and a small corner badge, while a taller
 * mobile cell shows the kcal alone with a bigger status icon.
 */
export function DayCell({ day, summary, isToday, isPast, onSelect }: DayCellProps) {
  const kcal = summary?.kcal ?? 0;
  const hasData = (summary?.mealCount ?? 0) > 0;
  // Today stays neutral until it's over: tinting it red/amber at breakfast reads as a verdict
  // on a day that hasn't finished.
  const color = isToday || !summary ? 'var(--text)' : dayStatusColor(dayTargetStatus(summary));
  const dayNum = Number(day.date.slice(-2));
  const {
    proteinCal,
    carbsCal,
    fatCal,
    total: macroTotal,
  } = macroCalorieSplit(summary?.protein ?? 0, summary?.carbs ?? 0, summary?.fat ?? 0);
  // A single derived relation instead of passing isPast/isToday through separately — the pair
  // can't both be true, but nothing enforces that at the call site, so menuDayStatus takes one
  // value with the invalid combination made unrepresentable.
  const dayRelation: DayRelation = isToday ? 'today' : isPast ? 'past' : 'future';
  const status = menuDayStatus(summary?.hasMenu ?? false, summary?.menuLogged ?? false, dayRelation);

  const cellStyle =
    day.inMonth && hasData && !isToday
      ? { backgroundColor: `color-mix(in srgb, ${color} 16%, var(--card2))`, borderColor: color }
      : undefined;

  return (
    <button
      type="button"
      // A neighbouring month's day has no summary loaded here: opening it showed "Nothing logged"
      // above that day's meals. Its own month shows it.
      disabled={!day.inMonth}
      onClick={() => onSelect(day.date)}
      aria-haspopup="dialog"
      aria-label={[
        formatDayHeadingLong(day.date),
        hasData ? `${Math.round(kcal)} kcal` : null,
        MENU_STATUS_LABEL[status],
      ]
        .filter(Boolean)
        .join(', ')}
      className={cn(
        'relative flex flex-col items-center rounded-lg border text-center transition-colors',
        day.inMonth ? 'border-[var(--border)] bg-[var(--card2)]' : 'border-transparent bg-transparent opacity-40',
        isToday && 'border-dashed border-[var(--accent)]',
        // A day outside the month stays borderless, hovered or not, like its neighbours.
        day.inMonth && 'hover:border-[var(--accent)]/60',
      )}
      style={cellStyle}
    >
      {/* Desktop: compact square cell — day number, kcal, thin macro bar, corner menu badge. */}
      <div
        data-layout="desktop"
        className="hidden aspect-square w-full flex-col items-center justify-center gap-0.5 md:flex"
      >
        {day.inMonth && <MenuStatusBadge status={status} />}
        <span className={cn('text-[10px]', day.inMonth ? 'text-[var(--muted)]' : 'text-[var(--subtle)]')}>
          {dayNum}
        </span>
        {day.inMonth && hasData && (
          <span className="text-[11px] font-semibold" style={{ color }}>
            {Math.round(kcal)}
          </span>
        )}
        {day.inMonth && hasData && macroTotal > 0 && (
          <div className="flex h-[3px] w-3/4 max-w-[28px] overflow-hidden rounded-full">
            <div style={{ width: `${(proteinCal / macroTotal) * 100}%`, backgroundColor: MACRO_COLORS.protein }} />
            <div style={{ width: `${(carbsCal / macroTotal) * 100}%`, backgroundColor: MACRO_COLORS.carbs }} />
            <div style={{ width: `${(fatCal / macroTotal) * 100}%`, backgroundColor: MACRO_COLORS.fat }} />
          </div>
        )}
      </div>

      {/* Mobile: kcal only — three macro percentages in every cell were noise at phone width, and
          the day's macros are one tap away. A bigger status icon is anchored to the bottom
          instead of a tiny corner badge. */}
      <div
        data-layout="mobile"
        className="flex aspect-4/5 w-full flex-col items-center justify-between gap-0.5 py-1.5 md:hidden"
      >
        <span className={cn('text-[10px]', day.inMonth ? 'text-[var(--muted)]' : 'text-[var(--subtle)]')}>
          {dayNum}
        </span>

        {day.inMonth && hasData && (
          <span className="text-xs font-semibold leading-none" style={{ color }}>
            {Math.round(kcal)}
          </span>
        )}

        {day.inMonth && <MenuStatusIcon status={status} className="mt-auto" />}
      </div>
    </button>
  );
}
