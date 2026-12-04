import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getE2eEnv } from './helpers/env.js';
import { generateToken } from './helpers/token.js';
import { createMcpClient, parseToolResult, type McpClient } from './helpers/mcp-client.js';

interface MenuMeal {
  id: number;
  menuId: string;
  dayOfWeek: number;
  mealType: string;
  description: string;
  ingredients: string[] | null;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

interface PlanWeekResult {
  menuId: string;
  weekStart: string;
  title: string | null;
  totalMeals: number;
  prepNotes: string | null;
  shoppingList: GroceriesResult | null;
  planFromDayOfWeek: number;
  success?: false;
  message: string;
}

interface GroceriesResult {
  list: string | null;
  added: number;
  removed: number;
  alreadyOnList: string[];
  alreadyBought: string[];
}

interface ListItem {
  id: number;
  text: string;
  quantity: string | null;
  source: string | null;
  checked: boolean;
}

interface GetMenuResult {
  menu: { menuId: string; weekStart: string; title: string | null; notes: string | null; meals: MenuMeal[] } | null;
  gymDays: number[] | null;
  gymTime: string | null;
}

interface ListMenusResult {
  menus: { menuId: string; weekStart: string }[];
}

interface MutationResult {
  success: boolean;
  message: string;
  meal?: MenuMeal;
  prepNotes?: string | null;
}

/**
 * E2e tests for the weekly-menu MCP tools, over the MCP protocol.
 *
 * Covers the whole surface a model touches when it plans a week: plan_week →
 * get_weekly_menu → set/remove a slot → prep notes → groceries → delete. The groceries land on the
 * user's shopping list, which is read and ticked through the Shopping & Deals server.
 *
 * Uses a far-future week (2099-01-05, a Monday) so nothing collides with real menus, and
 * deletes the menu afterwards even if an assertion fails part-way through.
 */
describe('calories — weekly menu lifecycle', () => {
  let client: McpClient;
  /** The Shopping & Deals server, where the menu's groceries end up. */
  let deals: McpClient;
  /** The week's menu. A second plan_week re-plans it in place, so the id stays the same. */
  let menuId = '';

  const weekStart = '2099-01-05';
  /** Only ever used for the duplicate-slot rejection, which must not write anything. */
  const rejectedWeekStart = '2099-01-12';
  const runId = Date.now().toString(36);
  const tag = `[e2e:${runId}]`;

  const planMeals = [
    {
      dayOfWeek: 0,
      mealType: 'breakfast',
      description: `${tag} Oats with peanut butter`,
      ingredients: ['80g oats', '20g peanut butter', '250ml milk'],
      kcal: 520,
      protein: 24,
      carbs: 62,
      fat: 18,
    },
    { dayOfWeek: 0, mealType: 'lunch', description: `${tag} Chicken and rice`, kcal: 640 },
    { dayOfWeek: 1, mealType: 'breakfast', description: `${tag} Omelette`, kcal: 480 },
  ];

  beforeAll(async () => {
    const { baseUrl } = getE2eEnv();
    const token = await generateToken();
    client = await createMcpClient(baseUrl, '/calories/mcp', token);
    deals = await createMcpClient(baseUrl, '/deals/mcp', token);
  });

  /** This run's items on the user's shopping lists, checked ones included. */
  async function groceries(): Promise<ListItem[]> {
    const got = parseToolResult<{ items: { items: ListItem[] }[] }>(
      await deals.callTool({ name: 'shopping_list_get', arguments: { includeChecked: true } }),
    );
    return got.items.flatMap(l => l.items).filter(i => i.text.startsWith(tag));
  }

  afterAll(async () => {
    // Both weeks, not just the one this run tracked. If the duplicate-slot guard ever regresses,
    // the rejected call writes a menu the assertions never learn about — and the next run then
    // fails on "no menu for this week" forever after, hiding the real regression behind stale data.
    for (const week of [weekStart, rejectedWeekStart]) {
      try {
        const { menu } = parseToolResult<GetMenuResult>(
          await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart: week } }),
        );
        if (menu) {
          await client.callTool({ name: 'calories_delete_weekly_menu', arguments: { menuId: menu.menuId } });
        }
      } catch {
        // best-effort cleanup — never fail the run on it
      }
    }
    // Bought groceries outlive their menu, as they should; this run's are removed by hand.
    try {
      const ids = (await groceries()).map(i => i.id);
      if (ids.length) {
        await deals.callTool({ name: 'shopping_list_update_items', arguments: { itemIds: ids, action: 'remove' } });
      }
      await deals.close();
    } catch {
      // best-effort cleanup
    }
    await client.close();
  });

  // -------------------------------------------------------------------------
  // plan_week
  // -------------------------------------------------------------------------

  it('plans a week with meals, prep notes and a shopping list in one call', async () => {
    const result = await client.callTool({
      name: 'calories_plan_week',
      arguments: {
        weekStart,
        title: `${tag} High protein week`,
        prepNotes: 'Sunday: boil 1kg chicken. Cook 500g rice.',
        shoppingList: [
          { text: `${tag} chicken breast`, quantity: '1 kg' },
          { text: `${tag} rice`, quantity: '500 g' },
          { text: `${tag} eggs`, quantity: '6' },
        ],
        meals: planMeals,
      },
    });

    const data = parseToolResult<PlanWeekResult>(result);

    expect(data.menuId).toBeTruthy();
    expect(data.weekStart).toBe(weekStart);
    expect(data.totalMeals).toBe(3);
    expect(data.shoppingList).toMatchObject({ added: 3, alreadyOnList: [], alreadyBought: [] });
    // The tool names the list, so Claude can tell the user where the groceries went
    expect(data.message).toContain(`"${data.shoppingList!.list}"`);
    expect(data.prepNotes).toBe('Sunday: boil 1kg chicken. Cook 500g rice.');
    // A future week is planned in full — the "skip past days" rule is for the current week only.
    expect(data.planFromDayOfWeek).toBe(0);

    menuId = data.menuId;
  });

  it('round-trips ingredients, macros and prep notes through get_weekly_menu', async () => {
    const result = await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } });
    const data = parseToolResult<GetMenuResult>(result);

    expect(data.menu).not.toBeNull();
    expect(data.menu!.menuId).toBe(menuId);
    expect(data.menu!.notes).toBe('Sunday: boil 1kg chicken. Cook 500g rice.');
    expect(data.menu!.meals).toHaveLength(3);

    const breakfast = data.menu!.meals.find(m => m.dayOfWeek === 0 && m.mealType === 'breakfast');
    expect(breakfast).toBeDefined();
    expect(breakfast!.ingredients).toEqual(['80g oats', '20g peanut butter', '250ml milk']);
    expect(breakfast!.kcal).toBe(520);
    expect(breakfast!.protein).toBe(24);

    // A meal planned without ingredients stores null, not an empty array — "no ingredients"
    // has to have one representation or the UI has two empty states to render.
    const lunch = data.menu!.meals.find(m => m.dayOfWeek === 0 && m.mealType === 'lunch');
    expect(lunch!.ingredients).toBeNull();
  });

  it('lists the menu when weekStart is omitted', async () => {
    const result = await client.callTool({ name: 'calories_get_weekly_menu', arguments: {} });
    const data = parseToolResult<ListMenusResult>(result);

    expect(data.menus.some(m => m.menuId === menuId && m.weekStart === weekStart)).toBe(true);
  });

  it('rejects a duplicate (day, mealType) slot instead of silently dropping it', async () => {
    const result = await client.callTool({
      name: 'calories_plan_week',
      arguments: {
        weekStart: rejectedWeekStart,
        meals: [
          { dayOfWeek: 0, mealType: 'breakfast', description: `${tag} first`, kcal: 400 },
          { dayOfWeek: 0, mealType: 'breakfast', description: `${tag} second`, kcal: 400 },
        ],
      },
    });

    const data = parseToolResult<PlanWeekResult>(result);
    expect(data.success).toBe(false);
    expect(data.message).toMatch(/duplicate meal slot/i);

    // The rejection must happen before any write — otherwise a rejected call still
    // replaces whatever menu that week already had.
    const check = await client.callTool({
      name: 'calories_get_weekly_menu',
      arguments: { weekStart: rejectedWeekStart },
    });
    expect(parseToolResult<GetMenuResult>(check).menu).toBeNull();
  });

  // -------------------------------------------------------------------------
  // set_menu_meal
  // -------------------------------------------------------------------------

  it('overwrites an occupied slot rather than adding a second meal to it', async () => {
    const result = await client.callTool({
      name: 'calories_set_menu_meal',
      arguments: {
        menuId,
        dayOfWeek: 0,
        mealType: 'lunch',
        description: `${tag} Salmon and quinoa`,
        ingredients: ['180g salmon', '80g quinoa'],
        kcal: 700,
      },
    });

    const data = parseToolResult<MutationResult>(result);
    expect(data.success).toBe(true);
    expect(data.meal!.description).toBe(`${tag} Salmon and quinoa`);

    const menu = parseToolResult<GetMenuResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
    );
    expect(menu.menu!.meals).toHaveLength(3); // replaced, not appended
    const lunches = menu.menu!.meals.filter(m => m.dayOfWeek === 0 && m.mealType === 'lunch');
    expect(lunches).toHaveLength(1);
    expect(lunches[0]!.ingredients).toEqual(['180g salmon', '80g quinoa']);
    expect(lunches[0]!.kcal).toBe(700);
  });

  it('adds a meal to an empty slot', async () => {
    const result = await client.callTool({
      name: 'calories_set_menu_meal',
      arguments: { menuId, dayOfWeek: 1, mealType: 'dinner', description: `${tag} Beef stew`, kcal: 600 },
    });

    expect(parseToolResult<MutationResult>(result).success).toBe(true);

    const menu = parseToolResult<GetMenuResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
    );
    expect(menu.menu!.meals).toHaveLength(4);
  });

  it('clears ingredients when the slot is overwritten without them', async () => {
    await client.callTool({
      name: 'calories_set_menu_meal',
      arguments: { menuId, dayOfWeek: 0, mealType: 'lunch', description: `${tag} Plain rice bowl`, kcal: 500 },
    });

    const menu = parseToolResult<GetMenuResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
    );
    const lunch = menu.menu!.meals.find(m => m.dayOfWeek === 0 && m.mealType === 'lunch');
    expect(lunch!.ingredients).toBeNull();
  });

  it('reports failure for set_menu_meal on an unknown menu', async () => {
    const result = await client.callTool({
      name: 'calories_set_menu_meal',
      arguments: {
        menuId: '00000000-0000-0000-0000-000000000000',
        dayOfWeek: 0,
        mealType: 'breakfast',
        description: `${tag} nope`,
      },
    });

    expect(parseToolResult<MutationResult>(result).success).toBe(false);
  });

  // -------------------------------------------------------------------------
  // remove_menu_meal
  // -------------------------------------------------------------------------

  it('removes a single meal and leaves the rest of the week intact', async () => {
    const result = await client.callTool({
      name: 'calories_remove_menu_meal',
      arguments: { menuId, dayOfWeek: 1, mealType: 'dinner' },
    });

    expect(parseToolResult<MutationResult>(result).success).toBe(true);

    const menu = parseToolResult<GetMenuResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
    );
    expect(menu.menu!.meals).toHaveLength(3);
    expect(menu.menu!.meals.some(m => m.dayOfWeek === 1 && m.mealType === 'dinner')).toBe(false);
  });

  it('reports failure when removing a slot that is already empty', async () => {
    const result = await client.callTool({
      name: 'calories_remove_menu_meal',
      arguments: { menuId, dayOfWeek: 1, mealType: 'dinner' },
    });

    expect(parseToolResult<MutationResult>(result).success).toBe(false);
  });

  // -------------------------------------------------------------------------
  // prep notes + shopping list
  // -------------------------------------------------------------------------

  it('updates and clears prep notes without touching the meals', async () => {
    const set = await client.callTool({
      name: 'calories_set_prep_notes',
      arguments: { menuId, prepNotes: 'Wednesday: hard-boil 6 eggs.' },
    });
    const setData = parseToolResult<MutationResult>(set);
    expect(setData.success).toBe(true);
    expect(setData.prepNotes).toBe('Wednesday: hard-boil 6 eggs.');

    const cleared = await client.callTool({
      name: 'calories_set_prep_notes',
      arguments: { menuId, prepNotes: '   ' },
    });
    expect(parseToolResult<MutationResult>(cleared).prepNotes).toBeNull();

    const menu = parseToolResult<GetMenuResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
    );
    expect(menu.menu!.notes).toBeNull();
    expect(menu.menu!.meals).toHaveLength(3);
  });

  it("puts the groceries on the user's shopping list, tagged with the menu", async () => {
    const items = await groceries();
    expect(items.map(i => i.text).sort()).toEqual([`${tag} chicken breast`, `${tag} eggs`, `${tag} rice`]);
    expect(items.every(i => i.source === `weekly-menu:${menuId}` && !i.checked)).toBe(true);
    expect(items.find(i => i.text.endsWith('chicken breast'))?.quantity).toBe('1 kg');
  });

  it('replaces only the unbought groceries, and does not add a bought one again', async () => {
    const chicken = (await groceries()).find(i => i.text.endsWith('chicken breast'))!;
    await deals.callTool({ name: 'shopping_list_update_items', arguments: { itemIds: [chicken.id], action: 'check' } });

    const result = await client.callTool({
      name: 'calories_set_shopping_list',
      arguments: {
        menuId,
        items: [
          { text: `  ${tag} Eggs  `, quantity: '10' },
          { text: `${tag} eggs` },
          { text: `${tag} potatoes`, quantity: '2 kg' },
          { text: `${tag} chicken breast`, quantity: '1 kg' },
        ],
      },
    });
    const data = parseToolResult<GroceriesResult & { success: boolean }>(result);
    expect(data.success).toBe(true);
    expect(data.removed).toBe(2); // rice and eggs, still open
    expect(data.added).toBe(2); // "Eggs" (deduped case-insensitively) and potatoes
    expect(data.alreadyBought).toEqual([`${tag} chicken breast`]);

    const items = await groceries();
    expect(items.map(i => `${i.text}|${i.checked}`).sort()).toEqual([
      `${tag} Eggs|false`,
      `${tag} chicken breast|true`,
      `${tag} potatoes|false`,
    ]);
  });

  it('removes the unbought groceries when given an empty array, keeping the bought one', async () => {
    const result = await client.callTool({ name: 'calories_set_shopping_list', arguments: { menuId, items: [] } });
    const data = parseToolResult<GroceriesResult & { success: boolean }>(result);

    expect(data.success).toBe(true);
    expect(data.removed).toBe(2);
    expect((await groceries()).map(i => i.text)).toEqual([`${tag} chicken breast`]);
  });

  // -------------------------------------------------------------------------
  // replace + delete
  // -------------------------------------------------------------------------

  it('replaces the whole week when plan_week is called again for the same Monday', async () => {
    const previousMenuId = menuId;

    const result = await client.callTool({
      name: 'calories_plan_week',
      arguments: {
        weekStart,
        title: `${tag} Replacement week`,
        shoppingList: [{ text: `${tag} lentils`, quantity: '500 g' }],
        meals: [{ dayOfWeek: 3, mealType: 'dinner', description: `${tag} Only meal`, kcal: 600 }],
      },
    });

    const data = parseToolResult<PlanWeekResult>(result);
    // The week hasn't started, so every day is replaced — in the same menu, never a second one.
    expect(data.menuId).toBe(previousMenuId);
    expect(data.totalMeals).toBe(1);

    const menu = parseToolResult<GetMenuResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
    );
    expect(menu.menu!.menuId).toBe(menuId);
    expect(menu.menu!.meals).toHaveLength(1);

    const list = parseToolResult<ListMenusResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: {} }),
    );
    expect(list.menus.filter(m => m.weekStart === weekStart)).toHaveLength(1);
  });

  it('deletes the menu and reports failure on a second delete', async () => {
    const first = await client.callTool({ name: 'calories_delete_weekly_menu', arguments: { menuId } });
    expect(parseToolResult<MutationResult>(first).success).toBe(true);

    const second = await client.callTool({ name: 'calories_delete_weekly_menu', arguments: { menuId } });
    expect(parseToolResult<MutationResult>(second).success).toBe(false);

    const menu = parseToolResult<GetMenuResult>(
      await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
    );
    expect(menu.menu).toBeNull();
    // The menu's unbought groceries leave the shopping list with it; the bought one stays until cleared
    expect((await groceries()).map(i => i.text)).toEqual([`${tag} chicken breast`]);

    menuId = '';
  });
});

