import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dateToString, shiftDateStr } from '@my-hub/shared/utils';
import { apiFetch } from '@/lib/utils';
import type { MealLog } from '@my-hub/shared/types';
import { setMealLogged } from './menu/menu.utils';
import { NextMealCard } from './NextMealCard';

vi.mock('@/lib/utils', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils')>('@/lib/utils');
  return { ...actual, apiFetch: vi.fn() };
});
vi.mock('./menu/menu.utils', async () => {
  const actual = await vi.importActual<typeof import('./menu/menu.utils')>('./menu/menu.utils');
  return { ...actual, setMealLogged: vi.fn() };
});

const planned = (mealType: string, description: string) => ({
  dayOfWeek: 0,
  mealType,
  description,
  kcal: 500,
  protein: null,
  carbs: null,
  fat: null,
  logged: false,
});
const PLAN = {
  menuId: 'menu-1',
  meals: [planned('breakfast', 'Oats'), planned('lunch', 'Rice bowl')],
  gymTime: null,
};
const logged = (mealType: string) => ({ mealType }) as MealLog;
const today = dateToString(new Date());

describe('NextMealCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiFetch).mockResolvedValue(PLAN);
  });

  it('words today as today', async () => {
    render(<NextMealCard date={today} loggedMeals={[]} remainingKcal={null} />);
    expect(await screen.findByText('Next planned meal')).toBeTruthy();
    expect(screen.getByText(/1 more planned today/)).toBeTruthy();
  });

  it('words a past day as that day, not today', async () => {
    render(<NextMealCard date={shiftDateStr(today, -3)} loggedMeals={[]} remainingKcal={null} />);
    expect(await screen.findByText('Planned, not logged yet')).toBeTruthy();
    expect(screen.getByText(/1 more planned that day/)).toBeTruthy();
    expect(screen.queryByText(/today/i)).toBeNull();
  });

  // The count sat inside the kcal line, so a dish planned without calories hid it as well.
  it('still says how many meals are left when the next one has no calories', async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      ...PLAN,
      meals: [{ ...planned('breakfast', 'Oats'), kcal: null }, planned('lunch', 'Rice bowl')],
    });
    render(<NextMealCard date={today} loggedMeals={[]} remainingKcal={1200} />);

    const line = await screen.findByText('1 more planned today');
    expect(line.textContent).toBe('1 more planned today');
    expect(screen.queryByText(/kcal/)).toBeNull();
  });

  it('joins the kcal and the count on one line when both are known', async () => {
    render(<NextMealCard date={today} loggedMeals={[]} remainingKcal={null} />);
    expect(await screen.findByText('500 kcal · 1 more planned today')).toBeTruthy();
  });

  // The Today page used to mount the card only once the meals had loaded, so the plan request
  // waited on them. Now it starts at once and the card stays hidden until both are in.
  it('loads the plan while the meals are still loading, and shows once they arrive', async () => {
    const { rerender } = render(<NextMealCard date={today} loggedMeals={null} remainingKcal={null} />);

    expect(apiFetch).toHaveBeenCalledWith(
      '/api/calories/menu/today',
      expect.objectContaining({ query: { date: today } }),
    );
    await act(async () => {}); // let the plan land
    expect(screen.queryByText('Next planned meal')).toBeNull();

    rerender(<NextMealCard date={today} loggedMeals={[]} remainingKcal={null} />);
    expect(await screen.findByText('Next planned meal')).toBeTruthy();
  });

  it('says a past day whose plan is all logged is done for that day', async () => {
    render(
      <NextMealCard
        date={shiftDateStr(today, -3)}
        loggedMeals={[logged('breakfast'), logged('lunch')]}
        remainingKcal={null}
      />,
    );
    expect(await screen.findByText(/Everything planned for that day is logged/)).toBeTruthy();
  });

  it('says so when "Log it" fails, and keeps the meal on the card', async () => {
    vi.mocked(setMealLogged).mockRejectedValueOnce(new Error('offline'));
    render(<NextMealCard date={today} loggedMeals={[]} remainingKcal={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Log it' }));

    await waitFor(() => expect(screen.getByText(/Couldn.t log it/)).toBeTruthy());
    expect(screen.getByText('Oats')).toBeTruthy();
  });
});
