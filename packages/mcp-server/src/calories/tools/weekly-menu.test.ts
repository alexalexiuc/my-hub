import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserInputError, withGymDayOverride } from '@my-hub/shared/utils';
import {
  upsertMenuMeal,
  deleteWeeklyMenuMeal,
  deleteWeeklyMenu,
  createWeeklyMenu,
  updateWeeklyMenu,
  replaceMenuShoppingItems,
  getCalorieProfile,
  getLatestMeasurementsPerType,
  getWeekDayTargets,
  getWeeklyMenuByWeek,
  getWeeklyMenus,
} from '@my-hub/shared/services';
import {
  SetMenuMealSchema,
  RemoveMenuMealSchema,
  setMenuMealTool,
  removeMenuMealTool,
  deleteWeeklyMenuTool,
  setPrepNotesTool,
  setShoppingListTool,
  getWeeklyMenuTool,
  planWeekTool,
  calorieWarningNote,
} from './weekly-menu';
import { caloriesContext, parseToolPayload } from './test-utils';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@my-hub/shared/services', () => ({
  upsertMenuMeal: vi.fn(),
  deleteWeeklyMenuMeal: vi.fn(),
  deleteWeeklyMenu: vi.fn(),
  createWeeklyMenu: vi.fn(),
  updateWeeklyMenu: vi.fn(),
  replaceMenuShoppingItems: vi.fn(),
  getCalorieProfile: vi.fn(),
  getLatestMeasurementsPerType: vi.fn(),
  getWeekDayTargets: vi.fn(),
  getWeeklyMenuByWeek: vi.fn(),
  getWeeklyMenus: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ctx = caloriesContext;
const parsePayload = parseToolPayload;

const BASE_MEAL = {
  id: 42,
  menuId: 'menu-xyz',
  dayOfWeek: 0,
  mealType: 'pre_workout',
  description: 'Banana and protein shake',
  kcal: 250,
  protein: 30,
  carbs: 28,
  fat: 3,
  createdAt: new Date(),
};

// ---------------------------------------------------------------------------
// SetMenuMealSchema validation
// ---------------------------------------------------------------------------

