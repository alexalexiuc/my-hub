import { test, expect } from '@playwright/test';
import { deleteFeatures } from './helpers';

/**
 * The Lists page as a phone checklist: create a list, add items, watch one for deals, check off, clear checked, remove, a second list,
 * settings (rename, a share that fails with a readable message, delete).
 */
test.describe('Lists page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/lists');
    await deleteFeatures(page, ['shopping_lists']);
    await page.reload();
    await page.waitForLoadState('networkidle');
  });

  test.afterEach(async ({ page }) => {
    await deleteFeatures(page, ['shopping_lists']);
  });

  test('create a list, check items off and manage it', async ({ page }) => {
    const stamp = Date.now().toString(36);
    const groceries = `Groceries ${stamp}`;
    const chores = `Home jobs ${stamp}`;

    // ── 1. Empty state → create the first list ───────────────────────────────
    await expect(page.getByText(/No lists yet/)).toBeVisible();
    await page.getByRole('button', { name: '+ New list' }).click();
    const modal = page.locator('.modal-card');
    await modal.getByPlaceholder('e.g. Pharmacy').fill(groceries);
    await modal.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('tab', { name: groceries })).toHaveAttribute('aria-selected', 'true');
    // The first list becomes the default
    await expect(page.getByText(/^Default ·/)).toBeVisible();

    // ── 2. Add items ─────────────────────────────────────────────────────────
    await page.getByLabel('Item', { exact: true }).fill('Milk');
    await page.getByLabel('Quantity').fill('2 L');
    await page.getByRole('button', { name: 'Add item' }).click();
    await expect(page.getByText('Milk', { exact: true })).toBeVisible();
    await expect(page.getByText('2 L', { exact: true })).toBeVisible();
    await page.getByLabel('Item', { exact: true }).fill('Bread');
    await page.getByRole('button', { name: 'Add item' }).click();
    await expect(page.getByText('Bread', { exact: true })).toBeVisible();

    // ── 2b. Deal alerts: watch Milk with catalogue words ─────────────────────
    await page.getByRole('button', { name: 'Deal alerts for Milk' }).click();
    await modal.getByPlaceholder('e.g. cârnați, crenvurști, salam').fill('lapte, lapte UHT');
    await modal.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Deal alerts for Milk' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Deal alerts for Bread' })).toHaveAttribute('aria-pressed', 'false');

    // ── 3. Check off → it moves under "Checked"; clear checked ───────────────
    // A checked item moves under the collapsed "Checked", so click (check() would re-read the next box).
    await page.getByRole('checkbox').first().click();
    await expect(page.getByText('Checked (1)')).toBeVisible();
    await page.getByRole('button', { name: 'Clear checked' }).click();
    await expect(page.getByText(/Checked \(/)).toHaveCount(0);

    // ── 4. Remove the last item → empty list ─────────────────────────────────
    const remaining = (await page.getByText('Milk', { exact: true }).count()) ? 'Milk' : 'Bread';
    await page.getByRole('button', { name: `Remove ${remaining}` }).click();
    await expect(page.getByText('Nothing on this list yet.')).toBeVisible();

    // ── 5. A second list, a tasks list ──────────────────────────────────────
    await page.getByRole('button', { name: '+ New list' }).click();
    await modal.getByPlaceholder('e.g. Pharmacy').fill(chores);
    await modal.getByRole('combobox').selectOption('tasks');
    await modal.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('tab', { name: chores })).toHaveAttribute('aria-selected', 'true');
    // Task lists have no product groups to choose from
    await expect(page.getByLabel('Product group')).toHaveCount(0);

    // ── 6. Settings: rename, a failed share, delete ──────────────────────────
    await page.getByRole('button', { name: 'List settings' }).click();
    const nameInput = modal.getByRole('textbox').first();
    await nameInput.fill(`${chores} 2`);
    await modal.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('tab', { name: `${chores} 2` })).toBeVisible();

    await modal.getByLabel('Share with email').fill(`nobody-${stamp}@example.com`);
    await modal.getByRole('button', { name: 'Share' }).click();
    await expect(modal.getByRole('alert')).toContainText('has no my-hub account');

    await modal.getByRole('button', { name: 'Delete list' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('tab', { name: `${chores} 2` })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: groceries })).toHaveAttribute('aria-selected', 'true');
  });
});
