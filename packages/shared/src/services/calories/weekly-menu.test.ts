/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createWeeklyMenu,
  updateWeeklyMenu,
  addMealToMenu,
  updateWeeklyMenuMeal,
  upsertMenuMeal,
  deleteWeeklyMenuMeal,
  logMenuMeal,
  unlogMenuMeal,
  logMenuDay,
  unlogMenuDay,
  getMenuStatusForRange,
  MenuInputError,
} from './weekly-menu';
import { sql } from 'drizzle-orm';
import { weeklyMenuDayLogs, weeklyMenuMeals, weeklyMenus } from '../../db/schema/calories';

// The groceries go to the shopping-list service; its own behaviour is not what these tests cover.
vi.mock('../shopping-lists/sources', () => ({
  menuShopListSource: (menuId: string) => `weekly-menu:${menuId}`,
  shopListForSourcedItems: vi.fn().mockResolvedValue({ id: 7, name: 'Groceries', kind: 'shopping' }),
  writeSourcedShopListItems: vi.fn(),
  removeSourcedShopListItems: vi.fn(),
}));
import { shopListForSourcedItems, writeSourcedShopListItems } from '../shopping-lists/sources';

// ---------------------------------------------------------------------------
// Mock the DB client
// ---------------------------------------------------------------------------

vi.mock('../../db/client.js', () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
  },
}));

import { db } from '../../db/client.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Row shape returned by the hasAccessToMenu count query */
const ACCESS_GRANTED_ROW = { count: 1 };
const ACCESS_DENIED_ROW = { count: 0 };

const MEAL_ROW = {
  id: 1,
  menuId: 'menu-abc',
  dayOfWeek: 0,
  mealType: 'breakfast',
  description: 'Oatmeal with berries',
  ingredients: null,
  kcal: 350,
  protein: 12,
  carbs: 60,
  fat: 7,
  createdAt: new Date(),
};

/** Make db.select() resolve the menu's weekStart (and its owner's timezone) for the log-date guard. */
function mockSelectMenuWeek(weekStart: string, timezone: string | null = null) {
  vi.mocked(db).select.mockReturnValueOnce({
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([{ weekStart, timezone }]),
  } as any);
}

/**
 * Answers every select not queued with a `mockReturnValueOnce`: the menu's week (one in the future, so the
 * past-day guard lets the write through) and a planned meal in the slot being logged.
 */
function mockSelectFallback() {
  vi.mocked(db).select.mockReturnValue({
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([{ weekStart: '2099-01-05', id: 1 }]),
  } as any);
}

/** Make db.select() resolve to rows for the ownership check */
function mockSelectOwnership(rows: unknown[]) {
  vi.mocked(db).select.mockReturnValueOnce({
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue(rows),
  } as any);
}

