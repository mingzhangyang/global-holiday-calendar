import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

for (const scenario of [
  { view: 'calendar', releaseWhileOpen: true },
  { view: 'list', releaseWhileOpen: true },
  { view: 'calendar', releaseWhileOpen: false }
]) {
  test(`${scenario.view} month picker supersedes shared lookup ${scenario.releaseWhileOpen ? 'while open' : 'after closing'}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await stubHolidayApi(page);
    let requested = false;
    let release!: () => void;
    const deferred = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/holidays?*', async route => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('scope') !== 'all' || params.get('year') !== '2026' || params.get('countries') !== 'US') {
        return route.fallback();
      }
      requested = true;
      await deferred;
      await route.fulfill({ json: {
        year: 2026, scope: 'all', countries: { US: US_HOLIDAYS },
        qualityByCountry: { US: { status: 'complete' } }, total: US_HOLIDAYS.length
      } });
    });

    try {
      const shared = new URLSearchParams({ holiday: US_HOLIDAYS[2].name, date: US_HOLIDAYS[2].date, country: 'US' });
      await page.goto(`${JANUARY_2026.replace('view=calendar', `view=${scenario.view}`)}&${shared}`);
      await expect.poll(() => requested).toBe(true);
      const trigger = page.getByRole('button', { name: 'January 2026', exact: true });
      const beforeOverflow = await page.evaluate(() => document.body.style.overflow);
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: 'Change month and year' });
      await expect(dialog).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
      const closePicker = async () => {
        if (scenario.view === 'list') await page.keyboard.press('Escape');
        else await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();
        await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe(beforeOverflow);
      };
      if (!scenario.releaseWhileOpen) await closePicker();

      release();
      // The all-scope cache is populated only after the delayed response is
      // consumed; the regular public-month requests cannot satisfy this check.
      await expect.poll(() => page.evaluate(() => localStorage.getItem('holiday-cache-v9:2026:US:all:full') !== null)).toBe(true);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect.poll(() => new URL(page.url()).searchParams.get('month')).toBe('2026-01');
      await expect(page.locator('[role="dialog"]')).toHaveCount(0);
      if (scenario.releaseWhileOpen) {
        await expect(dialog).toBeVisible();
        expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
        await closePicker();
      }
      await expect(trigger).toBeFocused();
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe(beforeOverflow);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.mouse.move(10, 250);
      await page.mouse.wheel(0, 500);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    } finally {
      release();
    }
  });
}
