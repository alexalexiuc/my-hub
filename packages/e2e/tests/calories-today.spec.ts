import { test, expect, type Page } from '@playwright/test';
import { dateToString, shiftDateStr } from '@my-hub/shared/utils';
import { deleteFeatures } from './helpers';

function uniqueMeal(prefix: string) {
  return `${prefix} ${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

/** Opens the Add Meal modal from the desktop sidebar button. */
async function openAddMealModal(page: Page) {
  await page
    .locator('[data-layout="desktop"]')
    .getByRole('button', { name: /add meal/i })
    .click();
  // Modal is open when the description input is visible
  await expect(page.getByLabel(/description/i)).toBeVisible();
}

/** Fills and submits the meal modal form. */
async function submitMealModal(page: Page, opts: { description: string; calories: number; mealType?: string }) {
  await page.getByLabel(/description/i).fill(opts.description);
  await page.getByLabel(/calories \(kcal\)/i).fill(String(opts.calories));
  if (opts.mealType) {
    await page.getByRole('button', { name: new RegExp(`^${opts.mealType}$`, 'i') }).click();
  }
  await page.getByRole('button', { name: /^add$/i }).click();
  // After adding, wait for the modal to close (description input to disappear) before proceeding with assertions
  await expect(page.getByLabel(/description/i)).not.toBeVisible({ timeout: 5_000 });
}

test.describe('Calories — Today page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/calories');
    await page.waitForLoadState('networkidle');
    await deleteFeatures(page, ['meals']);
    await page.reload();
    await page.waitForLoadState('networkidle');
  });

  test('layout: sidebar nav buttons and breadcrumb are visible on desktop', async ({ page }) => {
    const desktop = page.locator('[data-layout="desktop"]');

    await expect(desktop.getByRole('button', { name: /today/i })).toBeVisible();
    await expect(desktop.getByRole('button', { name: /progress/i })).toBeVisible();
    await expect(desktop.getByRole('button', { name: /reports/i })).toBeVisible();
    await expect(desktop.getByRole('button', { name: /settings/i })).toBeVisible();
    await expect(desktop.getByRole('button', { name: /add meal/i })).toBeVisible();

    // Breadcrumb links
    await expect(page.getByRole('link', { name: /calories/i }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /hub/i })).toBeVisible();
  });

  test('shows empty-state message when no meals are logged', async ({ page }) => {
    await expect(page.getByText(/no meals logged/i)).toBeVisible();
  });

  /**
   * Re-logging something already eaten is one tap: the modal offers recent meals, and picking one
   * fills the dish and the macros it carried last time.
   *
   * The history is seeded over the API rather than through the add-meal modal. What is under test
   * is the suggestion row, and driving the UI to create its input would make this fail for
   * reasons that have nothing to do with it.
   */
  test('a recent meal fills the form in one tap', async ({ page }) => {
    const previous = uniqueMeal('Roast chicken');
    await page.request.post('/api/calories/meals', {
      data: { description: previous, mealType: 'lunch', kcal: 425, protein: 38, carbs: 22, fat: 19 },
    });
    await page.reload();
    await page.waitForLoadState('networkidle');

    await openAddMealModal(page);

    // The chip carries the dish and its calorie count, so match on the description alone —
    // anchored, since the chip's favourite star is labelled "Pin <dish> to favourites".
    const suggestion = page.getByRole('button', { name: new RegExp(`^${previous}`) });
    await expect(suggestion).toBeVisible();
    await suggestion.click();

    await expect(page.getByLabel(/description/i)).toHaveValue(previous);
    await expect(page.getByLabel(/calories \(kcal\)/i)).toHaveValue('425');
    await expect(page.getByLabel(/protein/i)).toHaveValue('38');
    await expect(page.getByLabel(/carbs/i)).toHaveValue('22');
    await expect(page.getByLabel(/fat/i)).toHaveValue('19');
  });

  /** Editing an existing meal must not offer a row of other dishes to overwrite it with. */
  test('the suggestion row is offered when adding, never when editing', async ({ page }) => {
    const existing = uniqueMeal('Steak');
    await page.request.post('/api/calories/meals', {
      data: { description: existing, mealType: 'dinner', kcal: 600 },
    });
    await page.reload();
    await page.waitForLoadState('networkidle');

    await openAddMealModal(page);
    await expect(page.getByText(/log again/i)).toBeVisible();
    await page.getByRole('button', { name: /^cancel$/i }).click();

    const row = page.locator('[data-layout="desktop"]').getByText(existing).locator('xpath=ancestor::div[1]');
    await row.hover();
    await page.locator('[data-layout="desktop"]').getByRole('button', { name: 'Edit meal' }).first().click();
    await expect(page.getByLabel(/description/i)).toHaveValue(existing);
    await expect(page.getByText(/log again/i)).toBeHidden();
  });

  /**
   * Full meal lifecycle: add → verify → edit → verify update → delete → verify gone.
   * Edit and delete buttons are hover-revealed on desktop rows.
   * Meals render in both mobile and desktop DOM — scope assertions to [data-layout="desktop"].
   */
  test('full meal lifecycle: add via sidebar modal, edit, delete', async ({ page }) => {
    const original = uniqueMeal('Grilled chicken');
    const updated = uniqueMeal('Salmon with quinoa');

    // ── 1. Add meal via sidebar ────────────────────────────────────────────────
    await openAddMealModal(page);
    await submitMealModal(page, { description: original, calories: 450, mealType: 'Lunch' });
    await expect(page.locator('[data-layout="desktop"]').getByText(original)).toBeVisible({ timeout: 8_000 });
    await expect(page.locator('[data-layout="desktop"]').getByText('450 kcal')).toBeVisible();

    // ── 2. Meal is grouped under Lunch ────────────────────────────────────────
    await expect(page.getByText(/^lunch$/i)).toBeVisible();

    // ── 3. Edit meal ──────────────────────────────────────────────────────────
    const desktopRow = page.locator('[data-layout="desktop"]').filter({ hasText: original }).first();
    await desktopRow.hover();
    await desktopRow.getByRole('button', { name: /edit meal/i }).click();
    // Modal open: description pre-filled with original value
    await expect(page.getByLabel(/description/i)).toHaveValue(original, { timeout: 5_000 });

    await page.getByLabel(/description/i).fill(updated);
    await page.getByLabel(/calories \(kcal\)/i).fill('520');
    await page.getByRole('button', { name: /^save$/i }).click();

    await expect(page.locator('[data-layout="desktop"]').getByText(updated)).toBeVisible({ timeout: 8_000 });
    await expect(page.locator('[data-layout="desktop"]').getByText(original)).not.toBeVisible();
    await expect(page.locator('[data-layout="desktop"]').getByText('520 kcal')).toBeVisible();

    // ── 4. Clear the calorie count ────────────────────────────────────────────
    // Emptying a field has to remove the value, not leave the old one in place: the save used to
    // report success while silently keeping 520, because a blank field was sent as "unchanged".
    const editedRow = page.locator('[data-layout="desktop"]').filter({ hasText: updated }).first();
    await editedRow.hover();
    await editedRow.getByRole('button', { name: /edit meal/i }).click();
    await expect(page.getByLabel(/calories \(kcal\)/i)).toHaveValue('520', { timeout: 5_000 });

    await page.getByLabel(/calories \(kcal\)/i).fill('');
    await page.getByRole('button', { name: /^save$/i }).click();

    await expect(page.getByLabel(/description/i)).not.toBeVisible({ timeout: 5_000 });
    await expect(page.locator('[data-layout="desktop"]').getByText(updated)).toBeVisible();
    await expect(page.locator('[data-layout="desktop"]').getByText('520 kcal')).not.toBeVisible();

    // ── 5. Delete meal ────────────────────────────────────────────────────────
    const updatedRow = page.locator('[data-layout="desktop"]').filter({ hasText: updated }).first();
    await updatedRow.hover();
    await updatedRow.getByRole('button', { name: /delete meal/i }).click();

    await expect(
      page
        .locator('[data-layout="desktop"]')
        .getByText(/delete meal/i)
        .first(),
    ).toBeVisible();
    await page.getByRole('button', { name: /^delete$/i }).click();

    await expect(page.locator('[data-layout="desktop"]').getByText(updated)).not.toBeVisible({ timeout: 8_000 });
    await expect(page.getByText(/no meals logged/i)).toBeVisible();
  });

  test('adds meal with macros and shows them in the desktop row', async ({ page }) => {
    const name = uniqueMeal('Protein shake');

    await openAddMealModal(page);
    await page.getByLabel(/description/i).fill(name);
    await page.getByLabel(/calories \(kcal\)/i).fill('300');
    await page.getByLabel(/protein \(g\)/i).fill('40');
    await page.getByLabel(/carbs \(g\)/i).fill('20');
    await page.getByLabel(/fat \(g\)/i).fill('5');
    await page.getByRole('button', { name: /^add$/i }).click();

    const desktopRow = page.locator('[data-layout="desktop"]').filter({ hasText: name }).first();
    await expect(desktopRow).toBeVisible({ timeout: 8_000 });
    await expect(desktopRow.getByText(/P 40g/)).toBeVisible();
    await expect(desktopRow.getByText(/C 20g/)).toBeVisible();
    await expect(desktopRow.getByText(/F 5g/)).toBeVisible();
  });

  /**
   * Separate from the lifecycle flow: this one deliberately never creates a meal until the last
   * step, and its whole point is the state where the form refuses to submit.
   */
  test('rejects invalid input with a visible reason, then saves once corrected', async ({ page }) => {
    const name = uniqueMeal('Validated meal');

    // ── 1. Empty description and a negative calorie count are both refused ─────
    await openAddMealModal(page);
    await page.getByLabel(/calories \(kcal\)/i).fill('-500');
    await page.getByRole('button', { name: /^add$/i }).click();

    // The modal stays open and says why — it used to reject silently, leaving the user pressing
    // a button that appeared to do nothing.
    await expect(page.getByText(/description is required/i)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText(/calories must be a positive number/i)).toBeVisible();
    await expect(page.getByLabel(/description/i)).toBeVisible();

    // ── 2. Correcting both clears the errors and saves ────────────────────────
    await page.getByLabel(/description/i).fill(name);
    await page.getByLabel(/calories \(kcal\)/i).fill('420');
    await page.getByRole('button', { name: /^add$/i }).click();

    await expect(page.getByLabel(/description/i)).not.toBeVisible({ timeout: 5_000 });
    await expect(page.locator('[data-layout="desktop"]').getByText(name)).toBeVisible({ timeout: 8_000 });
    await expect(page.locator('[data-layout="desktop"]').getByText('420 kcal')).toBeVisible();
  });

  test('multiple meals show a totals row with summed calories', async ({ page }) => {
    const meal1 = uniqueMeal('Breakfast oats');
    const meal2 = uniqueMeal('Afternoon snack');

    await openAddMealModal(page);
    await submitMealModal(page, { description: meal1, calories: 350, mealType: 'Breakfast' });
    await expect(page.locator('[data-layout="desktop"]').getByText(meal1)).toBeVisible({ timeout: 8_000 });

    await openAddMealModal(page);
    await submitMealModal(page, { description: meal2, calories: 200, mealType: 'Snack' });
    await expect(page.locator('[data-layout="desktop"]').getByText(meal2)).toBeVisible({ timeout: 8_000 });

    await expect(page.getByText('Total')).toBeVisible();
    await expect(page.getByText('550 kcal')).toBeVisible();
  });

  test('copies yesterday onto an empty day in one go, and only onto an empty day', async ({ page }) => {
    const name = uniqueMeal('Black coffee');
    // The local day, as the page computes it — not UTC, which differs around midnight.
    const today = dateToString(new Date());
    const yesterday = shiftDateStr(today, -1);
    // Zero macros: the row used to print a stray "0" for them.
    await page.request.post('/api/calories/meals', {
      data: { description: name, mealType: 'breakfast', date: yesterday, kcal: 5, protein: 0, carbs: 0, fat: 0 },
    });

    await page.getByRole('button', { name: /copy meals from yesterday/i }).click();
    const row = page.locator('[data-layout="desktop"]').filter({ hasText: name });
    await expect(row).toBeVisible({ timeout: 8_000 });
    await expect(row).toHaveText(`${name}5 kcal`);

    // The day has meals now: a second copy is refused instead of doubling it up.
    const again = await page.request.post('/api/calories/meals/copy', {
      data: { fromDate: yesterday, toDate: today, onlyIfEmpty: true },
    });
    expect(again.status()).toBe(400);
    const { meals } = await (await page.request.get('/api/calories/meals', { params: { date: today } })).json();
    expect(meals).toHaveLength(1);
  });

  test('left open past midnight, moves on to the new day when you come back', async ({ page }) => {
    // Played one day back — the page opens at 23:59 yesterday and the new day is today — because
    // the meals API refuses a meal dated in the future, which a 'tomorrow' fixture would be.
    const today = dateToString(new Date());
    const yesterday = shiftDateStr(today, -1);
    const name = uniqueMeal('First thing in the new day');
    await page.request.post('/api/calories/meals', {
      data: { description: name, mealType: 'breakfast', date: today, kcal: 300 },
    });

    // ── 1. Open the page a minute before midnight: that day, with nothing logged ──
    await page.clock.install({ time: new Date(`${yesterday}T23:59:00`) });
    await page.goto('/calories');
    await expect(page.getByText(/no meals logged today/i)).toBeVisible();
    await expect(page.locator('[data-layout="desktop"]').getByText(name)).toHaveCount(0);

    // ── 2. Two minutes later the user comes back: the page shows the new day ──
    await page.clock.fastForward('02:00');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('[data-layout="desktop"]').getByText(name)).toBeVisible({ timeout: 8_000 });
  });
});