/** Make db.insert() return rows via .returning() */
function mockInsertReturning(rows: unknown[]) {
  vi.mocked(db).insert.mockReturnValueOnce({
    values: vi.fn().mockReturnThis(),
    onConflictDoNothing: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
}

/** Make db.update() return rows via .returning() */
function mockUpdateReturning(rows: unknown[]) {
  vi.mocked(db).update.mockReturnValueOnce({
    set: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
}

/** Make the next db.delete() resolve rows via .where().returning() (meal-row delete) */
function mockDeleteReturning(rows: unknown[]) {
  vi.mocked(db).delete.mockReturnValueOnce({
    where: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
}

/** Make the next db.delete() resolve directly via .where() (day-log cleanup) */
function mockDeleteResolves() {
  vi.mocked(db).delete.mockReturnValueOnce({
    where: vi.fn().mockResolvedValue(undefined),
  } as any);
}

/** Make db.insert() return rows via .onConflictDoUpdate().returning() (upsert) */
function mockUpsertReturning(rows: unknown[]) {
  vi.mocked(db).insert.mockReturnValueOnce({
    values: vi.fn().mockReturnThis(),
    onConflictDoUpdate: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(rows),
  } as any);
}

// ---------------------------------------------------------------------------
// createWeeklyMenu
// ---------------------------------------------------------------------------

/**
 * Transaction handle for createWeeklyMenu: the owner's timezone under a row lock, then the week's
 * menu (if any) in its own read, the menu row's insert — or, on a re-plan, its update, the
 * ticked-slot subquery and the meals delete — the meals insert and the read-back of the week's meals.
 * The groceries go through the (mocked) shopping-list service with the same handle.
 */
function makeCreateTx({
  existingMenuId = null as string | null,
  timezone = null as string | null,
  meals = [] as unknown[],
} = {}) {
  const menuRow = { menuId: existingMenuId ?? 'menu-new', weekStart: '2026-07-13' };
  const returning = (rows: unknown[]) => ({ returning: vi.fn().mockResolvedValue(rows) });
  const lock = vi.fn().mockResolvedValue([{ timezone }]);
  const readMenu = vi.fn().mockResolvedValue(existingMenuId ? [{ menuId: existingMenuId }] : []);

  const select = vi.fn().mockReturnValueOnce({ from: () => ({ where: () => ({ for: lock }) }) });
  select.mockReturnValueOnce({ from: () => ({ where: readMenu }) });
  if (existingMenuId) select.mockReturnValueOnce({ from: () => ({ where: () => sql`ticked` }) });
  select.mockReturnValueOnce({ from: () => ({ where: () => ({ orderBy: vi.fn().mockResolvedValue(meals) }) }) });

  return {
    lock,
    readMenu,
    select,
    update: vi.fn().mockReturnValue({ set: () => ({ where: () => returning([menuRow]) }) }),
    delete: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn((_rows: unknown) => ({
        onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
        ...returning(table === weeklyMenus ? [menuRow] : []),
      })),
    })),
  };
}

/** The rows a createWeeklyMenu transaction inserted into `table`, or undefined when it inserted none. */
function insertedInto(tx: ReturnType<typeof makeCreateTx>, table: unknown): unknown {
  const i = tx.insert.mock.calls.findIndex(([t]) => t === table);
  return i < 0 ? undefined : tx.insert.mock.results[i]!.value.values.mock.calls[0]![0];
}

const lunchOn = (dayOfWeek: 0 | 1 | 2 | 3) => ({
  dayOfWeek,
  mealType: 'lunch' as const,
  description: `Day ${dayOfWeek}`,
});

describe('createWeeklyMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-08T12:00:00Z')); // the week before 2026-07-13
  });
  afterEach(() => vi.useRealTimers());

  it('writes the menu, its meals and its groceries in one transaction', async () => {
    const tx = makeCreateTx({ meals: [MEAL_ROW] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));
    const written = { list: 'Groceries', added: 1, removed: 0, alreadyOnList: [], alreadyBought: [] };
    vi.mocked(writeSourcedShopListItems).mockResolvedValueOnce(written);

    const result = await createWeeklyMenu({
      userId: 'user-1',
      weekStart: '2026-07-13',
      meals: [{ dayOfWeek: 0, mealType: 'breakfast', description: 'Oatmeal with berries' }],
      shoppingList: [{ text: 'chicken breast', quantity: '1 kg' }],
    });

    // Everything goes through the tx handle — nothing is written outside it
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled(); // no menu for the week yet, so nothing to clear
    expect(insertedInto(tx, weeklyMenuMeals)).toEqual([expect.objectContaining({ dayOfWeek: 0 })]);
    expect(vi.mocked(db).insert).not.toHaveBeenCalled();
    expect(result.meals).toEqual([MEAL_ROW]);
    // The groceries replace the menu's unbought ones on the user's shopping list, inside the same transaction
    expect(shopListForSourcedItems).toHaveBeenCalledWith('user-1', tx);
    expect(writeSourcedShopListItems).toHaveBeenCalledWith(
      'user-1',
      {
        source: expect.stringMatching(/^weekly-menu:/),
        list: expect.objectContaining({ id: 7 }),
        items: [{ text: 'chicken breast', quantity: '1 kg' }],
        replace: true,
      },
      tx,
    );
    expect(result.shoppingList).toEqual(written);
  });

  // R-01 for every caller, the MCP plan-the-week tool included: a Tuesday start shifts every day.
  it('refuses a week that does not start on a Monday, before writing anything', async () => {
    await expect(createWeeklyMenu({ userId: 'u1', weekStart: '2026-07-14', meals: [] })).rejects.toBeInstanceOf(
      MenuInputError,
    );
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  // R-02: a re-plan on Wednesday must not erase Monday's and Tuesday's meals and ticks — judged by
  // the user's own today. At 10:00 on Wednesday in Bucharest it is still Tuesday at UTC−12, and a
  // bound that lenient deleted Tuesday's plan, which no client re-sends.
  it('re-plans an existing menu in place from the user’s own today, leaving the past days alone', async () => {
    vi.setSystemTime(new Date('2026-07-15T07:00:00Z'));
    const week = [MEAL_ROW, { ...MEAL_ROW, id: 2, dayOfWeek: 3 }];
    const tx = makeCreateTx({ existingMenuId: 'menu-old', timezone: 'Europe/Bucharest', meals: week });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    const result = await createWeeklyMenu({
      userId: 'user-1',
      weekStart: '2026-07-13',
      meals: [lunchOn(0), lunchOn(1), lunchOn(2), lunchOn(3)],
    });

    expect(result.menuId).toBe('menu-old');
    expect(tx.update).toHaveBeenCalledTimes(1);
    expect(tx.delete).toHaveBeenCalledTimes(1); // the unticked meals from Wednesday on
    expect(insertedInto(tx, weeklyMenuMeals)).toEqual([
      expect.objectContaining({ dayOfWeek: 2 }),
      expect.objectContaining({ dayOfWeek: 3 }),
    ]);
    expect(result.meals).toEqual(week); // the whole week, kept days included
  });

  // Deleting today's ticks orphaned the journal entries they wrote: the slot read as unlogged, and
  // ticking it again counted the meal twice. A ticked slot keeps its meal and its tick.
  it('keeps the ticked slots on a re-plan: their ticks are not deleted', async () => {
    vi.setSystemTime(new Date('2026-07-15T07:00:00Z'));
    const tx = makeCreateTx({ existingMenuId: 'menu-old', timezone: 'Europe/Bucharest' });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await createWeeklyMenu({ userId: 'user-1', weekStart: '2026-07-13', meals: [lunchOn(2)] });

    const deleted = tx.delete.mock.calls.map(([table]) => table);
    expect(deleted).toEqual([weeklyMenuMeals]);
    expect(deleted).not.toContain(weeklyMenuDayLogs);
  });

  // Two concurrent plans for one week created two menus, or merged their slots. The menu is read in
  // a statement of its own after the lock: a joined read that waited on the lock still answered
  // from its earlier snapshot, without the menu the other plan had just created.
  it('locks the user’s row, then reads the week’s menu in a separate statement', async () => {
    const tx = makeCreateTx();
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await createWeeklyMenu({ userId: 'user-1', weekStart: '2026-07-13', meals: [] });

    expect(tx.lock).toHaveBeenCalledWith('update');
    expect(tx.readMenu).toHaveBeenCalledOnce();
    expect(tx.lock.mock.invocationCallOrder[0]).toBeLessThan(tx.readMenu.mock.invocationCallOrder[0]!);
  });

  // Without a profile timezone, "today" used to be the server's date: late on a Sunday in UTC−10
  // the server's Monday called the week over.
  it('without a timezone, treats the week as open until it is over everywhere', async () => {
    vi.setSystemTime(new Date('2026-07-20T06:00:00Z')); // Monday UTC, still Sunday 19th in UTC−12
    const tx = makeCreateTx();
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await createWeeklyMenu({ userId: 'user-1', weekStart: '2026-07-13', meals: [{ ...lunchOn(0), dayOfWeek: 6 }] });

    expect(insertedInto(tx, weeklyMenuMeals)).toEqual([expect.objectContaining({ dayOfWeek: 6 })]);
  });

  // An entirely past week used to be saved with none of its meals, and reported as saved.
  it('refuses a week that has passed entirely, writing nothing', async () => {
    vi.setSystemTime(new Date('2026-07-21T12:00:00Z')); // the Tuesday after the week
    const tx = makeCreateTx({ existingMenuId: 'menu-old' });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await expect(
      createWeeklyMenu({
        userId: 'user-1',
        weekStart: '2026-07-13',
        meals: [lunchOn(0)],
        shoppingList: [{ text: 'Eggs' }],
      }),
    ).rejects.toBeInstanceOf(MenuInputError);
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(writeSourcedShopListItems).not.toHaveBeenCalled();
  });

  it('replaces every day of a week that has not started', async () => {
    const tx = makeCreateTx({ existingMenuId: 'menu-old', meals: [MEAL_ROW] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await createWeeklyMenu({ userId: 'user-1', weekStart: '2026-07-13', meals: [lunchOn(0)] });

    expect(insertedInto(tx, weeklyMenuMeals)).toEqual([expect.objectContaining({ dayOfWeek: 0 })]);
  });

  it('gives a new menu for a week under way no plan for the days that have passed', async () => {
    vi.setSystemTime(new Date('2026-07-15T12:00:00Z')); // Wednesday
    const tx = makeCreateTx();
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await createWeeklyMenu({ userId: 'user-1', weekStart: '2026-07-13', meals: [lunchOn(0), lunchOn(3)] });

    expect(tx.delete).not.toHaveBeenCalled();
    expect(insertedInto(tx, weeklyMenuMeals)).toEqual([expect.objectContaining({ dayOfWeek: 3 })]);
  });

  it('leaves the shopping list alone when no groceries are given', async () => {
    const tx = makeCreateTx();
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    const result = await createWeeklyMenu({ userId: 'user-1', weekStart: '2026-07-13', meals: [], shoppingList: [] });

    expect(writeSourcedShopListItems).not.toHaveBeenCalled();
    expect(result.shoppingList).toBeNull();
  });

  // R-06 for every caller: the MCP tools send the model's text as it is.
  it('stores a blank title or note as null', async () => {
    const tx = makeCreateTx();
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await createWeeklyMenu({ userId: 'user-1', weekStart: '2026-07-13', meals: [], title: '  ', notes: '' });

    expect(insertedInto(tx, weeklyMenus)).toMatchObject({ title: null, notes: null });
  });
});

describe('updateWeeklyMenu', () => {
  beforeEach(() => vi.clearAllMocks());

  it('trims the title and stores a blank note as null', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockUpdateReturning([{ menuId: 'menu-trim' }]);

    await updateWeeklyMenu('user-1', 'menu-trim', { title: ' Week 1 ', notes: '   ' });

    const { set } = vi.mocked(db).update.mock.results[0]!.value;
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ title: 'Week 1', notes: null }));
  });
});

