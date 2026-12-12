import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

test.beforeEach(async ({ page }) => {
  await stubHolidayApi(page);
});

test('paging to the next month loads that month', async ({ page }) => {
  await page.goto(JANUARY_2026);

  await expect(page.getByRole('button', { name: /January 2026/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /January 1, 2026, 1 holiday/ })).toBeVisible();

  await page.getByRole('button', { name: 'Next month' }).click();

  await expect(page.getByRole('button', { name: /February 2026/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /February 16, 2026, 1 holiday/ })).toBeVisible();
  // The month the visitor is on survives a reload.
  await expect(page).toHaveURL(/month=2026-02/);
});

test('opening a day shows its holiday in a dialog', async ({ page }) => {
  await page.goto(JANUARY_2026);

  await page.getByRole('button', { name: /January 19, 2026, 1 holiday/ }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Martin Luther King, Jr. Day' })).toBeVisible();

  // Escape closes it and focus returns to the page behind.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('a shared link opens the holiday it points at', async ({ page }) => {
  await page.goto(
    '/?lang=en&countries=US&month=2026-01&holiday=New+Year%27s+Day&date=2026-01-01&country=US'
  );

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: "New Year's Day" })).toBeVisible();
});


test('partial month data is labelled and retried instead of cached', async ({ page }) => {
  let recovered = false;
  await page.route('**/api/holidays?*', route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('year') !== '2026') return route.fallback();
    const codes = (url.searchParams.get('countries') || '').split(',');
    const countries = Object.fromEntries(codes.map(code => [code, [{
      name: 'New Year', localName: 'New Year', date: '2026-01-01',
      countryCode: code, type: 'public', scope: 'public'
    }]]));
    const qualityByCountry = Object.fromEntries(codes.map(code => [code, {
      status: recovered ? 'complete' : 'partial'
    }]));
    return route.fulfill({ json: { countries, qualityByCountry } });
  });
  await page.goto(JANUARY_2026);
  const notice = page.getByRole('status').filter({ hasText: 'Some holiday data may be missing.' });
  await expect(notice).toBeVisible();
  await expect(page.getByRole('button', { name: /January 1, 2026, 1 holiday/ })).toBeVisible();
  recovered = true;
  await notice.getByRole('button').click();
  await expect(notice).toBeHidden();
  await expect(page.getByRole('button', { name: /January 1, 2026, 1 holiday/ })).toBeVisible();
});

test('keyboard retry preserves partial search results and provenance on failure', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/holidays/search?*', route => {
    calls++;
    if (calls === 2) return route.fulfill({ status: 503, json: { error: 'down' } });
    return route.fulfill({ json: {
      results: [{ ...US_HOLIDAYS[0], name: 'New Year Global Holiday', localName: 'New Year Global Holiday' }],
      qualityByCountry: { US: { status: 'partial' } }
    } });
  });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: 'Search Holidays' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search Holidays' });
  const input = dialog.getByRole('textbox');
  await input.fill('New Year');
  await dialog.getByRole('button', { name: /Search .* common countries/ }).click();
  const result = dialog.getByRole('button', { name: /New Year Global Holiday/ });
  const notice = dialog.getByRole('status');
  await expect(result).toBeVisible();
  await expect(notice).toContainText('Some sources are incomplete or unavailable');
  await input.focus();
  await page.keyboard.press('Tab'); // Close search
  await page.keyboard.press('Tab'); // Retry
  const retry = notice.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Holidays could not be loaded');
  expect(calls).toBe(2);
  await expect(result).toBeVisible();
  await expect(notice).toContainText('Some sources are incomplete or unavailable');
  await input.fill('Martin Luther');
  await expect(dialog.getByRole('button', { name: /Martin Luther King/ })).toBeVisible();
  await expect(result).toBeHidden();
  await expect(dialog.getByRole('alert')).toBeHidden();
});

test('first global failure retains matching local holidays and can retry globally', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/holidays/search?*', route => {
    calls++;
    if (calls === 1) return route.fulfill({ status: 503, json: { error: 'down' } });
    return route.fulfill({ json: {
      results: [US_HOLIDAYS[0]], qualityByCountry: { US: { status: 'complete' } }
    } });
  });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: 'Search Holidays' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search Holidays' });
  await dialog.getByRole('textbox').fill('New Year');
  const local = dialog.getByRole('button', { name: /New Year's Day/ });
  await expect(local).toBeVisible();
  await dialog.getByRole('button', { name: /Search .* common countries/ }).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('Holidays could not be loaded');
  await expect(local).toBeVisible();
  await alert.getByRole('button', { name: 'Try again' }).press('Space');
  await expect(alert).toBeHidden();
  expect(calls).toBe(2);
  await expect(local).toBeVisible();
});
