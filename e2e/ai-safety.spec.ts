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