// ---------------------------------------------------------------------------
// addMealToMenu
// ---------------------------------------------------------------------------

describe('addMealToMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectFallback();
  });
  afterEach(() => vi.mocked(db).select.mockReset());

  it('returns null when menu is not found for the user', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]); // count=0 → ownership check fails
    const result = await addMealToMenu('user-add-1', 'menu-abc', {
      dayOfWeek: 0,
      mealType: 'breakfast',
      description: 'Oatmeal',
    });
    expect(result).toBeNull();
    expect(vi.mocked(db).insert).not.toHaveBeenCalled();
  });

  it('returns the inserted meal on success', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockInsertReturning([MEAL_ROW]);

    const result = await addMealToMenu('user-add-2', 'menu-abc', {
      dayOfWeek: 0,
      mealType: 'breakfast',
      description: 'Oatmeal with berries',
      kcal: 350,
      protein: 12,
      carbs: 60,
      fat: 7,
    });

    expect(result).not.toBeNull();
    expect(result!.description).toBe('Oatmeal with berries');
    expect(result!.kcal).toBe(350);
    expect(result!.mealType).toBe('breakfast');
  });

  it('returns null when onConflictDoNothing skips the insert (slot already exists)', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockInsertReturning([]); // conflict → no rows returned

    const result = await addMealToMenu('user-add-3', 'menu-abc', {
      dayOfWeek: 0,
      mealType: 'breakfast',
      description: 'Duplicate meal',
    });

    expect(result).toBeNull();
  });

  it('passes optional fields as null when omitted', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);

    let capturedValues: any = null;
    vi.mocked(db).insert.mockReturnValueOnce({
      values: vi.fn().mockImplementation((v: any) => {
        capturedValues = v;
        return {
          onConflictDoNothing: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([{ ...MEAL_ROW, kcal: null, protein: null, carbs: null, fat: null }]),
        };
      }),
    } as any);

    await addMealToMenu('user-add-4', 'menu-abc', {
      dayOfWeek: 1,
      mealType: 'lunch',
      description: 'Salad',
    });

    expect(capturedValues.kcal).toBeNull();
    expect(capturedValues.protein).toBeNull();
    expect(capturedValues.carbs).toBeNull();
    expect(capturedValues.fat).toBeNull();
    expect(capturedValues.ingredients).toBeNull();
  });

  it('trims, dedupes and drops blank ingredient lines before inserting', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);

    let capturedValues: any = null;
    vi.mocked(db).insert.mockReturnValueOnce({
      values: vi.fn().mockImplementation((v: any) => {
        capturedValues = v;
        return {
          onConflictDoNothing: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([MEAL_ROW]),
        };
      }),
    } as any);

    await addMealToMenu('user-add-5', 'menu-abc', {
      dayOfWeek: 1,
      mealType: 'lunch',
      description: 'Omelette',
      ingredients: ['  3 Eggs  ', '3 eggs', '', '   ', '1 tbsp butter'],
    });

    expect(capturedValues.ingredients).toEqual(['3 Eggs', '1 tbsp butter']);
  });

  it('stores an all-blank ingredient list as null rather than an empty array', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);

    let capturedValues: any = null;
    vi.mocked(db).insert.mockReturnValueOnce({
      values: vi.fn().mockImplementation((v: any) => {
        capturedValues = v;
        return {
          onConflictDoNothing: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([MEAL_ROW]),
        };
      }),
    } as any);

    await addMealToMenu('user-add-6', 'menu-abc', {
      dayOfWeek: 1,
      mealType: 'lunch',
      description: 'Salad',
      ingredients: ['   ', ''],
    });

    expect(capturedValues.ingredients).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// upsertMenuMeal
