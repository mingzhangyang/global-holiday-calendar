import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

test.beforeEach(async ({ page }) => {
  await stubHolidayApi(page);
  await page.route('**/api/holiday-info', route => route.fulfill({ status: 503, json: { error: 'Unavailable in this test' } }));
});

test('explicit URL country takes precedence and needs no geo when language is explicit', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('selectedCountries', '["GB"]'));
  let geoCalls = 0;
  await page.route('**/api/geo', route => {
    geoCalls++;
    return route.fulfill({ json: { country: 'JP' } });
  });
  await page.goto(JANUARY_2026);
  await expect(page.getByRole('button', { name: /January 1, 2026, 1 holiday/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove United States', exact: true })).toBeVisible();
  expect(geoCalls).toBe(0);
});

test('deliberately clearing the last country survives reload', async ({ page }) => {
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: 'Remove United States', exact: true }).click();
  await expect(page).not.toHaveURL(/countries=/);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('selectedCountries'))).toBe('[]');
  await page.reload();
  await expect(page.getByText('No Countries Selected', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(0);
});

test('late geo cannot undo manual clearing even if country storage is blocked', async ({ page }) => {
  // The deferred fetch deliberately ignores abort, so this exercises the
  // selection guard even when a late response arrives despite cancellation.
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'selectedCountries') throw new DOMException('Blocked', 'SecurityError');
      setItem.call(this, key, value);
    };
    window.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
      if (url.pathname !== '/api/geo') return nativeFetch(input, init);
      return new Promise<Response>(resolve => {
        (window as Window & { h4ReleaseGeo?: () => void }).h4ReleaseGeo = () => resolve(new Response(JSON.stringify({ country: 'US' }), { headers: { 'Content-Type': 'application/json' } }));
      });
    };
  });
  await page.goto('/?lang=en&month=2026-01');
  await expect.poll(() => page.evaluate(() => typeof (window as Window & { h4ReleaseGeo?: () => void }).h4ReleaseGeo)).toBe('function');
  await page.getByRole('button', { name: 'Country Filter', exact: true }).click();
  await page.locator('#country-filter').getByRole('button', { name: /United Kingdom/ }).click();
  await page.getByRole('button', { name: 'Remove United Kingdom', exact: true }).click();
  await page.evaluate(async () => {
    const releaseGeo = (window as Window & { h4ReleaseGeo?: () => void }).h4ReleaseGeo;
    if (!releaseGeo) throw new Error('Deferred geo request was not captured');
    releaseGeo();
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.getByText('No Countries Selected', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(0);
});

test('mobile country shortcut expands and focuses the existing picker', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(JANUARY_2026);
  const search = page.locator('#country-filter').getByRole('searchbox');
  await expect(search).toBeHidden();
  await page.getByRole('button', { name: 'Country Filter', exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport();
  await search.fill('United Kingdom');
  await page.locator('#country-filter').getByRole('button', { name: /United Kingdom/ }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('countries')).toBe('US,GB');
});

for (const view of ['calendar', 'list']) {
  test(`short mobile ${view} month picker supports focus, Escape and year navigation`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 420 });
    await page.goto(JANUARY_2026.replace('view=calendar', `view=${view}`));
    const trigger = page.getByRole('button', { name: 'January 2026', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Change month and year' });
    await expect(dialog).toBeInViewport({ ratio: 0.99 });
    await expect(dialog.getByRole('button', { name: 'January', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+k');
    await expect(page.locator('[role="dialog"][aria-label="Search Holidays"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await dialog.getByRole('button', { name: 'Next year' }).click();
    await dialog.getByRole('button', { name: 'December', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => new URL(page.url()).searchParams.get('month')).toBe('2027-12');
    await expect(page.getByRole('button', { name: 'December 2027', exact: true })).toBeFocused();
  });
}

test('French picker distinguishes June and July and uses localized year controls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 420 });
  await page.goto(JANUARY_2026.replace('lang=en', 'lang=fr'));
  await page.getByRole('button', { name: 'Janvier 2026', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Changer le mois et l’année' });
  await expect(dialog.getByRole('button', { name: 'Année suivante', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Juin', exact: true })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Juillet', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('month')).toBe('2026-07');
});

test('fast query replacement and Enter select the new local match, not an old global result', async ({ page }) => {
  let globalCalls = 0;
  await page.route('**/api/holidays/search?*', route => {
    globalCalls++;
    return route.fulfill({ json: { results: [{ ...US_HOLIDAYS[0], name: 'New Year Global Holiday', localName: 'New Year Global Holiday' }], qualityByCountry: { US: { status: 'complete' } } } });
  });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: 'Search Holidays' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search Holidays' });
  const input = dialog.getByRole('textbox');
  await input.fill('New Year');
  await expect(dialog.getByRole('button', { name: /New Year's Day/ })).toBeVisible();
  await dialog.getByRole('button', { name: /Search .* common countries/ }).click();
  await expect(dialog.getByRole('button', { name: /New Year Global Holiday/ })).toBeVisible();
  await input.fill('Martin Luther');
  await input.press('Enter');
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Martin Luther King, Jr. Day' })).toBeVisible();
  expect(globalCalls).toBe(1);
});

test('share failure exposes the exact holiday link for manual copying', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } });
  });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: /January 1, 2026, 1 holiday/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Sharing or copying failed. Copy the link below.');
  const input = dialog.getByRole('textbox', { name: 'Share', exact: true });
  await expect(input).toHaveAttribute('readonly', '');
  const url = new URL(await input.inputValue());
  expect(url.searchParams.get('holiday')).toBe("New Year's Day");
  expect(url.searchParams.get('date')).toBe('2026-01-01');
  expect(url.searchParams.get('countries')).toBe('US');
  await input.focus();
  expect(await input.evaluate(el => { const field = el as HTMLInputElement; return [field.selectionStart, field.selectionEnd]; })).toEqual([0, (await input.inputValue()).length]);
});

test('native share reports sharing rather than falsely claiming a clipboard copy', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {} });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  });
  await page.goto(JANUARY_2026);
  await page.getByRole('button', { name: /January 1, 2026, 1 holiday/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Shared');
  await expect(dialog.getByText('Link Copied!', { exact: true })).toHaveCount(0);
});
