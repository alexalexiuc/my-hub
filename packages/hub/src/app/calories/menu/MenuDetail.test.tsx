import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MenuDetail } from './MenuDetail';
import type { DayTarget } from './menu.utils';
import type { WeeklyMenu } from './types';

const createdAt = new Date('2026-12-20T10:00:00Z');
const menu: WeeklyMenu = {
  menuId: 'menu-1',
  userId: 'user-1',
  weekStart: '2026-12-21',
  title: null,
  notes: null,
  createdAt,
  updatedAt: createdAt,
  meals: ([1, 3] as const).map(dayOfWeek => ({
    id: dayOfWeek,
    menuId: 'menu-1',
    dayOfWeek,
    mealType: 'lunch',
    description: 'Rice and chicken',
    ingredients: null,
    kcal: 700,
    protein: 40,
    carbs: 80,
    fat: 15,
    createdAt,
  })),
};

/** The user usually trains on Thursday, and moved this week's session to Tuesday. */
const dayTargets: DayTarget[] = Array.from({ length: 7 }, (_, d) => ({
  target: 2800,
  min: 2700,
  isGymDay: d === 1,
  gymDaySource: d === 1 || d === 3 ? 'override' : 'schedule',
  gymDayBonus: 300,
}));

describe('MenuDetail', () => {
  afterEach(cleanup);

  it("labels the shared text with the week's own gym days, not the usual ones", () => {
    render(
      <MenuDetail
        menu={menu}
        loggedMeals={{}}
        gymDays={[3]}
        dayTargets={dayTargets}
        gymTime={null}
        onMealLogChanged={vi.fn()}
        onMealSwapped={vi.fn()}
        onMealAdded={vi.fn()}
        onMealDeleted={vi.fn()}
        onMetaUpdated={vi.fn()}
        onDelete={vi.fn()}
        deleting={false}
        isCurrentWeek={false}
        today="2026-12-26"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Share menu' }));

    const text = within(screen.getByRole('dialog', { name: 'Share Weekly Menu' })).getByText(/^Weekly Menu —/);
    expect(text.textContent).toContain('Tuesday (Gym day)');
    expect(text.textContent).not.toContain('Thursday (Gym day)');
  });
});
