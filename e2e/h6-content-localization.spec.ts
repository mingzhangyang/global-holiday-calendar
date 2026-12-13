import { test, expect } from '@playwright/test';
import { stubHolidayApi } from './fixtures';

const snow = {
  id: 'solar-term-2026-大雪', sourceKey: 'major-snow',
  name: '大雪 (Major Snow)', localName: '大雪', date: '2026-12-07',
  countryCode: 'CN', country: 'China', type: 'seasonal', subtype: 'solar-term',
  scope: 'extended', source: 'solar-term-calculation', verification: 'rule-predicted',
  legalNature: 'none', global: true,
  description: '大雪 (Major Snow) is one of the 24 solar terms of the traditional Chinese calendar.'
};

test.beforeEach(async ({ page }) => {
  await stubHolidayApi(page);
  await page.route('**/api/countries', route => route.fulfill({ json: { countries: [{ code: 'CN', name: 'China', popular: true }], total: 1 } }));
  await page.route('**/api/holidays?*', route => {
    const url = new URL(route.request().url());
    const codes = (url.searchParams.get('countries') || url.searchParams.get('country') || '').split(',');
    const countries = Object.fromEntries(codes.map(code => [code, code === 'CN' && url.searchParams.get('year') === '2026' ? [snow] : []]));
    return route.fulfill({ json: { year: 2026, scope: url.searchParams.get('scope') || 'all', countries,
      qualityByCountry: Object.fromEntries(codes.map(code => [code, { status: 'complete' }])) } });
  });
});

for (const [language, heading, text] of [
  ['zh-CN', '大雪', '黄经255°'],
  ['zh-TW', '大雪', '黃經255°'],
  ['en', 'Major Snow', '255°']
]) {
  test(`H6 solar-term modal and Google Calendar match ${language}`, async ({ page }) => {
    const params = new URLSearchParams({ lang: language, view: 'calendar', countries: 'CN', country: 'CN',
      month: '2026-12', category: 'all', holiday: snow.name, date: snow.date });
    await page.goto('/?' + params);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(dialog.getByText(text, { exact: false })).toBeVisible();
    const href = await dialog.locator('a[href*="calendar.google.com"]').getAttribute('href');
    expect(new URL(href!).searchParams.get('details')).toContain(text);
    await expect(dialog.getByText('is one of the 24 solar terms of the traditional Chinese calendar.')).toHaveCount(0);
  });
}

test('H6 widening search retains a localized match absent from the server response', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/api/holidays/search?*', route => route.fulfill({ json: {
    results: [], total: 0, qualityByCountry: { CN: { status: 'complete' } }
  } }));
  await page.goto('/?lang=ko&view=calendar&countries=CN&month=2026-12&category=all');
  await page.getByRole('button', { name: '공휴일 검색', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '공휴일 검색' });
  await dialog.getByRole('textbox').fill('대설');
  const match = dialog.getByRole('button', { name: /대설/ });
  await expect(match).toHaveCount(1);
  const widen = dialog.getByRole('button', { name: /주요 .*개국에서 검색/ });
  await widen.click();
  await expect(widen).toHaveCount(0);
  await expect(match).toHaveCount(1);
  await expect(match).toContainText('선택한 국가');
  await match.click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: '대설', exact: true })).toBeVisible();
});

for (const missingCode of ['CN', 'JP']) {
  test(`H6 local ${missingCode} failure remains retryable after an empty wider search`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const codes = missingCode === 'CN' ? ['CN'] : ['CN', 'JP'];
    let recovered = false;
    let localFailures = 0;
    let globalCalls = 0;
    await page.route('**/api/countries', route => route.fulfill({ json: {
      countries: [{ code: 'CN', name: 'China', popular: true }, { code: 'JP', name: 'Japan', popular: true }], total: 2
    } }));
    await page.route('**/api/holidays?*', route => {
      const url = new URL(route.request().url());
      const requested = (url.searchParams.get('countries') || url.searchParams.get('country') || '').split(',');
      if (recovered || !requested.includes(missingCode) || url.searchParams.get('year') !== '2026') return route.fallback();
      localFailures++;
      // No complete cache for this country: the selected-country index
      // cannot certify localized alias coverage even when the Worker can.
      return route.fulfill({ json: {
        year: 2026, scope: url.searchParams.get('scope') || 'all',
        countries: Object.fromEntries(requested.filter(code => code !== missingCode).map(code => [code, code === 'CN' ? [snow] : []])),
        qualityByCountry: Object.fromEntries(requested.map(code => [code, { status: code === missingCode ? 'unavailable' : 'complete' }]))
      } });
    });
    await page.route('**/api/holidays/search?*', route => {
      globalCalls++;
      return route.fulfill({ json: { results: [], total: 0,
        qualityByCountry: Object.fromEntries(codes.map(code => [code, { status: 'complete' }])) } });
    });
    await page.goto('/?' + new URLSearchParams({ lang: 'ko', view: 'calendar', countries: codes.join(','), month: '2026-12', category: 'all' }));
    await page.getByRole('button', { name: '공휴일 검색', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '공휴일 검색' });
    const localNotice = dialog.getByRole('group', { name: '선택한 국가', exact: true });
    const noConfirmed = dialog.getByText('확인된 결과가 없습니다', { exact: true });
    const match = dialog.getByRole('button', { name: /대설/ });
    await dialog.getByRole('textbox').fill('대설');
    await expect(localNotice.getByText(/일시적으로 데이터를 사용할 수 없습니다/)).toBeVisible();
    expect(localFailures).toBeGreaterThan(0);
    if (missingCode === 'CN') await expect(noConfirmed).toBeVisible();
    else await expect(match).toHaveCount(1);

    const widen = dialog.getByRole('button', { name: /주요 .*개국에서 검색/ });
    await widen.click();
    await expect(widen).toHaveCount(0);
    await expect(localNotice.getByText(/일시적으로 데이터를 사용할 수 없습니다/)).toBeVisible();
    if (missingCode === 'CN') {
      await expect(noConfirmed).toBeVisible();
      await expect(dialog.getByText('기념일을 찾을 수 없습니다', { exact: true })).toHaveCount(0);
    } else {
      await expect(match).toHaveCount(1);
      await expect(match).toContainText('선택한 국가');
    }

    recovered = true;
    await localNotice.getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(localNotice).toHaveCount(0);
    await expect(match).toHaveCount(1);
    await expect(match).toContainText('선택한 국가');
    await expect(noConfirmed).toHaveCount(0);
    await expect(widen).toHaveCount(0);
    expect(globalCalls).toBe(1);
  });
}