interface ProfileSnapshot {
  profile: {
    goalMinCalories?: number;
    goalMaxCalories?: number;
    gymDays?: number[];
    gymDayCalorieBonus?: number;
  };
}

/**
 * plan_week's calorie warnings hold each day against its own range: a gym day's ceiling and floor
 * both rise by the bonus, so a well-planned training day must not be flagged for clearing the
 * base max, while a recovery day above it must be.
 *
 * Sets explicit min/max overrides (so the targets don't depend on TDEE) and a known gym schedule,
 * then restores the profile's previous values.
 */
describe('calories — plan_week warnings follow each day’s range', () => {
  let client: McpClient;
  let saved: ProfileSnapshot['profile'] = {};
  const weekStart = '2099-01-19';
  const tag = `[e2e:${Date.now().toString(36)}]`;

  beforeAll(async () => {
    const { baseUrl } = getE2eEnv();
    const token = await generateToken();
    client = await createMcpClient(baseUrl, '/calories/mcp', token);
    saved = parseToolResult<ProfileSnapshot>(
      await client.callTool({ name: 'calories_get_profile', arguments: {} }),
    ).profile;
    await client.callTool({
      name: 'calories_update_profile',
      arguments: { goalMinCalories: 1500, goalMaxCalories: 2000, gymDays: [0], gymDayCalorieBonus: 400 },
    });
  });

  afterAll(async () => {
    try {
      const { menu } = parseToolResult<GetMenuResult>(
        await client.callTool({ name: 'calories_get_weekly_menu', arguments: { weekStart } }),
      );
      if (menu) await client.callTool({ name: 'calories_delete_weekly_menu', arguments: { menuId: menu.menuId } });
      await client.callTool({
        name: 'calories_update_profile',
        arguments: {
          goalMinCalories: saved.goalMinCalories ?? null,
          goalMaxCalories: saved.goalMaxCalories ?? null,
          gymDays: saved.gymDays ?? null,
          gymDayCalorieBonus: saved.gymDayCalorieBonus ?? null,
        },
      });
    } catch {
      // best-effort cleanup — never fail the run on it
    }
    await client.close();
  });

  it('warns about a recovery day over the base max, not a gym day inside its raised range', async () => {
    const data = parseToolResult<PlanWeekResult & { warnings: string[] | null }>(
      await client.callTool({
        name: 'calories_plan_week',
        arguments: {
          weekStart,
          meals: [
            // Monday is a gym day: 1,900–2,400, so 2,300 is on plan.
            { dayOfWeek: 0, mealType: 'lunch', description: `${tag} Gym day lunch`, kcal: 2300 },
            // Tuesday is a recovery day: 1,500–2,000, so 2,300 is over.
            { dayOfWeek: 1, mealType: 'lunch', description: `${tag} Rest day lunch`, kcal: 2300 },
            // Wednesday is a recovery day too: 1,200 is under its 1,500 minimum.
            { dayOfWeek: 2, mealType: 'lunch', description: `${tag} Light day lunch`, kcal: 1200 },
          ],
        },
      }),
    );

    expect(data.warnings).not.toBeNull();
    expect(data.warnings!.some(w => w.startsWith('Day 1:') && w.includes('2000 kcal'))).toBe(true);
    expect(data.warnings!.some(w => w.startsWith('Day 2:') && w.includes('below min target of 1500'))).toBe(true);
    expect(data.warnings!.some(w => w.startsWith('Day 0:'))).toBe(false);
    // The closing note names both directions, not just "exceed".
    expect(data.message).toContain('above');
    expect(data.message).toContain('below');
  });
});
