import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const { mockGetAuthUser, mockGetWeeklyMenu, mockGetLoggedDays, mockGetWeekDayTargets } = vi.hoisted(() => ({
  mockGetAuthUser: vi.fn(),
  mockGetWeeklyMenu: vi.fn(),
  mockGetLoggedDays: vi.fn(),
  mockGetWeekDayTargets: vi.fn(),
}));

vi.mock('@/lib/auth-user', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@my-hub/shared/services', () => ({
  findUserById: vi.fn(),
  getWeeklyMenu: mockGetWeeklyMenu,
  getLoggedDays: mockGetLoggedDays,
  getWeekDayTargets: mockGetWeekDayTargets,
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

/** A week of ranges, Monday to Sunday, as `getWeekDayTargets` returns them — Monday's frozen lower. */
function weekTargets() {
  return Array.from({ length: 7 }, (_, i) => ({
    target: i === 0 ? 1800 : 2200,
    min: i === 0 ? 1500 : 1900,
    isGymDay: i === 2,
    gymDaySource: 'schedule',
    gymDayBonus: 250,
  }));
}

const get = (menuId: string) =>
  GET(new Request(`https://hub.local/api/calories/menu/${menuId}`), { params: Promise.resolve({ menuId }) });

describe('GET /api/calories/menu/[menuId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: 'u1', name: 'U', email: 'u@test.local', timezone: '+2' });
    mockGetWeeklyMenu.mockResolvedValue(MENU);
    mockGetLoggedDays.mockResolvedValue({ '0:lunch': '2026-11-23' });
    mockGetWeekDayTargets.mockResolvedValue(weekTargets());
  });

  // A past week used to be judged against today's live targets, while the calendar and Progress
  // judged the same days against the range frozen when they ended.
  it("sends the menu's own week of ranges, Monday to Sunday, as the calendar resolves them", async () => {
    const response = await get('menu-1');

    expect(response.status).toBe(200);
    expect(mockGetWeekDayTargets).toHaveBeenCalledWith('u1', '2026-11-23');
    const body = await response.json();
    expect(body.dayTargets).toHaveLength(7);
    expect(body.dayTargets[0]).toEqual({
      target: 1800,
      min: 1500,
      isGymDay: false,
      gymDaySource: 'schedule',
      gymDayBonus: 250,
    });
    expect(body.dayTargets[2].isGymDay).toBe(true);
    expect(body.loggedDays).toEqual({ '0:lunch': '2026-11-23' });
  });

  // A failed range read used to 500 the whole request, hiding a menu that had loaded.
  it('still sends the menu when its ranges cannot be read, with null targets', async () => {
    mockGetWeekDayTargets.mockRejectedValue(new Error('connection reset'));

    const response = await get('menu-1');

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.menu.menuId).toBe('menu-1');
    expect(body.loggedDays).toEqual({ '0:lunch': '2026-11-23' });
    expect(body.dayTargets).toBeNull();
  });

  it('answers 404 for a menu that is not the user’s, without resolving any targets', async () => {
    mockGetWeeklyMenu.mockResolvedValue(null);

    const response = await get('someone-elses');

    expect(response.status).toBe(404);
    expect(mockGetWeekDayTargets).not.toHaveBeenCalled();
  });
});
