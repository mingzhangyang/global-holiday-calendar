import { test, expect } from '@playwright/test';
import { JANUARY_2026, stubHolidayApi } from './fixtures';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await stubHolidayApi(page);
});

test('desktop consolidates preferences in one disclosure and preserves them across reloads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(JANUARY_2026);
  const banner = page.getByRole('banner');
  const settings = banner.getByRole('button', { name: 'Settings', exact: true });
  const panel = page.locator('#settings-panel');
  const search = banner.getByRole('button', { name: 'Search Holidays', exact: true });
  await expect(settings).toBeVisible();
  await expect(search).toBeVisible();
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  for (const name of ['Calendar View', 'List View', 'Theme', 'Language', 'About']) {
    await expect(banner.getByRole('button', { name, exact: true })).toHaveCount(0);
  }

  await settings.click();
  await expect(panel).toBeVisible();
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  const view = panel.getByRole('group', { name: 'View', exact: true });
  const theme = panel.getByRole('group', { name: 'Theme', exact: true });
  const language = panel.getByRole('group', { name: 'Language', exact: true });
  await expect(view.getByRole('button', { name: 'Calendar View' })).toHaveAttribute('aria-pressed', 'true');
  await view.getByRole('button', { name: 'List View' }).click();
  await expect(view.getByRole('button', { name: 'List View' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('list');

  await theme.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await theme.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await theme.getByRole('button', { name: 'System', exact: true }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await theme.getByRole('button', { name: 'Dark', exact: true }).click();
  await theme.getByRole('checkbox', { name: 'Classic world postcard' }).check();
  await expect(page.locator('.app-shell')).toHaveClass(/classic-postcard/);

  await expect(language.getByRole('button')).toHaveCount(8);
  await expect(language.getByRole('button', { name: 'English', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await language.getByRole('button', { name: '简体中文', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  const localizedSettings = banner.getByRole('button', { name: '设置', exact: true });
  await expect(localizedSettings).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByRole('button', { name: '简体中文', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('lang')).toBe('zh-CN');
  await expect.poll(() => page.evaluate(() => ({
    theme: localStorage.getItem('app-theme'),
    postcard: localStorage.getItem('calendar-postcard'),
    language: localStorage.getItem('preferred-language')
  }))).toEqual({ theme: 'dark', postcard: 'classic', language: 'zh-CN' });

  await page.reload();
  await expect(localizedSettings).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.app-shell')).toHaveClass(/classic-postcard/);
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('list');
  await localizedSettings.click();
  await expect(panel.getByRole('button', { name: '简体中文', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('keyboard, outside focus and search shortcut dismiss settings correctly', async ({ page }) => {
  await page.goto(JANUARY_2026);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  const panel = page.locator('#settings-panel');
  const search = page.getByRole('button', { name: 'Search Holidays', exact: true });
  await settings.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Calendar View', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(settings).toBeFocused();

  await settings.click();
  await panel.getByRole('button', { name: 'About', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(panel).toHaveCount(0);
  await expect(settings).toHaveAttribute('aria-expanded', 'false');

  await settings.click();
  // A pointer outside the disclosure closes it without opening another UI.
  await page.locator('header h1').click();
  await expect(panel).toHaveCount(0);

  await settings.click();
  await panel.getByRole('button', { name: 'Dark', exact: true }).focus();
  await page.keyboard.press('Control+k');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Search Holidays' }).getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
});

test('short desktop panel scrolls and does not reopen after a mobile round trip', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 360 });
  await page.goto(JANUARY_2026);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  const panel = page.locator('#settings-panel');
  await settings.click();
  await expect(panel).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => panel.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  const about = panel.getByRole('button', { name: 'About', exact: true });
  await about.scrollIntoViewIfNeeded();
  await expect(about).toBeInViewport({ ratio: 0.99 });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toHaveCount(0);
  await settings.click();
  await expect(panel.getByRole('group', { name: 'View', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('group', { name: 'Theme', exact: true })).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Language', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'About', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Dark', exact: true }).focus();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(settings).toBeFocused();
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toHaveCount(0);
});

for (const width of [320, 390, 768, 1023]) {
  test(`compact navigation has no duplicate actions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 420 : 844 });
    await page.goto(JANUARY_2026);
    const banner = page.getByRole('banner');
    const gear = banner.getByRole('button', { name: 'Settings', exact: true });
    const panel = page.locator('#settings-panel');
    const dock = page.getByRole('navigation', { name: 'Calendar', exact: true });
    await expect(gear).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Search Holidays', exact: true })).toHaveCount(0);
    await expect(dock).toBeVisible();
    await expect(dock.getByRole('button')).toHaveCount(4);
    for (const name of ['Calendar', 'List', 'Search', 'Today']) {
      await expect(dock.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await gear.click();
    await expect(panel).toBeInViewport({ ratio: 0.99 });
    await expect(panel.getByRole('group', { name: 'View', exact: true })).toHaveCount(0);
    const theme = panel.getByRole('group', { name: 'Theme', exact: true });
    const language = panel.getByRole('group', { name: 'Language', exact: true });
    await expect(theme.getByRole('button')).toHaveCount(3);
    await expect(language.getByRole('button')).toHaveCount(8);
    await expect(panel.getByRole('checkbox', { name: 'Classic world postcard' })).toBeVisible();
    for (const button of [gear, ...await theme.getByRole('button').all(), ...await language.getByRole('button').all()]) {
      const size = await button.boundingBox();
      expect(size).not.toBeNull();
      expect(size!.height).toBeGreaterThanOrEqual(44);
      expect(size!.width).toBeGreaterThanOrEqual(44);
    }
    await expect.poll(() => page.evaluate(() => {
      const panel = document.querySelector('#settings-panel')!;
      const dock = document.querySelector('nav.fixed')!;
      return panel.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top;
    })).toBe(true);
    const about = panel.getByRole('button', { name: 'About', exact: true });
    await about.scrollIntoViewIfNeeded();
    await expect(about).toBeInViewport({ ratio: 0.99 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // The dock is never blocked by the disclosure.
    await dock.getByRole('button', { name: 'List', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect(dock.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('list');
    await dock.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('calendar');
    await dock.getByRole('button', { name: 'Today', exact: true }).click();
    const todayMonth = await page.evaluate(() => {
      const date = new Date();
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    });
    await expect.poll(() => new URL(page.url()).searchParams.get('month')).toBe(todayMonth);
  });
}

test('mobile preferences persist and the same settings control works on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(JANUARY_2026);
  const panel = page.locator('#settings-panel');
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  await gear.click();
  await panel.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await panel.getByRole('checkbox', { name: 'Classic world postcard' }).check();
  await panel.getByRole('button', { name: '简体中文', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  const localized = page.getByRole('button', { name: '设置', exact: true });
  await expect(localized).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(localized).toBeFocused();
  await page.reload();
  await expect(localized).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.app-shell')).toHaveClass(/classic-postcard/);
  await page.setViewportSize({ width: 1280, height: 800 });
  await localized.click();
  await expect(panel.getByRole('button', { name: '简体中文', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: '深色模式', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a language loading failure in a short mobile viewport leaves settings reachable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 420 });
  await page.route('**/assets/zh-CN-*.js', route => route.abort('failed'));
  await page.goto(JANUARY_2026);
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  const panel = page.locator('#settings-panel');
  await gear.click();
  await panel.getByRole('button', { name: '简体中文', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Could not load 简体中文' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(gear).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => page.evaluate(() => {
    const panel = document.querySelector('#settings-panel')!;
    const dock = document.querySelector('nav.fixed')!;
    return panel.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top;
  })).toBe(true);
  const about = panel.getByRole('button', { name: 'About', exact: true });
  await about.scrollIntoViewIfNeeded();
  await expect(about).toBeInViewport({ ratio: 0.99 });
  await panel.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Could not load 简体中文' })).toHaveCount(0);
  await expect(gear).toHaveAttribute('aria-expanded', 'true');
});