// ---------------------------------------------------------------------------

describe('upsertMenuMeal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectFallback();
  });
  afterEach(() => vi.mocked(db).select.mockReset());

  it('returns null when menu is not found for the user', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]);
    const result = await upsertMenuMeal('user-upsert-1', 'menu-abc', {
      dayOfWeek: 0,
      mealType: 'breakfast',
      description: 'Oatmeal',
    });
    expect(result).toBeNull();
    expect(vi.mocked(db).insert).not.toHaveBeenCalled();
  });

  it('returns the meal and clears the slot day-log on insert-or-overwrite', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const upserted = { ...MEAL_ROW, description: 'Tuna salad', kcal: 400 };
    mockUpsertReturning([upserted]);
    mockDeleteResolves(); // day-log cleanup

    const result = await upsertMenuMeal('user-upsert-2', 'menu-abc', {
      dayOfWeek: 0,
      mealType: 'lunch',
      description: 'Tuna salad',
      kcal: 400,
    });

    expect(result).not.toBeNull();
    expect(result!.description).toBe('Tuna salad');
    // A re-defined dish must not inherit the previous meal's "logged" marker
    expect(vi.mocked(db).delete).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// updateWeeklyMenuMeal
// ---------------------------------------------------------------------------

describe('updateWeeklyMenuMeal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectFallback();
  });
  afterEach(() => vi.mocked(db).select.mockReset());

  it('returns null when menu is not found for the user', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]);
    const result = await updateWeeklyMenuMeal('user-update-1', 'menu-abc', 0, 'breakfast', {
      description: 'New meal',
    });
    expect(result).toBeNull();
    expect(vi.mocked(db).update).not.toHaveBeenCalled();
  });

  it('returns the updated meal on success and clears the slot day-log', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const updated = { ...MEAL_ROW, description: 'Greek yogurt bowl', kcal: 300 };
    mockUpdateReturning([updated]);
    mockDeleteResolves(); // day-log cleanup

    const result = await updateWeeklyMenuMeal('user-update-2', 'menu-abc', 0, 'breakfast', {
      description: 'Greek yogurt bowl',
      kcal: 300,
    });

    expect(result).not.toBeNull();
    expect(result!.description).toBe('Greek yogurt bowl');
    expect(result!.kcal).toBe(300);
    // The old dish's "logged" marker must not carry over to the replacement meal
    expect(vi.mocked(db).delete).toHaveBeenCalledTimes(1);
  });

  it('does not touch the day-log when no meal row matches', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockUpdateReturning([]);

    await updateWeeklyMenuMeal('user-update-5', 'menu-abc', 3, 'dinner', { description: 'X' });

    expect(vi.mocked(db).delete).not.toHaveBeenCalled();
  });

  it('returns null when no meal row matches (wrong day/type)', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockUpdateReturning([]); // no matching row

    const result = await updateWeeklyMenuMeal('user-update-3', 'menu-abc', 3, 'dinner', {
      description: 'Something',
    });

    expect(result).toBeNull();
  });

  it('sets optional fields to null when not provided', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockDeleteResolves(); // day-log cleanup after the successful update

    let capturedSet: any = null;
    vi.mocked(db).update.mockReturnValueOnce({
      set: vi.fn().mockImplementation((data: any) => {
        capturedSet = data;
        return {
          where: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([{ ...MEAL_ROW, kcal: null }]),
        };
      }),
    } as any);

    await updateWeeklyMenuMeal('user-update-4', 'menu-abc', 0, 'breakfast', {
      description: 'Plain oats',
    });

    expect(capturedSet.kcal).toBeNull();
    expect(capturedSet.protein).toBeNull();
    expect(capturedSet.carbs).toBeNull();
    expect(capturedSet.fat).toBeNull();
    // A swap replaces the whole dish, so the previous meal's ingredient list must be cleared too
    expect(capturedSet.ingredients).toBeNull();
    expect(capturedSet.description).toBe('Plain oats');
  });

  it('normalizes the ingredient list it writes', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockDeleteResolves(); // day-log cleanup after the successful update

    let capturedSet: any = null;
    vi.mocked(db).update.mockReturnValueOnce({
      set: vi.fn().mockImplementation((data: any) => {
        capturedSet = data;
        return {
          where: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([MEAL_ROW]),
        };
      }),
    } as any);

    await updateWeeklyMenuMeal('user-update-6', 'menu-abc', 0, 'breakfast', {
      description: 'Omelette',
      ingredients: [' 3 eggs ', '3 EGGS', '', '1 tbsp butter'],
    });

    expect(capturedSet.ingredients).toEqual(['3 eggs', '1 tbsp butter']);
  });
});