describe('SetMenuMealSchema', () => {
  it('accepts valid input with all fields', () => {
    const result = SetMenuMealSchema.safeParse({
      menuId: 'menu-xyz',
      dayOfWeek: 0,
      mealType: 'pre_workout',
      description: 'Banana and shake',
      kcal: 250,
      protein: 30,
      carbs: 28,
      fat: 3,
    });
    expect(result.success).toBe(true);
  });

  it('accepts input with only required fields', () => {
    const result = SetMenuMealSchema.safeParse({
      menuId: 'menu-xyz',
      dayOfWeek: 2,
      mealType: 'snack',
      description: 'Apple',
    });
    expect(result.success).toBe(true);
  });

  it('rejects dayOfWeek outside 0–6', () => {
    const result = SetMenuMealSchema.safeParse({
      menuId: 'menu-xyz',
      dayOfWeek: 7,
      mealType: 'snack',
      description: 'Apple',
    });
    expect(result.success).toBe(false);
  });

  it('rejects unknown mealType', () => {
    const result = SetMenuMealSchema.safeParse({
      menuId: 'menu-xyz',
      dayOfWeek: 1,
      mealType: 'brunch',
      description: 'Eggs',
    });
    expect(result.success).toBe(false);
  });

  it('rejects missing description', () => {
    const result = SetMenuMealSchema.safeParse({
      menuId: 'menu-xyz',
      dayOfWeek: 3,
      mealType: 'dinner',
    });
    expect(result.success).toBe(false);
  });

  it('accepts pre_workout, post_workout and other meal types', () => {
    for (const mealType of ['pre_workout', 'post_workout', 'other']) {
      const result = SetMenuMealSchema.safeParse({
        menuId: 'menu-xyz',
        dayOfWeek: 0,
        mealType,
        description: 'Something',
      });
      expect(result.success).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// setMenuMealTool — insert-or-overwrite a slot
// ---------------------------------------------------------------------------

describe('setMenuMealTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns success=true with the meal and a message on insert', async () => {
    vi.mocked(upsertMenuMeal).mockResolvedValue(BASE_MEAL as never);

    const result = await setMenuMealTool(
      {
        menuId: 'menu-xyz',
        dayOfWeek: 0,
        mealType: 'pre_workout',
        description: 'Banana and protein shake',
        ingredients: undefined,
        kcal: 250,
        protein: undefined,
        carbs: undefined,
        fat: undefined,
      },
      ctx,
    );

    const payload = parsePayload(result) as { success: boolean; meal: { mealType: string }; message: string };
    expect(payload.success).toBe(true);
    expect(payload.meal.mealType).toBe('pre_workout');
    expect(payload.message).toContain('Set');
    expect(payload.message).toContain('Mon');
    expect(payload.message).toContain('250 kcal');
  });

  it('returns success=true when overwriting an existing slot', async () => {
    const overwritten = { ...BASE_MEAL, mealType: 'lunch', description: 'Tuna salad', kcal: 400 };
    vi.mocked(upsertMenuMeal).mockResolvedValue(overwritten as never);

    const result = await setMenuMealTool(
      {
        menuId: 'menu-xyz',
        dayOfWeek: 0,
        mealType: 'lunch',
        description: 'Tuna salad',
        ingredients: undefined,
        kcal: 400,
        protein: undefined,
        carbs: undefined,
        fat: undefined,
      },
      ctx,
    );

    const payload = parsePayload(result) as { success: boolean; meal: { description: string }; message: string };
    expect(payload.success).toBe(true);
    expect(payload.meal.description).toBe('Tuna salad');
    expect(payload.message).toContain('400 kcal');
  });

  it('returns success=false when the menu is not found', async () => {
    vi.mocked(upsertMenuMeal).mockResolvedValue(null);

    const result = await setMenuMealTool(
      {
        menuId: 'missing-id',
        dayOfWeek: 0,
        mealType: 'breakfast',
        description: 'Eggs',
        ingredients: undefined,
        kcal: undefined,
        protein: undefined,
        carbs: undefined,
        fat: undefined,
      },
      ctx,
    );

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(false);
    expect(payload.message).toContain('not found');
  });

  it('passes kcal, macros and ingredients correctly to upsertMenuMeal', async () => {
    vi.mocked(upsertMenuMeal).mockResolvedValue(BASE_MEAL as never);

    await setMenuMealTool(
      {
        menuId: 'menu-xyz',
        dayOfWeek: 2,
        mealType: 'dinner',
        description: 'Steak',
        ingredients: ['250g sirloin', '1 tbsp butter'],
        kcal: 700,
        protein: 60,
        carbs: 10,
        fat: 30,
      },
      ctx,
    );

    expect(upsertMenuMeal).toHaveBeenCalledWith(
      'user-1',
      'menu-xyz',
      expect.objectContaining({
        dayOfWeek: 2,
        mealType: 'dinner',
        description: 'Steak',
        ingredients: ['250g sirloin', '1 tbsp butter'],
        kcal: 700,
        protein: 60,
        carbs: 10,
        fat: 30,
      }),
    );
  });

  it('passes null for optional fields when omitted', async () => {
    vi.mocked(upsertMenuMeal).mockResolvedValue(BASE_MEAL as never);

    await setMenuMealTool(
      {
        menuId: 'menu-xyz',
        dayOfWeek: 1,
        mealType: 'snack',
        description: 'Nuts',
        ingredients: undefined,
        kcal: undefined,
        protein: undefined,
        carbs: undefined,
        fat: undefined,
      },
      ctx,
    );

    expect(upsertMenuMeal).toHaveBeenCalledWith(
      'user-1',
      'menu-xyz',
      expect.objectContaining({
        ingredients: null,
        kcal: null,
        protein: null,
        carbs: null,
        fat: null,
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// removeMenuMealTool
// ---------------------------------------------------------------------------

describe('RemoveMenuMealSchema', () => {
  it('accepts a valid slot including the other meal type', () => {
    expect(RemoveMenuMealSchema.safeParse({ menuId: 'menu-xyz', dayOfWeek: 1, mealType: 'other' }).success).toBe(true);
  });

  it('rejects an unknown mealType', () => {
    expect(RemoveMenuMealSchema.safeParse({ menuId: 'menu-xyz', dayOfWeek: 1, mealType: 'brunch' }).success).toBe(
      false,
    );
  });
});

describe('removeMenuMealTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns success=true and a message when a meal is removed', async () => {
    vi.mocked(deleteWeeklyMenuMeal).mockResolvedValue(true);

    const result = await removeMenuMealTool({ menuId: 'menu-xyz', dayOfWeek: 0, mealType: 'snack' }, ctx);

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(true);
    expect(payload.message).toContain('Mon');
    expect(deleteWeeklyMenuMeal).toHaveBeenCalledWith('user-1', 'menu-xyz', 0, 'snack');
  });

  it('returns success=false when the slot does not exist', async () => {
    vi.mocked(deleteWeeklyMenuMeal).mockResolvedValue(false);

    const result = await removeMenuMealTool({ menuId: 'menu-xyz', dayOfWeek: 3, mealType: 'dinner' }, ctx);

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(false);
    expect(payload.message).toMatch(/no dinner found/i);
  });
});

// ---------------------------------------------------------------------------
// deleteWeeklyMenuTool
// ---------------------------------------------------------------------------

describe('deleteWeeklyMenuTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns success=true when the menu is deleted', async () => {
    vi.mocked(deleteWeeklyMenu).mockResolvedValue(true);

    const result = await deleteWeeklyMenuTool({ menuId: 'menu-xyz' }, ctx);

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(true);
    expect(deleteWeeklyMenu).toHaveBeenCalledWith('user-1', 'menu-xyz');
  });

  it('returns success=false when the menu is not found', async () => {
    vi.mocked(deleteWeeklyMenu).mockResolvedValue(false);

    const result = await deleteWeeklyMenuTool({ menuId: 'missing-id' }, ctx);

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(false);
    expect(payload.message).toContain('not found');
  });
});

// ---------------------------------------------------------------------------
// planWeekTool
// ---------------------------------------------------------------------------

/** The optional planWeekTool inputs, left out: the meals are what each test is about. */
const NO_EXTRAS = { title: undefined, prepNotes: undefined, shoppingList: undefined };

describe('getWeeklyMenuTool', () => {
  it("gives a week's own gym days, and the usual ones with the list of menus", async () => {
    vi.mocked(getCalorieProfile).mockResolvedValue({ updatedAt: new Date(), gymDays: [0] } as never);
    vi.mocked(getWeeklyMenuByWeek).mockResolvedValue({ menuId: 'menu-1' } as never);
    vi.mocked(getWeeklyMenus).mockResolvedValue([]);
    vi.mocked(getWeekDayTargets).mockResolvedValue(
      Array.from({ length: 7 }, (_, d) => ({
        target: 2000,
        min: 1500,
        isGymDay: d === 1,
        gymDaySource: 'override',
        gymDayBonus: 300,
      })),
    );

    expect(parsePayload(await getWeeklyMenuTool({ weekStart: '2026-07-13' }, ctx))).toMatchObject({ gymDays: [1] });
    expect(parsePayload(await getWeeklyMenuTool({ weekStart: undefined }, ctx))).toMatchObject({ gymDays: [0] });

    // A week not planned yet needs them most; a Wednesday reads its own Monday-to-Sunday week.
    vi.mocked(getWeeklyMenuByWeek).mockResolvedValue(null);
    expect(parsePayload(await getWeeklyMenuTool({ weekStart: '2026-07-15' }, ctx))).toMatchObject({
      menu: null,
      message: 'No menu found for week of 2026-07-13.',
      gymDays: [1],
    });
    expect(getWeekDayTargets).toHaveBeenLastCalledWith(ctx.userId, '2026-07-13');
    expect(getWeeklyMenuByWeek).toHaveBeenLastCalledWith(ctx.userId, '2026-07-13');
  });
});

describe('planWeekTool', () => {
  /** A week of 1,500–2,000 kcal days; `gymDays` (0=Mon) get 300 more. */
  const week = (gymDays: number[] = []) =>
    Array.from({ length: 7 }, (_, d) =>
      withGymDayOverride(
        { target: 2000, min: 1500, isGymDay: false, gymDaySource: 'schedule', gymDayBonus: 300 },
        gymDays.includes(d) || undefined,
      ),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getWeekDayTargets).mockResolvedValue(week());
  });
  afterEach(() => vi.useRealTimers());

  it('rejects duplicate (dayOfWeek, mealType) slots instead of silently dropping meals', async () => {
    const meal = {
      dayOfWeek: 0,
      mealType: 'lunch',
      kcal: undefined,
      protein: undefined,
      carbs: undefined,
      fat: undefined,
    } as const;

    const result = await planWeekTool(
      {
        weekStart: '2026-07-13',
        ...NO_EXTRAS,
        meals: [
          { ...meal, description: 'Chicken with rice' },
          { ...meal, description: 'Tuna salad' },
        ],
      },
      ctx,
    );

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(false);
    expect(payload.message).toMatch(/duplicate meal slot/i);
    expect(createWeeklyMenu).not.toHaveBeenCalled();
  });

  it('returns success=false when the menu cannot be saved', async () => {
    vi.mocked(getCalorieProfile).mockResolvedValue(null as never);
    vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([] as never);
    vi.mocked(createWeeklyMenu).mockRejectedValue(new Error('db down'));

    const result = await planWeekTool(
      {
        weekStart: '2026-07-13',
        ...NO_EXTRAS,
        meals: [
          {
            dayOfWeek: 0,
            mealType: 'lunch',
            description: 'Chicken with rice',
            kcal: undefined,
            protein: undefined,
            carbs: undefined,
            fat: undefined,
          },
        ],
      },
      ctx,
    );

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(false);
    expect(payload.message).toMatch(/could not save/i);
  });

  // The service keeps a passed day as it was, so a miss on it is not one the plan made.
  it('only warns about the days the service writes, not the ones that have passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-15T09:00:00Z')); // Wednesday in Bucharest
    vi.mocked(getCalorieProfile).mockResolvedValue({
      updatedAt: new Date(),
      goalMinCalories: 1500,
      goalMaxCalories: 2000,
    } as never);
    vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([] as never);
    vi.mocked(createWeeklyMenu).mockResolvedValue({
      menuId: 'menu-1',
      weekStart: '2026-07-13',
      title: null,
      notes: null,
      meals: [],
      shoppingList: null,
    } as never);
    const lunch = { mealType: 'lunch', kcal: 5000, protein: undefined, carbs: undefined, fat: undefined } as const;

    const result = await planWeekTool(
      {
        weekStart: '2026-07-13',
        ...NO_EXTRAS,
        meals: [
          { ...lunch, dayOfWeek: 0, description: 'Monday feast' },
          { ...lunch, dayOfWeek: 3, description: 'Thursday feast' },
        ],
      },
      ctx,
    );

    const payload = parsePayload(result) as { planFromDayOfWeek: number; warnings: string[] | null };
    expect(payload.planFromDayOfWeek).toBe(2);
    expect(payload.warnings).toEqual([expect.stringMatching(/^Day 3: 5000 kcal exceeds max/)]);
  });

  it("judges and labels the week by its own gym days, not the profile's usual ones", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-12T09:00:00Z'));
    vi.mocked(getCalorieProfile).mockResolvedValue({
      updatedAt: new Date(),
      goalMaxCalories: 2000,
      gymDays: [0],
    } as never);
    vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([] as never);
    vi.mocked(createWeeklyMenu).mockResolvedValue({ weekStart: '2026-07-13', meals: [], shoppingList: null } as never);
    // Monday's session moved to Tuesday, for this week only.
    vi.mocked(getWeekDayTargets).mockResolvedValue(week([1]));
    const lunch = { mealType: 'lunch', kcal: 2200, protein: undefined, carbs: undefined, fat: undefined } as const;

    const result = await planWeekTool(
      {
        weekStart: '2026-07-13',
        ...NO_EXTRAS,
        meals: [
          { ...lunch, dayOfWeek: 0, description: 'Monday' },
          { ...lunch, dayOfWeek: 1, description: 'Tuesday' },
        ],
      },
      ctx,
    );

    const payload = parsePayload(result) as { userTargets: { gymDays: number[] }; warnings: string[] };
    expect(payload.userTargets.gymDays).toEqual([1]);
    expect(payload.warnings).toEqual(['Day 0: 2200 kcal exceeds max target of 2000 kcal']);
  });

  // Without a timezone the cutoff waits for UTC−12, but "today" told to the model is the real one:
  // the UTC−12 date had it say "Only planned from Mon (today)" on a Tuesday.
  it('reports the real today, and judges passed days by the widest bound, without a timezone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-14T10:00:00Z')); // Tuesday; still Monday in UTC−12
    vi.mocked(getCalorieProfile).mockResolvedValue(null as never);
    vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([] as never);
    vi.mocked(createWeeklyMenu).mockResolvedValue({
      menuId: 'menu-1',
      weekStart: '2026-07-13',
      title: null,
      notes: null,
      meals: [],
      shoppingList: null,
    } as never);

    const result = await planWeekTool({ weekStart: '2026-07-13', ...NO_EXTRAS, meals: [] }, { ...ctx, timezone: '+0' });
    expect(parsePayload(result)).toMatchObject({ todayDate: '2026-07-14', planFromDayOfWeek: 1 });

    const noTz = await planWeekTool({ weekStart: '2026-07-13', ...NO_EXTRAS, meals: [] }, { ...ctx, timezone: null });
    expect(parsePayload(noTz)).toMatchObject({ planFromDayOfWeek: 0 });
  });

  // A rule the plan broke goes back to the model as the tool error, not as "please try again".
  it('lets a UserInputError from the service through', async () => {
    vi.mocked(getCalorieProfile).mockResolvedValue(null as never);
    vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([] as never);
    vi.mocked(createWeeklyMenu).mockRejectedValue(new UserInputError('The week of 2026-07-06 has already passed'));

    await expect(
      planWeekTool(
        {
          weekStart: '2026-07-06',
          ...NO_EXTRAS,
          meals: [],
        },
        ctx,
      ),
    ).rejects.toThrow(/already passed/);
  });

  it('writes prep notes and the shopping list in one call', async () => {
    vi.mocked(getCalorieProfile).mockResolvedValue(null as never);
    vi.mocked(getLatestMeasurementsPerType).mockResolvedValue([] as never);
    vi.mocked(createWeeklyMenu).mockResolvedValue({
      menuId: 'menu-1',
      weekStart: '2026-07-13',
      title: null,
      notes: 'Roast 1kg chicken Sunday',
      meals: [{ mealType: 'lunch' }],
      shoppingList: { list: 'Family groceries', added: 1, removed: 0, alreadyOnList: ['oats'], alreadyBought: [] },
    } as never);

    const result = await planWeekTool(
      {
        weekStart: '2026-07-13',
        title: undefined,
        prepNotes: 'Roast 1kg chicken Sunday',
        shoppingList: [{ text: 'chicken breast', quantity: '1 kg' }, { text: 'oats' }],
        meals: [
          {
            dayOfWeek: 0,
            mealType: 'lunch',
            description: 'Chicken with rice',
            kcal: undefined,
            protein: undefined,
            carbs: undefined,
            fat: undefined,
          },
        ],
      },
      ctx,
    );

    // The meals, prep notes and shopping list go to the service as one write —
    // prepNotes maps to the menu's notes column.
    expect(createWeeklyMenu).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: 'Roast 1kg chicken Sunday',
        shoppingList: [{ text: 'chicken breast', quantity: '1 kg' }, { text: 'oats' }],
      }),
    );
    expect(replaceMenuShoppingItems).not.toHaveBeenCalled();

    const payload = parsePayload(result) as {
      prepNotes: string;
      shoppingList: { list: string; added: number };
      message: string;
    };
    expect(payload.prepNotes).toBe('Roast 1kg chicken Sunday');
    expect(payload.shoppingList).toMatchObject({ list: 'Family groceries', added: 1 });
    // The list is named, so Claude can tell the user where the groceries went
    expect(payload.message).toContain('"Family groceries"');
    expect(payload.message).toContain('Already on it, updated: oats.');
  });
});

