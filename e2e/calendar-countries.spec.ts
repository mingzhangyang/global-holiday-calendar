import { expect, test } from '@playwright/test';
import { JANUARY_2026, stubHolidayApi, US_HOLIDAYS } from './fixtures';

test('calendar distinguishes a grouped holiday and a single-country holiday with the same representative code', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await stubHolidayApi(page);
  const sharedHoliday = { ...US_HOLIDAYS[0], countryCodes: ['US', 'GB'] };
  const usOnlyHoliday = {
    ...US_HOLIDAYS[1],
    id: 'us-only-fixture',
    name: 'US-only fixture',
    localName: 'US-only fixture',
    date: sharedHoliday.date
  };
  await page.route('**/api/holidays?*', route => {
    const url = new URL(route.request().url());
    const year = Number(url.searchParams.get('year'));
    const codes = (url.searchParams.get('countries') || url.searchParams.get('country') || '').split(',');
    const countries = Object.fromEntries(codes.map(code => [
      code, code === 'US' && year === 2026 ? [sharedHoliday, usOnlyHoliday, ...US_HOLIDAYS.slice(1)] : []
    ]));
    return route.fulfill({ json: {
      year, scope: 'public', countries,
      qualityByCountry: Object.fromEntries(codes.map(code => [code, { status: 'complete' }])),
      total: Object.values(countries).flat().length
    } });
  });
  await page.goto(JANUARY_2026.replace('countries=US', 'countries=US,GB'));

  const sharedRow = page.locator('.day-event').filter({ hasText: sharedHoliday.name });
  const usOnlyRow = page.locator('.day-event').filter({ hasText: usOnlyHoliday.name });
  const ordinaryRow = page.locator('.day-event').filter({ hasText: US_HOLIDAYS[1].name });
  await expect(sharedRow).toBeVisible();
  await expect(sharedRow).toContainText('\u{1F310}');
  await expect(sharedRow).not.toContainText('\u{1F1FA}\u{1F1F8}');
  await expect(sharedRow).toHaveAttribute('title', "New Year's Day (United States, United Kingdom)");
  await expect(usOnlyRow).toBeVisible();
  await expect(usOnlyRow).toContainText('\u{1F1FA}\u{1F1F8}');
  await expect(ordinaryRow).toBeVisible();
  await expect(ordinaryRow).not.toContainText('\u{1F1FA}\u{1F1F8}');
  await expect(ordinaryRow).not.toContainText('\u{1F310}');
});
