import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { dateToString, shiftDateStr } from '@my-hub/shared/utils';
import { LastSevenDays } from './LastSevenDays';

const today = dateToString(new Date());
const days = Array.from({ length: 7 }, (_, i) => ({
  date: shiftDateStr(today, i - 6),
  kcal: 1800,
  protein: 100,
  carbs: 0,
  fat: 0,
  mealCount: 2,
  target: 2000,
  min: 1500,
  isGymDay: false,
  gymDaySource: 'schedule',
  gymDayBonus: 0,
}));

vi.mock('./calendar/useCalendarDays', () => ({ useCalendarDays: () => ({ days, error: null }) }));
vi.mock('next/link', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

describe('LastSevenDays', () => {
  // The card is the habit signal and stays on the week up to today; viewing an older day on Today
  // marks that day in the strip instead.
  it('marks the day being viewed', () => {
    const viewed = shiftDateStr(today, -2);
    const { container } = render(<LastSevenDays proteinGoalG={null} selectedDate={viewed} />);
    const current = container.querySelectorAll('[aria-current="date"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.querySelector('[title]')?.getAttribute('title')).toContain('1800 kcal');
  });

  it('marks nothing extra when the viewed day is today', () => {
    const { container } = render(<LastSevenDays proteinGoalG={null} selectedDate={today} />);
    expect(container.querySelectorAll('[aria-current="date"]')).toHaveLength(0);
    expect(screen.getByText('Last 7 days')).toBeTruthy();
  });
});
