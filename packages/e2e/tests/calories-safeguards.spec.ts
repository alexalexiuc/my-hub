import { test, expect, type Page } from '@playwright/test';
import { dateToString, shiftDateStr, weekStartStr } from '@my-hub/shared/utils';
import { deleteFeatures, periodLabel } from './helpers';

/**
 * The guard rails added after the calories QA pass: input the API must refuse rather than store,
 * dialogs that behave like dialogs, phone pages that don't scroll sideways, and reports that open
 * on the period in progress.
 */

const today = dateToString(new Date());

async function status(page: Page, method: 'post' | 'put' | 'get', url: string, data?: unknown): Promise<number> {
  const res = await page.request[method](url, data === undefined ? undefined : { data });
  return res.status();
}

test.describe('Calories safeguards', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/calories');
    await deleteFeatures(page, ['meals', 'measurements', 'weekly_menus']);
  });

  test('the API refuses impossible input instead of storing it', async ({ page }) => {
    // ── 1. Measurements: a bad date or value never becomes the "latest" reading ──
    // One call like these once set every calorie target from a weight of −90 dated "garbage".
    await Promise.all(
      [
        { typeKey: 'weight', value: 80, date: 'garbage' },
        { typeKey: 'weight', value: -90, date: today },
        { typeKey: 'body_fat', value: 150, date: today },
        { typeKey: 'waist', value: 80, date: '2099-06-01' },
      ].map(async body =>
        expect(await status(page, 'post', '/api/calories/measurements', body), JSON.stringify(body)).toBe(400),
      ),
    );
    const { measurements } = await (await page.request.get('/api/calories/measurements')).json();
    expect(measurements).toEqual([]);

    // ── 2. Impossible dates are a 400, not a Postgres 500 ─────────────────────────
    expect(await status(page, 'get', '/api/calories/meals?date=2026-02-30')).toBe(400);
    expect(await status(page, 'get', '/api/calories/calendar?dateFrom=2026-13-01&dateTo=2026-12-31')).toBe(400);

    // ── 3. Meals: absurd numbers and future dates ────────────────────────────────
    const meal = { description: 'Safeguard meal', mealType: 'lunch', date: today };
    expect(await status(page, 'post', '/api/calories/meals', { ...meal, kcal: 3e9 })).toBe(400);
    expect(await status(page, 'post', '/api/calories/meals', { ...meal, date: '2099-01-01' })).toBe(400);
    expect(await status(page, 'post', '/api/calories/meals', { ...meal, kcal: 500 })).toBe(201);

    // ── 4. Profile: values its own form couldn't save back ───────────────────────
    expect(await status(page, 'put', '/api/calories/profile', { goalWeeklyRateKg: 2.5 })).toBe(400);
    expect(await status(page, 'put', '/api/calories/profile', { timezone: '+2' })).toBe(400);

    // ── 5. Weekly menu: Monday starts, and a week that has passed is read-only ───
    // A past week used to be saved with none of its meals, and reported as saved.
    // Two weeks back: this user has no timezone, so last week only counts as passed once it is over
    // everywhere, which on a Monday is not until 12:00 UTC.
    const pastMonday = shiftDateStr(weekStartStr(today), -14);
    const menuMeal = { dayOfWeek: 0, mealType: 'lunch', description: 'Soup' };
    expect(
      await status(page, 'post', '/api/calories/menu', { weekStart: shiftDateStr(pastMonday, 1), meals: [menuMeal] }),
    ).toBe(400);
    expect(await status(page, 'post', '/api/calories/menu', { weekStart: pastMonday, meals: [menuMeal] })).toBe(400);
    const { menus } = await (await page.request.get('/api/calories/menu')).json();
    expect(menus).toEqual([]);

    // ── 6. Report previews refuse a period that isn't one ────────────────────────
    expect(await status(page, 'get', '/api/calories/reports/weekly-preview?weekStart=garbage')).toBe(400);
    expect(await status(page, 'get', '/api/calories/reports/monthly-preview?monthStart=2026-11-15')).toBe(400);
  });

  test('dialogs are announced, close on Escape and hand focus back', async ({ page }) => {
    const addMeal = page
      .locator('[data-layout="desktop"]')
      .getByRole('button', { name: /add meal/i })
      .first();

    // ── 1. The meal form is a named modal dialog ──────────────────────────────────
    await addMeal.click();
    const dialog = page.getByRole('dialog', { name: 'Add Meal' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    // ── 2. Escape closes it on desktop, and focus returns to the button that opened it ──
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(addMeal).toBeFocused();
  });

  test('phone pages fit the screen instead of scrolling sideways', async ({ page }) => {
    await page.request.post('/api/calories/meals', {
      data: { description: 'Phone layout meal', mealType: 'lunch', date: today, kcal: 450 },
    });
    await page.setViewportSize({ width: 390, height: 844 });

    // Full-width cards used to bleed 28px into a 16px gutter, so every page panned by 24px.
    for (const path of [
      '/calories',
      '/calories/progress',
      '/calories/menu',
      '/calories/settings',
      '/calories/reports',
    ]) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() =>
        Math.max(
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ...[...document.querySelectorAll('.overflow-y-auto')].map(el => el.scrollWidth - el.clientWidth),
        ),
      );
      expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });

  test('the standalone report pages open on the period in progress', async ({ page }) => {
    await page.goto('/calories/reports/weekly');
    await expect(periodLabel(page)).toHaveText('This week');
    await expect(page.getByRole('button', { name: 'Next period' })).toBeDisabled();

    await page.goto('/calories/reports/monthly');
    await expect(periodLabel(page)).toHaveText('This month');
  });
});
