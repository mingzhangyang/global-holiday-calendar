import { test, expect } from '@playwright/test';
import { JANUARY_2026, stubHolidayApi } from './fixtures';

test('built homepage has crawlable annual links that remain visible after the app renders', async ({ page }) => {
  const raw = await page.request.get('/');
  expect(raw.ok()).toBeTruthy();
  const html = await raw.text();
  const annualLinks = [...html.matchAll(/href="(\/(?:us|gb|fr|jp|cn)\/\d{4})"/g)].map(match => match[1]);
  // Build-time and test-time clocks can straddle a year boundary; check the
  // actual built cohort rather than requiring one exact wall-clock year.
  test.skip(new Date().getUTCFullYear() > 2035, 'Dataset coverage has ended');
  expect([5, 10]).toContain(annualLinks.length);
  expect(new Set(annualLinks).size).toBe(annualLinks.length);
  await stubHolidayApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(JANUARY_2026);
  const discovery = page.getByRole('navigation', { name: 'Annual holiday calendars (English)' });
  await expect(discovery).toHaveCount(1);
  await expect(discovery.getByRole('link')).toHaveCount(annualLinks.length + 1);
  await expect(discovery.locator('a[href="/calendars"]')).toBeVisible();
  expect(html).toContain('href="/calendars"');
  for (const path of annualLinks) await expect(discovery.locator(`a[href="${path}"]`)).toBeVisible();
});

test('the eight interactive language entries keep the home canonical and are not indexable after JS', async ({ page }) => {
  test.setTimeout(90000);
  await stubHolidayApi(page);
  for (const language of ['en', 'de', 'es', 'fr', 'ja', 'ko', 'zh-CN', 'zh-TW']) {
    await page.goto(`/?lang=${language}&countries=US&month=2026-01&category=public`);
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://holidays.orangely.xyz/');
    await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);
  }
  await page.goto('/');
  await expect(page.locator('#root > *').first()).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://holidays.orangely.xyz/');
});
