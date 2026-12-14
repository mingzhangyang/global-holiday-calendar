import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

test.beforeEach(async ({ page }) => {
  await stubHolidayApi(page);
  await page.route('**/api/holiday-info', route => route.fulfill({ status: 503, json: { error: 'Unavailable in this test' } }));
});

for (const mobile of [false, true]) {
  test(`About traps focus and restores its opener (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    await page.goto(JANUARY_2026);
    const opener = mobile ? page.getByRole('button', { name: 'Open navigation menu', exact: true }) : page.getByRole('button', { name: 'Settings', exact: true });
    await opener.focus();
    if (mobile) {
      await page.keyboard.press('Enter');
      await page.locator('#mobile-header-menu').getByRole('button', { name: 'About', exact: true }).click();
    } else {
      await page.keyboard.press('Enter');
      await page.locator('#desktop-settings-panel').getByRole('button', { name: 'About', exact: true }).focus();
      await page.keyboard.press('Enter');
    }
    const dialog = page.getByRole('dialog', { name: 'About Global Holiday Calendar' });
    const close = dialog.getByRole('button', { name: 'Close', exact: true });
    await expect(close.first()).toBeFocused();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    await page.keyboard.press('Shift+Tab');
    await expect(close.last()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close.first()).toBeFocused();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('');
  });
}

test('category radio keyboard selection follows focus, wraps and persists in URL', async ({ page }) => {
  await page.goto(JANUARY_2026);
  const group = page.getByRole('radiogroup', { name: 'Holiday category' });
  const publicRadio = group.getByRole('radio', { name: 'Public Holidays', exact: true });
  const all = group.getByRole('radio', { name: 'All Observances', exact: true });
  const solar = group.getByRole('radio', { name: 'Solar & Astronomical', exact: true });
  await expect(publicRadio).toHaveAttribute('tabindex', '0');
  await expect(all).toHaveAttribute('tabindex', '-1');
  await publicRadio.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(all).toBeFocused();
  await expect(all).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(solar).toBeFocused();
  await expect(solar).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => new URL(page.url()).searchParams.get('category')).toBe('astronomical');
  await page.keyboard.press('Home');
  await expect(all).toBeFocused();
  await page.keyboard.press('End');
  await expect(solar).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await group.evaluate(el => el.contains(document.activeElement))).toBe(false);
});

test('desktop view controls are native pressed buttons with keyboard activation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const group = page.locator('#desktop-settings-panel').getByRole('group', { name: 'View', exact: true });
  const calendar = group.getByRole('button', { name: 'Calendar View', exact: true });
  const list = group.getByRole('button', { name: 'List View', exact: true });
  await expect(calendar).toHaveAttribute('aria-pressed', 'true');
  await list.focus();
  await page.keyboard.press('Enter');
  await expect(list).toBeFocused();
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  await expect(calendar).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('list');
});

test('reduced motion and visible focus follow system preference in both themes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto(JANUARY_2026);
  const category = page.getByRole('radio', { name: 'Public Holidays', exact: true });
  // Keyboard modality makes :focus-visible apply to the button.
  await page.keyboard.press('Tab');
  await category.focus();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe(colorScheme);
    const styles = await category.evaluate(el => {
      const style = getComputedStyle(el);
      return { outline: style.outlineStyle, outlineWidth: style.outlineWidth, transition: style.transitionDuration,
        scroll: getComputedStyle(document.documentElement).scrollBehavior };
    });
    expect(styles.outline).toBe('solid');
    expect(styles.outlineWidth).toBe('2px');
    expect(styles.transition).toBe('0s');
    expect(styles.scroll).toBe('auto');
  }
  const animated = page.locator('.animate-fade-in-up').first();
  await expect(animated).toBeVisible();
  expect(await animated.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await animated.evaluate(el => getComputedStyle(el).animationName)).toBe('fadeInUp');
});

test('search locks background scroll and does not steal focus after opening', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(JANUARY_2026);
  const opener = page.getByRole('navigation').getByRole('button', { name: 'Search', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Search Holidays' });
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await page.keyboard.press('Tab');
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeFocused();
  await page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 100)));
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('');
});

for (const resize of [false, true]) {
  test(`bottom-nav search closes the keyboard-opened menu and restores scrolling (${resize ? 'desktop resize' : 'mobile'})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(JANUARY_2026);
    const previousOverflow = resize ? '' : 'scroll';
    await page.evaluate(value => { document.body.style.overflow = value; }, previousOverflow);
    const menuToggle = page.getByRole('button', { name: 'Open navigation menu', exact: true });
    const menu = page.locator('#mobile-header-menu');
    await menuToggle.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');

    // The menu does not trap focus: activate the bottom-nav button by keyboard
    // while the menu still owns the scroll lock, rather than clicking the backdrop.
    const bottomSearch = page.getByRole('navigation').getByRole('button', { name: 'Search', exact: true });
    await bottomSearch.focus();
    await expect(bottomSearch).toBeFocused();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Search Holidays' });
    await expect(dialog.getByRole('textbox')).toBeFocused();
    await expect(menu).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');

    if (resize) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(bottomSearch).toBeHidden();
      await expect(dialog.getByRole('textbox')).toBeFocused();
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    const returnTarget = resize ? page.getByRole('button', { name: 'Search Holidays', exact: true }) : bottomSearch;
    await expect(returnTarget).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe(previousOverflow);
  });
}

for (const kind of ['About', 'Search Holidays']) {
  test(`pending shared-link lookup cannot interrupt ${kind} dialog`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    let requested = false;
    let release!: () => void;
    const deferred = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/holidays?*', async route => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('scope') !== 'all' || params.get('year') !== '2026' || params.get('countries') !== 'US') return route.fallback();
      requested = true;
      await deferred;
      await route.fulfill({ json: { year: 2026, scope: 'all', countries: { US: US_HOLIDAYS },
        qualityByCountry: { US: { status: 'complete' } }, total: US_HOLIDAYS.length } });
    });
    try {
      const shared = new URLSearchParams({ holiday: US_HOLIDAYS[2].name, date: US_HOLIDAYS[2].date, country: 'US' });
      await page.goto(`${JANUARY_2026}&${shared}`);
      await expect.poll(() => requested).toBe(true);
      const opener = page.getByRole('button', { name: kind === 'About' ? 'Settings' : kind, exact: true });
      await opener.click();
      if (kind === 'About') await page.locator('#desktop-settings-panel').getByRole('button', { name: 'About', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: kind === 'About' ? 'About Global Holiday Calendar' : 'Search Holidays' });
      await expect(dialog).toBeVisible();
      release();
      await expect.poll(() => page.evaluate(() => localStorage.getItem('holiday-cache-v9:2026:US:all:full') !== null)).toBe(true);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect.poll(() => new URL(page.url()).searchParams.get('month')).toBe('2026-01');
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('');
    } finally {
      release();
    }
  });
}