// ---------------------------------------------------------------------------
// unlogMenuMeal
// ---------------------------------------------------------------------------

/** Transaction handle for unlogMenuMeal: delete the marker, then delete the row it points at. */
function makeUnlogTx({ markerRows = [{ mealLogId: 'meal-1' }] as unknown[] } = {}) {
  return {
    handle: {
      delete: vi
        .fn()
        .mockReturnValueOnce({ where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue(markerRows) }) })
        .mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    },
  };
}

describe('unlogMenuMeal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns false when the menu is not the user’s, without touching anything', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]);
    const result = await unlogMenuMeal('user-unlog-1', 'menu-abc', 0, 'breakfast');
    expect(result).toBe(false);
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  it('returns false when the slot was never logged', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const { handle } = makeUnlogTx({ markerRows: [] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await unlogMenuMeal('user-unlog-2', 'menu-abc', 0, 'breakfast')).toBe(false);
    // No marker means nothing to reconcile — the journal must be left alone.
    expect(handle.delete).toHaveBeenCalledTimes(1);
  });

  it('deletes the journal entry by id, not by matching its description', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const { handle } = makeUnlogTx({ markerRows: [{ mealLogId: 'meal-42' }] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await unlogMenuMeal('user-unlog-3', 'menu-abc', 0, 'breakfast')).toBe(true);
    expect(handle.delete).toHaveBeenCalledTimes(2); // marker + the one row it points at
    // A description match would also hit meals the user logged by hand that name the same dish,
    // so the planned meal must not be read at all.
    expect((handle as { select?: unknown }).select).toBeUndefined();
  });

  it('leaves the journal alone when the marker predates the linking column', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const { handle } = makeUnlogTx({ markerRows: [{ mealLogId: null }] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    // The marker still goes — leaving it would keep the slot counted as adhered to forever —
    // but with no id there is nothing to delete safely, so the entry stays.
    expect(await unlogMenuMeal('user-unlog-4', 'menu-abc', 0, 'breakfast')).toBe(true);
    expect(handle.delete).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// logMenuDay / unlogMenuDay — the whole-day counterparts
// ---------------------------------------------------------------------------

/** Transaction handle for logMenuDay: select planned meals → insert markers → insert journal rows. */
function makeLogDayTx({ plannedRows = [] as unknown[], markedRows = [] as unknown[] } = {}) {
  const journalInsert = { values: vi.fn().mockResolvedValue(undefined) };
  return {
    handle: {
      select: vi
        .fn()
        .mockReturnValue({ from: vi.fn().mockReturnThis(), where: vi.fn().mockResolvedValue(plannedRows) }),
      insert: vi
        .fn()
        .mockReturnValueOnce({
          values: vi.fn().mockReturnValue({
            onConflictDoNothing: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue(markedRows) }),
          }),
        } as any)
        .mockReturnValueOnce(journalInsert as any),
      // Links each marker to the journal row it created, once the row exists.
      update: vi
        .fn()
        .mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }) }),
    },
    journalInsert,
  };
}

