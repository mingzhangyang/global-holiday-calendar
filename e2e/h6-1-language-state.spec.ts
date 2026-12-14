import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { JANUARY_2026, stubHolidayApi } from './fixtures';
import en from '../src/locales/packs/en';
import fr from '../src/locales/packs/fr';
import de from '../src/locales/packs/de';
import es from '../src/locales/packs/es';
import zhCN from '../src/locales/packs/zh-CN';
import zhTW from '../src/locales/packs/zh-TW';
import ja from '../src/locales/packs/ja';
import ko from '../src/locales/packs/ko';
import type { TranslationPack } from '../src/locales/translations';

const languages = [
  { code: 'en', name: 'English', pack: en },
  { code: 'zh-CN', name: '简体中文', pack: zhCN },
  { code: 'zh-TW', name: '繁體中文', pack: zhTW },
  { code: 'ja', name: '日本語', pack: ja },
  { code: 'ko', name: '한국어', pack: ko },
  { code: 'fr', name: 'Français', pack: fr },
  { code: 'de', name: 'Deutsch', pack: de },
  { code: 'es', name: 'Español', pack: es }
];

function faq(page: Page) {
  return page.locator('section[aria-labelledby="faq-heading"]');
}

async function assertLocale(page: Page, code: string, pack: TranslationPack) {
  await expect(page.locator('html')).toHaveAttribute('lang', code);
  await expect(faq(page).getByRole('heading')).toHaveText(String(pack['faq.title']));
  const items = pack['faq.items'] as Record<string, string>[];
  await expect(faq(page).locator('summary > span:first-child')).toHaveText(items.map(item => item.question));
  await expect(faq(page).locator('details > p')).toHaveText(items.map(item => item.answer));
  const months = pack['calendar.months'] as string[];
  await expect(page.getByText(new RegExp('^' + months[0] + ' 2026 ·')).first()).toBeVisible();
}

async function selectLanguage(page: Page, from: TranslationPack, name: string) {
  const settings = page.getByRole('button', { name: String(from['navigation.settings']), exact: true });
  const panel = page.locator('#desktop-settings-panel');
  if (!(await panel.isVisible())) await settings.click();
  await panel.getByRole('group', { name: String(from['language.selector']), exact: true }).getByRole('button', { name, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await stubHolidayApi(page);
});

test('all eight languages update every FAQ question and answer without refreshing', async ({ page }) => {
  await page.goto(JANUARY_2026);
  let previous = en as TranslationPack;
  await assertLocale(page, 'en', previous);
  await faq(page).locator('summary').first().click();
  for (const { code, name, pack } of [...languages.slice(1), languages[0]]) {
    await selectLanguage(page, previous, name);
    await assertLocale(page, code, pack);
    await expect(faq(page).locator('details').first()).toHaveAttribute('open', '');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('preferred-language'))).toBe(code);
    await expect.poll(() => new URL(page.url()).searchParams.get('lang')).toBe(code);
    previous = pack;
  }
});

for (const code of ['zh-CN', 'zh-TW']) {
  test(`a cold start with stored ${code} updates memoized FAQ after its pack arrives`, async ({ page }) => {
    const pack = code === 'zh-CN' ? zhCN : zhTW;
    await page.addInitScript(language => localStorage.setItem('preferred-language', language), code);
    let requested = false;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route(`**/assets/${code}-*.js`, async route => {
      requested = true;
      await gate;
      await route.continue();
    });
    try {
      await page.goto(JANUARY_2026.replace('lang=en&', ''), { waitUntil: 'domcontentloaded' });
      await expect.poll(() => requested).toBe(true);
      await expect(faq(page).getByRole('heading')).toHaveText(String(en['faq.title']));
      expect(new URL(page.url()).searchParams.get('lang')).toBeNull();
    } finally {
      release();
    }
    await assertLocale(page, code, pack);
    await page.reload();
    await assertLocale(page, code, pack);
  });
}

test('an explicit shared URL overrides a different stored language on a fresh document', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'zh-TW'));
  await page.goto(JANUARY_2026.replace('lang=en', 'lang=zh-CN'));
  await assertLocale(page, 'zh-CN', zhCN);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('preferred-language'))).toBe('zh-CN');
});

