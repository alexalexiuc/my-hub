import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './route';

const { mockGetAuthUser, mockGetWeeklyMenus, mockGetCalorieProfile, mockCreateWeeklyMenu, mockGetWeekDayTargets } =
  vi.hoisted(() => ({
    mockGetAuthUser: vi.fn(),
    mockGetWeeklyMenus: vi.fn(),
    mockGetCalorieProfile: vi.fn(),
    mockCreateWeeklyMenu: vi.fn(),
    mockGetWeekDayTargets: vi.fn(),
  }));

vi.mock('@/lib/auth-user', () => ({ getAuthUser: mockGetAuthUser }));
// No `getMeasurements` here: the list no longer resolves targets, so it must not read the weight.
vi.mock('@my-hub/shared/services', () => ({
  findUserById: vi.fn(),
  getWeeklyMenus: mockGetWeeklyMenus,
  getCalorieProfile: mockGetCalorieProfile,
  createWeeklyMenu: mockCreateWeeklyMenu,
  getWeekDayTargets: mockGetWeekDayTargets,
}));
vi.mock('@/config/env', () => ({ hubEnvConfig: { PRINT_PAYLOADS: false } }));
vi.mock('@/lib/api/with-error-logging', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/with-error-logging')>('@/lib/api/with-error-logging');
  return { ...actual, writeApiLog: vi.fn(async () => undefined) };
});

const WEEK_START = '2026-11-30';
const MENU = {
  menuId: 'menu-1',
  weekStart: WEEK_START,
  title: null,
  notes: null,
  meals: [],
  createdAt: '2026-11-28T10:00:00.000Z',
  updatedAt: '2026-11-28T10:00:00.000Z',
  userId: 'u1',
};
const TARGET = { target: 2200, min: 1900, isGymDay: false, gymDaySource: 'schedule', gymDayBonus: 250 };

/** A week of ranges, Monday to Sunday, as `getWeekDayTargets` returns them — Tuesday a gym day. */
const WEEK_TARGETS = Array.from({ length: 7 }, (_, i) => ({ ...TARGET, isGymDay: i === 1 }));

const create = () =>
  POST(
    new Request('https://hub.local/api/calories/menu', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        weekStart: WEEK_START,
        meals: [{ dayOfWeek: 0, mealType: 'lunch', description: 'Soup' }],
      }),
    }),
  );

describe('/api/calories/menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: 'u1', name: 'U', email: 'u@test.local', timezone: '+2' });
    mockGetWeeklyMenus.mockResolvedValue([]);
    mockGetCalorieProfile.mockResolvedValue({ gymDays: [1], gymTime: 'morning' });
    mockCreateWeeklyMenu.mockResolvedValue(MENU);
    mockGetWeekDayTargets.mockResolvedValue(WEEK_TARGETS);
  });

  it('lists menus with the gym schedule and the user’s today, but no live targets', async () => {
    const response = await GET(new Request('https://hub.local/api/calories/menu'));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ menus: [], gymDays: [1], gymTime: 'morning' });
    expect(body).not.toHaveProperty('dayTargets');
    expect(mockGetWeekDayTargets).not.toHaveBeenCalled();
  });

  // The page showed a new menu against the list's live weekday targets until its detail loaded.
  it('returns the created menu with its own week of ranges, as the menu detail sends them', async () => {
    const response = await create();

    expect(response.status).toBe(201);
    expect(mockGetWeekDayTargets).toHaveBeenCalledWith('u1', '2026-11-30');
    const body = await response.json();
    expect(body.menu.menuId).toBe('menu-1');
    expect(body.dayTargets).toHaveLength(7);
    expect(body.dayTargets[1].isGymDay).toBe(true);
  });

  // The menu is saved by then: a 500 would have the user retry and re-plan a menu that exists.
  it('still answers 201 with the menu when the ranges cannot be read, leaving them to the detail read', async () => {
    mockGetWeekDayTargets.mockRejectedValue(new Error('connection reset'));

    const response = await create();

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.menu.menuId).toBe('menu-1');
    expect(body.dayTargets).toBeNull();
  });
});