describe('logMenuDay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns null when the menu is not the user’s, without opening a transaction', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]);
    expect(await logMenuDay('user-logday-1', 'menu-abc', 0, '2026-07-20')).toBeNull();
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  it('rejects a loggedDate that is not that weekday of the menu’s week', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-20');

    expect(await logMenuDay('user-logday-5', 'menu-abc', 3, '2026-07-20')).toBeNull();
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  it('returns 0 and writes nothing when the day has no planned meals', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-20');
    const { handle } = makeLogDayTx({ plannedRows: [] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await logMenuDay('user-logday-2', 'menu-abc', 0, '2026-07-20')).toBe(0);
    expect(handle.insert).not.toHaveBeenCalled();
  });

  it('journals every slot it newly marked, in the same transaction', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const planned = [
      { mealType: 'breakfast', description: 'Oats', kcal: 350, protein: 12, carbs: 60, fat: 7 },
      { mealType: 'lunch', description: 'Salad', kcal: 400, protein: 20, carbs: 30, fat: 15 },
    ];
    mockSelectMenuWeek('2026-07-20');
    const { handle, journalInsert } = makeLogDayTx({
      plannedRows: planned,
      markedRows: [{ mealType: 'breakfast' }, { mealType: 'lunch' }],
    });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await logMenuDay('user-logday-3', 'menu-abc', 0, '2026-07-20')).toBe(2);
    const journalled = journalInsert.values.mock.calls[0]?.[0] as { description: string }[];
    expect(journalled.map(r => r.description)).toEqual(['Oats', 'Salad']);
  });

  it('skips slots that were already logged rather than duplicating their journal entries', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-20');
    const { handle, journalInsert } = makeLogDayTx({
      plannedRows: [
        { mealType: 'breakfast', description: 'Oats', kcal: 350 },
        { mealType: 'lunch', description: 'Salad', kcal: 400 },
      ],
      // onConflictDoNothing returns only the rows it actually inserted — lunch was already logged.
      markedRows: [{ mealType: 'breakfast' }],
    });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await logMenuDay('user-logday-4', 'menu-abc', 0, '2026-07-20')).toBe(1);
    const journalled = journalInsert.values.mock.calls[0]?.[0] as { description: string }[];
    expect(journalled.map(r => r.description)).toEqual(['Oats']);
  });
});

/** Transaction handle for unlogMenuDay: delete the markers, then the rows they point at. */
function makeUnlogDayTx({ markerRows = [] as unknown[] } = {}) {
  return {
    handle: {
      delete: vi
        .fn()
        .mockReturnValueOnce({
          where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue(markerRows) }),
        } as any)
        .mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    },
  };
}

describe('unlogMenuDay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns null when the menu is not the user’s', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]);
    expect(await unlogMenuDay('user-unlogday-1', 'menu-abc', 0)).toBeNull();
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  it('returns 0 and leaves the journal alone when the day was never logged', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const { handle } = makeUnlogDayTx({ markerRows: [] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await unlogMenuDay('user-unlogday-2', 'menu-abc', 0)).toBe(0);
    expect(handle.delete).toHaveBeenCalledTimes(1); // markers only — nothing to reconcile
  });

  it('deletes the journal rows the markers point at, by id', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const { handle } = makeUnlogDayTx({
      markerRows: [{ mealLogId: 'meal-1' }, { mealLogId: 'meal-2' }],
    });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await unlogMenuDay('user-unlogday-3', 'menu-abc', 0)).toBe(2);
    // marker delete + one bulk delete of the linked rows — never a description match
    expect(handle.delete).toHaveBeenCalledTimes(2);
  });

  it('clears markers that carry no link without touching the journal', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    const { handle } = makeUnlogDayTx({ markerRows: [{ mealLogId: null }, { mealLogId: null }] });
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(handle));

    expect(await unlogMenuDay('user-unlogday-4', 'menu-abc', 0)).toBe(2);
    expect(handle.delete).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// deleteWeeklyMenuMeal
