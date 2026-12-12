import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

// Keep every H4 regression independent of the AI service and the deployed Worker.
test.beforeEach(async ({ page }) => {
  await stubHolidayApi(page);
  await page.route('**/api/holiday-info', route => route.fulfill({ status: 503, json: { error: 'Unavailable in this test' } }));
});

test('mobile detail stays above the bottom navigation and closes by pointer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(JANUARY_2026);
  const day = page.getByRole('button', { name: /January 1, 2026, 1 holiday/ });
  const navigation = page.getByRole('navigation');
  const search = navigation.getByRole('button', { name: 'Search', exact: true });
  await expect(search).toBeVisible();
  await expect(navigation.getByRole('button', { name: 'Calendar', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await day.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: "New Year's Day" })).toBeVisible();
  // Check pointer hit-testing, not just CSS visibility. The former z-9990 nav
  // remained tappable above the z-50 backdrop and could open another dialog.
  const bounds = await search.boundingBox();
  expect(bounds).not.toBeNull();
  const blocked = await search.evaluate((button, point) => {
    const hit = document.elementFromPoint(point.x, point.y);
    return hit !== null && !button.contains(hit);
  }, { x: bounds!.x + bounds!.width / 2, y: bounds!.y + bounds!.height / 2 });
  expect(blocked).toBe(true);
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(dialog).toBeHidden();
  await expect(day).toBeFocused();
  await navigation.getByRole('button', { name: 'List', exact: true }).click();
  await expect(navigation.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('search remains within a short mobile viewport with many results and quality warnings', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 420 });
  await page.route('**/api/holidays?*', route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('year') !== '2026') return route.fallback();
    const codes = (url.searchParams.get('countries') || url.searchParams.get('country') || '').split(',');
    const rows = Array.from({ length: 12 }, (_, i) => ({
      ...US_HOLIDAYS[0], id: `h4-${i}`, name: `New Year ${i + 1}`, localName: `New Year ${i + 1}`
    }));
    return route.fulfill({ json: {
      countries: Object.fromEntries(codes.map(code => [code, rows.map(row => ({ ...row, countryCode: code }))])),
      qualityByCountry: Object.fromEntries(codes.map(code => [code, { status: 'partial' }]))
    } });
  });
  await page.goto(JANUARY_2026);
  const navigation = page.getByRole('navigation');
  for (const button of await navigation.getByRole('button').all()) {
    const size = await button.boundingBox();
    expect(size).not.toBeNull();
    expect(size!.height).toBeGreaterThanOrEqual(44);
    expect(size!.width).toBeGreaterThanOrEqual(44);
  }
  await navigation.getByRole('button', { name: 'Search', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Search Holidays' });
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  await dialog.getByRole('textbox').fill('New Year');
  await expect(dialog.getByRole('button', { name: /New Year 1\b/ })).toBeVisible();
  await expect(dialog.getByText('Some holiday data may be missing.')).toBeVisible();
  await expect(dialog.getByText('12 results')).toBeVisible();
  // The bottom hint and close button must remain in the viewport, while the
  // result region can scroll independently.
  await expect(dialog).toBeInViewport({ ratio: 0.99 });
  await expect(dialog.getByText('12 results')).toBeInViewport({ ratio: 0.99 });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('search shortcut does not stack a search dialog above holiday details', async ({ page }) => {
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: /January 1, 2026, 1 holiday/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: "New Year's Day" })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(dialog).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: 'Search Holidays' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: 'Search Holidays' })).toBeVisible();
});
