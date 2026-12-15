import { test, expect } from '@playwright/test';
import { JANUARY_2026, stubHolidayApi } from './fixtures';

test('AI background ignores legacy cache and renders reference text without external requests', async ({ page }) => {
  await stubHolidayApi(page);
  await page.addInitScript(() => {
    const legacyKey = "holiday-info-New Year's Day-US-en";
    localStorage.setItem(legacyKey, 'Stale legacy background');
    localStorage.setItem(`${legacyKey}-timestamp`, String(Date.now()));
  });
  let externalRequests = 0;
  await page.route('https://ai-content.invalid/**', route => {
    externalRequests++;
    return route.abort();
  });
  let aiCalls = 0;
  await page.route('**/api/holiday-info', route => {
    aiCalls++;
    return route.fulfill({ json: { background: [
      '## Cultural background',
      'A normal paragraph.',
      '[Reference text](https://ai-content.invalid/link)',
      '![Remote image](https://ai-content.invalid/pixel.png)',
      '<script>window.__aiUnsafe = true;</script>'
    ].join('\n\n') } });
  });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: /January 1, 2026, 1 holiday/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Stale legacy background')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Get Detailed Information' }).click();
  await expect(dialog.getByRole('heading', { name: 'Cultural background' })).toBeVisible();
  await expect(dialog.getByText('Reference text')).toBeVisible();
  await expect(dialog.locator('a[href*="ai-content.invalid"]')).toHaveCount(0);
  await expect(dialog.locator('img[src*="ai-content.invalid"]')).toHaveCount(0);
  await expect(dialog.locator('.prose script')).toHaveCount(0);
  expect(externalRequests).toBe(0);
  expect(aiCalls).toBe(1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /January 1, 2026, 1 holiday/ }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Cultural background' })).toBeVisible();
  expect(aiCalls).toBe(1);
});

test('mobile holiday detail recovers from AI unavailability without blocking the calendar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubHolidayApi(page);
  let aiCalls = 0;
  await page.route('**/api/holiday-info', route => {
    aiCalls++;
    return aiCalls === 1
      ? route.fulfill({ status: 503, headers: { 'Retry-After': '30' }, json: { error: 'Holiday background is temporarily unavailable.' } })
      : route.fulfill({ json: { background: '## Recovered background\n\nCultural context.' } });
  });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: /January 1, 2026, 1 holiday/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Get Detailed Information' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: "New Year's Day" })).toBeVisible();
  await dialog.getByRole('button', { name: 'Get Detailed Information' }).click();
  await expect(dialog.getByRole('heading', { name: 'Recovered background' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  expect(aiCalls).toBe(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /January 2026/ })).toBeVisible();
});

test('modal restores date- and region-specific backgrounds on open and after fetching', async ({ page }) => {
  await stubHolidayApi(page);
  const name = 'Example observance';
  const rows = ['2026-01-01', '2026-01-02', '2026-01-03'].map((date, index) => ({
    id: `example-${date}`, name, localName: name, date, country: 'United States', countryCode: 'US',
    type: 'public', scope: index === 0 ? 'public' : 'extended',
    global: index === 0, jurisdictions: index === 0 ? ['US'] : ['US/GA']
  }));
  await page.route('**/api/holidays?*', route => {
    const url = new URL(route.request().url());
    const year = Number(url.searchParams.get('year'));
    const scope = url.searchParams.get('scope') || 'all';
    const holidays = year === 2026 ? rows.filter(row => scope !== 'public' || row.scope === 'public') : [];
    return route.fulfill({ json: { year, scope, countries: { US: holidays }, qualityByCountry: { US: { status: 'complete' } } } });
  });
  await page.addInitScript(() => {
    for (const [country, date, text] of [
      ['US', '2026-01-01', 'National cached background'],
      ['US', '2026-01-02', 'Incorrect unqualified background'],
      ['US|US/GA', '2026-01-02', 'Georgia cached background']
    ]) {
      const key = `holiday-info-v4:${JSON.stringify(['Example observance', country, 'en', date])}`;
      localStorage.setItem(key, text);
      localStorage.setItem(`${key}-timestamp`, String(Date.now()));
    }
  });
  let calls = 0;
  const requestedDates: string[] = [];
  await page.route('**/api/holiday-info', route => {
    calls++;
    requestedDates.push(route.request().postDataJSON().date);
    return route.fulfill({ json: { background: 'Fresh Georgia background' } });
  });
  await page.goto(JANUARY_2026.replace('category=public', 'category=all'));
  const dialog = page.getByRole('dialog');
  const openDay = (day: number) => page.getByRole('button', { name: new RegExp(`January ${day}, 2026, 1 holiday`) }).click();
  await openDay(1);
  await expect(dialog.getByText('National cached background')).toBeVisible();
  await page.keyboard.press('Escape');
  await openDay(2);
  await expect(dialog.getByText('Georgia cached background')).toBeVisible();
  await expect(dialog.getByText('Incorrect unqualified background')).toHaveCount(0);
  await expect(dialog.getByText('National cached background')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await openDay(3);
  await dialog.getByRole('button', { name: 'Get Detailed Information' }).click();
  await expect(dialog.getByText('Fresh Georgia background')).toBeVisible();
  await page.keyboard.press('Escape');
  await openDay(3);
  await expect(dialog.getByText('Fresh Georgia background')).toBeVisible();
  expect(calls).toBe(1);
  expect(requestedDates).toEqual(['2026-01-03']);
});
