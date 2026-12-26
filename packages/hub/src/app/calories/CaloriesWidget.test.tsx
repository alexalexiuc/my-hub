import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/utils';
import { ThemeProvider } from '@/components/ThemeProvider';
import { CaloriesWidget } from './CaloriesWidget';

vi.mock('@/lib/utils', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils')>('@/lib/utils');
  return { ...actual, apiFetch: vi.fn() };
});

const PROFILE = { goalMaxCalories: 2000, goalMinCalories: 1500, gymDays: [], goalProtein: null };

/** Answers by endpoint; `fail` names the ones that reject. */
function mockApi({
  kcal = 0,
  protein = 0,
  profile = {} as Record<string, unknown>,
  days = [] as object[],
  fail = [] as string[],
} = {}) {
  vi.mocked(apiFetch).mockImplementation(async (url: string) => {
    if (fail.some(f => url.startsWith(f))) throw new Error('Server down');
    if (url === '/api/calories/profile') return { profile: { ...PROFILE, ...profile }, measurements: [] };
    if (url === '/api/calories/meals') return { meals: [{ kcal, protein, carbs: 0, fat: 0 }] };
    if (url === '/api/calories/calendar') return { days };
    throw new Error(`unexpected ${url}`);
  });
}

const renderWidget = () =>
  render(
    <ThemeProvider initial={{}}>
      <CaloriesWidget />
    </ThemeProvider>,
  );

describe('CaloriesWidget', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says it could not load, instead of "No goal set", when the profile fails', async () => {
    mockApi({ fail: ['/api/calories/profile'] });
    renderWidget();
    expect(await screen.findByText(/Couldn.t load today.s calories/)).toBeTruthy();
    expect(screen.queryByText(/No goal set/)).toBeNull();
  });

  it("says it could not load when today's meals fail", async () => {
    mockApi({ fail: ['/api/calories/meals'] });
    renderWidget();
    expect(await screen.findByText(/Couldn.t load today.s calories/)).toBeTruthy();
  });

  it('does not flag a day below its floor — the day is still in progress', async () => {
    mockApi({ kcal: 400 });
    renderWidget();
    const range = await screen.findByText('Target range: 1500-2000 kcal');
    expect(range.className).toContain('text-[var(--muted)]');
  });

  // A bare tick hid how far past the goal the day went: 180 g on a 150 g goal read as just "done".
  it('keeps the grams beside the tick once protein reaches its goal', async () => {
    mockApi({ kcal: 1800, protein: 180, profile: { goalProtein: 150 } });
    renderWidget();
    const reached = await screen.findByText('✓ 180g');
    expect(reached.className).toContain('text-[var(--green)]');
  });

  it('shows grams against the goal while protein is still short of it', async () => {
    mockApi({ kcal: 1200, protein: 90, profile: { goalProtein: 150 } });
    renderWidget();
    expect(await screen.findByText('/150g')).toBeTruthy();
    expect(screen.getByText('90')).toBeTruthy();
  });

  it("takes today's range from the server, which knows a gym day skipped for this date", async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z'), toFake: ['Date'] }); // a Thursday
    try {
      const today = {
        date: '2026-12-24',
        kcal: 0,
        protein: 0,
        carbs: 0,
        fat: 0,
        mealCount: 0,
        target: 2000,
        min: 1500,
      };
      const flags = { isGymDay: false, gymDaySource: 'override', gymDayBonus: 300, hasMenu: false, menuLogged: false };
      mockApi({ profile: { gymDays: [3], gymDayCalorieBonus: 300 }, days: [{ ...today, ...flags }] });
      renderWidget();
      expect(await screen.findByText('Target range: 1500-2000 kcal')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('flags a day past its ceiling in red', async () => {
    mockApi({ kcal: 2400 });
    renderWidget();
    const range = await screen.findByText('Target range: 1500-2000 kcal');
    expect(range.className).toContain('text-[var(--red)]');
  });
});
