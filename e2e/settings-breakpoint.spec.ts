import { chromium, test, expect } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JANUARY_2026, stubHolidayApi } from './fixtures';

test('settings dismisses and restores focus at the browser-font-relative breakpoint', async ({ baseURL, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses a Chromium profile preference');
  const profile = await mkdtemp(join(tmpdir(), 'holiday-settings-font-'));
  try {
    // Media-query rem units use the browser's initial font size, not a CSS
    // font-size override on html. Set the real preference before launching.
    const defaultProfile = join(profile, 'Default');
    await mkdir(defaultProfile);
    await writeFile(join(defaultProfile, 'Preferences'), JSON.stringify({
      webkit: { webprefs: { default_font_size: 20 } }
    }));
    const context = await chromium.launchPersistentContext(profile, {
      // The default headless shell does not reliably load Chrome's profile
      // preferences. Use full Chromium in headless mode instead.
      channel: 'chromium',
      headless: true,
      baseURL,
      viewport: { width: 1200, height: 800 }
    });
    try {
      const page = context.pages()[0] ?? await context.newPage();
      // Check the browser preference before any app CSS or assertions. A
      // misconfigured runner must fail here, not silently test at 16px.
      await page.goto('about:blank');
      await expect.poll(() => page.evaluate(() => ({
        fontSize: getComputedStyle(document.documentElement).fontSize,
        rem: matchMedia('(min-width: 64rem)').matches,
        px: matchMedia('(min-width: 1024px)').matches
      }))).toEqual({ fontSize: '20px', rem: false, px: true });
      await page.setViewportSize({ width: 1320, height: 800 });
      await stubHolidayApi(page);
      await page.goto(JANUARY_2026);
      const settings = page.getByRole('button', { name: 'Settings', exact: true });
      const panel = page.locator('#settings-panel');
      const dock = page.getByRole('navigation', { name: 'Calendar', exact: true });
      await expect(dock).toBeHidden();
      await settings.click();
      const list = panel.getByRole('button', { name: 'List View', exact: true });
      await list.focus();
      await expect(list).toBeFocused();

      // 64rem is now 1280px. Both widths still satisfy the old 1024px query.
      await page.setViewportSize({ width: 1200, height: 800 });
      await expect(dock).toBeVisible();
      await expect.poll(() => page.evaluate(() => ({
        rem: matchMedia('(min-width: 64rem)').matches,
        px: matchMedia('(min-width: 1024px)').matches
      }))).toEqual({ rem: false, px: true });
      await expect(panel).toHaveCount(0);
      await expect(settings).toHaveAttribute('aria-expanded', 'false');
      await expect(settings).toBeFocused();

      // The same listener must dismiss on the reverse transition too.
      await settings.click();
      const dark = panel.getByRole('button', { name: 'Dark', exact: true });
      await dark.focus();
      await expect(dark).toBeFocused();
      await page.setViewportSize({ width: 1320, height: 800 });
      await expect(dock).toBeHidden();
      await expect(panel).toHaveCount(0);
      await expect(settings).toHaveAttribute('aria-expanded', 'false');
      await expect(settings).toBeFocused();
    } finally {
      await context.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