test('a slow Chinese request cannot overwrite a newer Japanese choice', async ({ page }) => {
  let requested = false;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/assets/zh-CN-*.js', async route => {
    requested = true;
    await gate;
    await route.continue();
  });
  try {
    await page.goto(JANUARY_2026);
    await selectLanguage(page, en, '简体中文');
    await expect.poll(() => requested).toBe(true);
    await page.locator('#desktop-settings-panel').getByRole('button', { name: '日本語', exact: true }).click();
    await assertLocale(page, 'ja', ja);
  } finally {
    release();
  }
  // Wait for the previously blocked module to finish, not merely its response.
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource')
    .some(entry => /\/assets\/zh-CN-.*\.js/.test(entry.name)))).toBe(true);
  await assertLocale(page, 'ja', ja);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('preferred-language'))).toBe('ja');
});

test('a failed chunk leaves English committed and a deliberate reload retries Chinese', async ({ page }) => {
  let fail = true;
  let failedRequests = 0;
  await page.route('**/assets/zh-CN-*.js', async route => {
    if (fail) {
      failedRequests++;
      await route.abort('failed');
    } else await route.continue();
  });
  await page.goto(JANUARY_2026);
  await selectLanguage(page, en, '简体中文');
  await expect(page.getByRole('status').filter({ hasText: 'Could not load 简体中文' })).toBeVisible();
  expect(failedRequests).toBeGreaterThan(0);
  await assertLocale(page, 'en', en);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('preferred-language'))).toBe('en');
  expect(new URL(page.url()).searchParams.get('lang')).toBe('en');
  fail = false;
  await page.getByRole('button', { name: 'Reload and try again' }).click();
  await assertLocale(page, 'zh-CN', zhCN);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('preferred-language'))).toBe('zh-CN');
  expect(new URL(page.url()).searchParams.get('countries')).toBe('US');
  expect(new URL(page.url()).searchParams.get('month')).toBe('2026-01');
});

for (const source of ['stored', 'url'] as const) {
  for (const mobile of [false, true]) {
    test(`a failed ${source} cold start is recoverable with ${mobile ? 'mobile' : 'desktop'} menus closed`, async ({ page }) => {
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      const preferred = source === 'stored' ? 'zh-CN' : 'en';
      await page.addInitScript(language => localStorage.setItem('preferred-language', language), preferred);
      let fail = true;
      let failedRequests = 0;
      await page.route('**/assets/zh-CN-*.js', async route => {
        if (fail) {
          failedRequests++;
          await route.abort('failed');
        } else await route.continue();
      });
      const url = source === 'stored'
        ? JANUARY_2026.replace('lang=en&', '')
        : JANUARY_2026.replace('lang=en', 'lang=zh-CN');
      await page.goto(url);
      const banner = page.getByRole('banner');
      const menu = banner.getByRole('button', { name: mobile ? String(en['navigation.menuOpen']) : String(en['navigation.settings']), exact: true });
      const status = banner.getByRole('status').filter({ hasText: 'Could not load 简体中文' });
      const retry = banner.getByRole('button', { name: String(en['errors.retry']), exact: true });
      const reload = banner.getByRole('button', { name: String(en['language.reload']), exact: true });
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(status).toBeVisible();
      await expect(retry).toBeVisible();
      await expect(reload).toBeVisible();
      expect(failedRequests).toBeGreaterThan(0);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(faq(page).getByRole('heading')).toHaveText(String(en['faq.title']));
      expect(await page.evaluate(() => localStorage.getItem('preferred-language'))).toBe(preferred);
      expect(new URL(page.url()).searchParams.get('lang')).toBe(source === 'stored' ? null : 'zh-CN');

      // In-document retry may still fail because the browser caches the bad module.
      await retry.click();
      await expect(status).toBeVisible();
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      fail = false;
      await reload.click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
      await expect(faq(page).getByRole('heading')).toHaveText(String(zhCN['faq.title']));
      await expect(status).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('preferred-language'))).toBe('zh-CN');
      expect(new URL(page.url()).searchParams.get('lang')).toBe('zh-CN');
      expect(new URL(page.url()).searchParams.get('countries')).toBe('US');
      expect(new URL(page.url()).searchParams.get('month')).toBe('2026-01');
    });
  }
}