// ---------------------------------------------------------------------------

describe('deleteWeeklyMenuMeal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectFallback();
  });
  afterEach(() => vi.mocked(db).select.mockReset());

  it('returns false when menu is not found for the user', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]);
    const result = await deleteWeeklyMenuMeal('user-del-1', 'menu-abc', 0, 'breakfast');
    expect(result).toBe(false);
    expect(vi.mocked(db).delete).not.toHaveBeenCalled();
  });

  it('returns true and clears the day-log when a meal row is removed', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockDeleteReturning([{ id: 1 }]); // meal row deleted
    mockDeleteResolves(); // day-log cleanup

    const result = await deleteWeeklyMenuMeal('user-del-2', 'menu-abc', 0, 'breakfast');

    expect(result).toBe(true);
    expect(vi.mocked(db).delete).toHaveBeenCalledTimes(2); // meal + day-log
  });

  it('returns false and skips day-log cleanup when no meal row matches', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockDeleteReturning([]); // nothing deleted

    const result = await deleteWeeklyMenuMeal('user-del-3', 'menu-abc', 3, 'dinner');

    expect(result).toBe(false);
    expect(vi.mocked(db).delete).toHaveBeenCalledTimes(1); // only the meal delete attempt
  });
});

// ---------------------------------------------------------------------------
// logMenuMeal
// ---------------------------------------------------------------------------

/**
 * Transaction stub whose first insert (day-log marker) resolves `dayLogRows`
 * via .onConflictDoNothing().returning(), and whose second insert (meal_logs
 * journal entry) resolves directly from .values().
 */
function makeTx(dayLogRows: unknown[]) {
  const insert = vi
    .fn()
    .mockReturnValueOnce({
      values: vi.fn().mockReturnValue({
        onConflictDoNothing: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue(dayLogRows),
        }),
      }),
    } as any)
    .mockReturnValueOnce({
      values: vi.fn().mockResolvedValue(undefined),
    } as any);
  // The marker is linked to the journal row it created, after the insert.
  const update = vi
    .fn()
    .mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }) });
  return { insert, update };
}

describe('logMenuMeal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectFallback();
  });
  afterEach(() => vi.mocked(db).select.mockReset());

  it('returns false without writing when the menu is not the user’s', async () => {
    mockSelectOwnership([ACCESS_DENIED_ROW]);

    const result = await logMenuMeal('user-log-1', 'menu-abc', 0, 'breakfast', '2026-07-13', { description: 'Oats' });

    expect(result).toBe(false);
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  it('marks the slot and writes the journal entry in one transaction', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-13');
    const tx = makeTx([{ id: 7 }]);
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    const result = await logMenuMeal('user-log-2', 'menu-abc', 0, 'breakfast', '2026-07-13', {
      description: 'Oats',
      kcal: 350,
      protein: 12,
    });

    expect(result).toBe(true);
    expect(tx.insert).toHaveBeenCalledTimes(2); // day-log marker + meal_logs entry
  });

  it('does not duplicate the journal entry when the slot is already logged', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-13');
    const tx = makeTx([]); // onConflictDoNothing skipped the marker insert
    vi.mocked(db).transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    const result = await logMenuMeal('user-log-3', 'menu-abc', 0, 'breakfast', '2026-07-13', { description: 'Oats' });

    expect(result).toBe(true);
    expect(tx.insert).toHaveBeenCalledTimes(1); // marker attempt only — no second journal row
  });

  it('rejects a loggedDate that is not that weekday of the menu’s week', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-13'); // Monday of the menu's week

    // dayOfWeek 0 is 2026-07-13, so this date belongs to no part of this menu. Accepting it would
    // journal calories against an unrelated day while the menu still showed the slot as logged.
    const result = await logMenuMeal('user-log-4', 'menu-abc', 0, 'breakfast', '2020-01-01', { description: 'Oats' });

    expect(result).toBe(false);
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  // Judged by the owner's own today: at 20:00 on Monday in New York, Tuesday has begun in UTC+14,
  // and that bound let Tuesday's meals be ticked as eaten before they happened.
  it('refuses a day that is still tomorrow in the owner’s timezone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-14T00:00:00Z')); // Monday 20:00 in New York
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-13', 'America/New_York');

    await expect(
      logMenuMeal('user-log-5', 'menu-abc', 1, 'breakfast', '2026-07-14', { description: 'Oats' }),
    ).rejects.toBeInstanceOf(MenuInputError);
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

