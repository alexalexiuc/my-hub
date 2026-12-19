import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const { mockGetAuthUser, mockGetWeeklyMenu, mockGetLoggedDays, mockGetDayTargetsForRange } = vi.hoisted(() => ({
  mockGetAuthUser: vi.fn(),
  mockGetWeeklyMenu: vi.fn(),
  mockGetLoggedDays: vi.fn(),
  mockGetDayTargetsForRange: vi.fn(),
}));

vi.mock('@/lib/auth-user', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@my-hub/shared/services', () => ({
  findUserById: vi.fn(),
  getWeeklyMenu: mockGetWeeklyMenu,
  getLoggedDays: mockGetLoggedDays,
  getDayTargetsForRange: mockGetDayTargetsForRange,
  deleteWeeklyMenu: vi.fn(),
  updateWeeklyMenuMeal: vi.fn(),
}));
vi.mock('@/config/env', () => ({ hubEnvConfig: { PRINT_PAYLOADS: false } }));
vi.mock('@/lib/api/with-error-logging', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/with-error-logging')>('@/lib/api/with-error-logging');
  return { ...actual, writeApiLog: vi.fn(async () => undefined) };
});

const WEEK_START = '2026-11-23';
const MENU = {
  menuId: 'menu-1',
  weekStart: WEEK_START,
  title: null,
  notes: null,
  meals: [],
  createdAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-20T10:00:00.000Z',
  userId: 'u1',
};

/** A week of ranges keyed by date, as `getDayTargetsForRange` returns them — Monday's frozen lower. */
function weekTargets() {
  const dates = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];
  return new Map(
    dates.map((date, i) => [
      date,
      { target: i === 0 ? 1800 : 2200, min: i === 0 ? 1500 : 1900, isGymDay: i === 2, gymDayBonus: 250 },
    ]),
  );
}

const get = (menuId: string) =>
  GET(new Request(`https://hub.local/api/calories/menu/${menuId}`), { params: Promise.resolve({ menuId }) });

describe('GET /api/calories/menu/[menuId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: 'u1', name: 'U', email: 'u@test.local', timezone: '+2' });
    mockGetWeeklyMenu.mockResolvedValue(MENU);
    mockGetLoggedDays.mockResolvedValue({ '0:lunch': '2026-11-23' });
    mockGetDayTargetsForRange.mockResolvedValue(weekTargets());
  });

  // A past week used to be judged against today's live targets, while the calendar and Progress
  // judged the same days against the range frozen when they ended.
  it("sends the menu's own week of ranges, Monday to Sunday, as the calendar resolves them", async () => {
    const response = await get('menu-1');

    expect(response.status).toBe(200);
    expect(mockGetDayTargetsForRange).toHaveBeenCalledWith('u1', '2026-11-23', '2026-11-29');
    const body = await response.json();
    expect(body.dayTargets).toHaveLength(7);
    expect(body.dayTargets[0]).toEqual({ target: 1800, min: 1500, isGymDay: false, gymDayBonus: 250 });
    expect(body.dayTargets[2].isGymDay).toBe(true);
    expect(body.loggedDays).toEqual({ '0:lunch': '2026-11-23' });
  });

  it('answers 404 for a menu that is not the user’s, without resolving any targets', async () => {
    mockGetWeeklyMenu.mockResolvedValue(null);

    const response = await get('someone-elses');

    expect(response.status).toBe(404);
    expect(mockGetDayTargetsForRange).not.toHaveBeenCalled();
  });
});
