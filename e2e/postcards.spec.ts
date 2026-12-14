import { expect, test } from '@playwright/test';
import { JANUARY_2026, stubHolidayApi } from './fixtures';

test.beforeEach(async ({ page }) => {
  await stubHolidayApi(page);
  await page.goto(JANUARY_2026);
});

test('each month has its own postcard and the artwork follows the month across views', async ({ page }) => {
  const artwork = page.locator('.postcard-art svg');
  const next = page.getByRole('button', { name: 'Next month' });
  const scenes = new Set<string>();
  for (let month = 1; month <= 12; month++) {
    await expect(artwork).toBeVisible();
    scenes.add(await artwork.innerHTML());
    if (month < 12) await next.click();
  }
  expect(scenes.size).toBe(12);
  const december = await artwork.innerHTML();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#desktop-settings-panel').getByRole('button', { name: 'List View' }).click();
  await page.keyboard.press('Escape');
  expect(await artwork.innerHTML()).toBe(december);
  await next.click();
  expect(await artwork.innerHTML()).toBe([...scenes][0]);
});

test('night artwork, reduced motion and the classic preference on a narrow screen', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  const art = page.locator('.postcard-art');
  await expect(art.locator('.moonlight')).toBeVisible();
  await expect(art.locator('.sunlight')).toBeHidden();
  expect(await art.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Classic world postcard' }).check();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  await expect(art).toBeVisible();
  await expect(art.locator('svg')).toBeHidden();
  expect(await art.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toContain('horizon.svg');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