// ---------------------------------------------------------------------------
// getMenuStatusForRange
// ---------------------------------------------------------------------------

describe('getMenuStatusForRange', () => {
  it('returns an empty object when no menu falls in the range', async () => {
    mockSelectOwnership([]);

    const result = await getMenuStatusForRange('user-1', '2026-08-01', '2026-08-31');

    expect(result).toEqual({});
  });

  it('marks a day hasMenu:true, logged:false when its planned slot has not been logged', async () => {
    mockSelectOwnership([{ menuId: 'menu-abc', weekStart: '2026-08-10' }]);
    mockSelectOwnership([{ menuId: 'menu-abc', dayOfWeek: 0, mealType: 'breakfast' }]);
    mockSelectOwnership([]);

    const result = await getMenuStatusForRange('user-1', '2026-08-01', '2026-08-31');

    expect(result['2026-08-10']).toEqual({ hasMenu: true, logged: false });
  });

  it('marks a day logged:true only once every planned slot for it has been logged', async () => {
    mockSelectOwnership([{ menuId: 'menu-abc', weekStart: '2026-08-10' }]);
    mockSelectOwnership([
      { menuId: 'menu-abc', dayOfWeek: 0, mealType: 'breakfast' },
      { menuId: 'menu-abc', dayOfWeek: 0, mealType: 'lunch' },
    ]);
    mockSelectOwnership([{ menuId: 'menu-abc', dayOfWeek: 0, mealType: 'breakfast' }]);

    const partial = await getMenuStatusForRange('user-1', '2026-08-01', '2026-08-31');
    expect(partial['2026-08-10']).toEqual({ hasMenu: true, logged: false });

    mockSelectOwnership([{ menuId: 'menu-abc', weekStart: '2026-08-10' }]);
    mockSelectOwnership([
      { menuId: 'menu-abc', dayOfWeek: 0, mealType: 'breakfast' },
      { menuId: 'menu-abc', dayOfWeek: 0, mealType: 'lunch' },
    ]);
    mockSelectOwnership([
      { menuId: 'menu-abc', dayOfWeek: 0, mealType: 'breakfast' },
      { menuId: 'menu-abc', dayOfWeek: 0, mealType: 'lunch' },
    ]);

    const full = await getMenuStatusForRange('user-1', '2026-08-01', '2026-08-31');
    expect(full['2026-08-10']).toEqual({ hasMenu: true, logged: true });
  });

  it('excludes dates outside the requested range even when the menu week covers them', async () => {
    // Week of 2026-07-27; dayOfWeek 0 (Monday) falls before the requested range start.
    mockSelectOwnership([{ menuId: 'menu-abc', weekStart: '2026-07-27' }]);
    mockSelectOwnership([{ menuId: 'menu-abc', dayOfWeek: 0, mealType: 'breakfast' }]);
    mockSelectOwnership([]);

    const result = await getMenuStatusForRange('user-1', '2026-08-01', '2026-08-31');

    expect(result).toEqual({});
  });
});

describe('menu write guards', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.mocked(db).select.mockReset());

  // R-02 at the API: the Hub disables these controls, but the endpoints used to accept them.
  it.each([
    ['add', () => addMealToMenu('user-guard-1', 'menu-abc', { dayOfWeek: 0, mealType: 'lunch', description: 'Soup' })],
    ['change', () => updateWeeklyMenuMeal('user-guard-2', 'menu-abc', 0, 'lunch', { description: 'Soup' })],
    ['remove', () => deleteWeeklyMenuMeal('user-guard-3', 'menu-abc', 0, 'lunch')],
    // The MCP set-meal path too.
    ['set', () => upsertMenuMeal('user-guard-6', 'menu-abc', { dayOfWeek: 0, mealType: 'lunch', description: 'Soup' })],
  ])('refuses to %s a meal on a day that has passed', async (_name, call) => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2020-01-06');
    await expect(call()).rejects.toBeInstanceOf(MenuInputError);
    expect(vi.mocked(db).insert).not.toHaveBeenCalled();
    expect(vi.mocked(db).delete).not.toHaveBeenCalled();
  });

  it('refuses to log a slot with nothing planned in it', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2026-07-13');
    vi.mocked(db).select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    } as any);

    await expect(
      logMenuMeal('user-guard-4', 'menu-abc', 5, 'pre_workout', '2026-07-18', { description: 'Banana' }),
    ).rejects.toThrow(/Nothing is planned/);
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });

  it('refuses to log a day that has not happened yet', async () => {
    mockSelectOwnership([ACCESS_GRANTED_ROW]);
    mockSelectMenuWeek('2099-01-05');

    await expect(logMenuDay('user-guard-5', 'menu-abc', 0, '2099-01-05')).rejects.toBeInstanceOf(MenuInputError);
    expect(vi.mocked(db).transaction).not.toHaveBeenCalled();
  });
});