// ---------------------------------------------------------------------------
// setPrepNotesTool
// ---------------------------------------------------------------------------

describe('setPrepNotesTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates the notes and reports success', async () => {
    vi.mocked(updateWeeklyMenu).mockResolvedValue({ menuId: 'menu-1', notes: 'Batch cook Sunday' } as never);

    const result = await setPrepNotesTool({ menuId: 'menu-1', prepNotes: 'Batch cook Sunday' }, ctx);

    expect(updateWeeklyMenu).toHaveBeenCalledWith('user-1', 'menu-1', { notes: 'Batch cook Sunday' });
    const payload = parsePayload(result) as { success: boolean; prepNotes: string };
    expect(payload.success).toBe(true);
    expect(payload.prepNotes).toBe('Batch cook Sunday');
  });

  it('returns success=false when the menu is not found', async () => {
    vi.mocked(updateWeeklyMenu).mockResolvedValue(null);

    const result = await setPrepNotesTool({ menuId: 'missing', prepNotes: 'x' }, ctx);

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(false);
    expect(payload.message).toContain('not found');
  });
});

// ---------------------------------------------------------------------------
// setShoppingListTool
// ---------------------------------------------------------------------------

describe('setShoppingListTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("replaces the menu's groceries and names the list and what was skipped", async () => {
    vi.mocked(replaceMenuShoppingItems).mockResolvedValue({
      list: 'Groceries',
      added: 2,
      removed: 3,
      alreadyOnList: [],
      alreadyBought: ['eggs'],
    });
    const items = [{ text: 'chicken breast', quantity: '1 kg' }, { text: 'eggs', quantity: '6' }, { text: 'oats' }];

    const result = await setShoppingListTool({ menuId: 'menu-1', items }, ctx);

    expect(replaceMenuShoppingItems).toHaveBeenCalledWith('user-1', 'menu-1', items);
    const payload = parsePayload(result) as { success: boolean; added: number; message: string };
    expect(payload.success).toBe(true);
    expect(payload.added).toBe(2);
    expect(payload.message).toContain('"Groceries"');
    expect(payload.message).toContain('Already bought for this menu, not added again: eggs.');
  });

  it('removes the unbought groceries when given an empty array', async () => {
    vi.mocked(replaceMenuShoppingItems).mockResolvedValue({
      list: null,
      added: 0,
      removed: 4,
      alreadyOnList: [],
      alreadyBought: [],
    });

    const result = await setShoppingListTool({ menuId: 'menu-1', items: [] }, ctx);

    const payload = parsePayload(result) as { message: string };
    expect(payload.message).toContain("Removed this menu's 4 unbought item(s)");
  });

  it('returns success=false when the menu is not found', async () => {
    vi.mocked(replaceMenuShoppingItems).mockResolvedValue(null);

    const result = await setShoppingListTool({ menuId: 'missing', items: [{ text: 'x' }] }, ctx);

    const payload = parsePayload(result) as { success: boolean; message: string };
    expect(payload.success).toBe(false);
    expect(payload.message).toContain('not found');
  });
});

const OVER = { status: 'over' as const };
const UNDER = { status: 'under' as const };

describe('calorieWarningNote', () => {
  it('says nothing when every day is in range', () => {
    expect(calorieWarningNote([])).toBe('');
  });

  it('names the direction of the miss', () => {
    expect(calorieWarningNote([OVER, OVER])).toContain('above');
    expect(calorieWarningNote([OVER, OVER])).not.toContain('below');
    expect(calorieWarningNote([UNDER])).toContain('below');
    expect(calorieWarningNote([UNDER])).not.toContain('above');
  });

  it('names both when days miss either way', () => {
    const note = calorieWarningNote([OVER, UNDER]);
    expect(note).toContain('above');
    expect(note).toContain('below');
  });
});
