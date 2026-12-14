import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

const id = 'ev1-' + 'a'.repeat(64);
const region = 'US/CA';
const inventory = ['US', 'US/CA', 'US/CA/LA', 'US/NY'];
const regionRow = (year: string) => ({
  id: year === '2026' ? id : 'ev1-' + 'b'.repeat(64),
  icsUid: `${year}-regional-day@global-holiday-calendar`,
  name: 'California Test Holiday', localName: 'California Test Holiday', date: `${year}-01-02`,
  type: 'public', legalNature: 'statutory', scope: 'extended', global: false, jurisdictions: [region],
  countryCode: 'US', country: 'United States', jurisdiction: region, verification: 'rule-predicted',
  applicability: 'exact-engine-path', identity: { status: 'adopted', holidayKey: 'hk1-' + 'c'.repeat(64), occurrenceId: 'oc1-' + 'd'.repeat(64), role: 'nominal', slot: 1 }
});

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00'));
  await stubHolidayApi(page);
  await page.route('**/api/holidays?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const year = params.get('year') || '2026', scope = params.get('scope') || 'public';
    const path = params.get('jurisdiction');
    const country = params.get('country');
    if (path) {
      if (country !== 'US' || params.get('regionMode') !== 'rule-predicted' || path !== region || scope !== 'public') {
        return route.fulfill({ status: 503, json: { error: 'regional rules require review' } });
      }
      return route.fulfill({ json: { countryCode: 'US', year: Number(year), scope, jurisdiction: path,
        jurisdictionInventory: inventory, holidays: [regionRow(year)], qualityByCountry: { US: { status: 'complete', verification: 'rule-predicted' } } } });
    }
    if (country === 'US') return route.fulfill({ json: { countryCode: 'US', year: Number(year), scope,
      jurisdiction: null, jurisdictionInventory: inventory, holidays: US_HOLIDAYS,
      qualityByCountry: { US: { status: 'complete' } } } });
    return route.fallback();
  });
  await page.route('**/api/holidays.ics?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('country') !== 'US' || params.get('jurisdiction') !== region || params.get('regionMode') !== 'rule-predicted' || params.get('scope') !== 'public' || params.get('years') !== '2' || params.has('year')) {
      return route.fulfill({ status: 503, body: 'Incomplete calendar' });
    }
    const event = (year: number) => ['BEGIN:VEVENT', 'UID:' + year + '@global-holiday-calendar', 'DTSTAMP:20260101T120000Z', 'DTSTART;VALUE=DATE:' + year + '0102', 'DTEND;VALUE=DATE:' + year + '0103', 'SUMMARY:California Test Holiday', 'STATUS:TENTATIVE', 'END:VEVENT'];
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Global Holiday Calendar//EN', 'X-WR-CALNAME:United States (US/CA\\, rule-predicted) holidays', ...event(2026), ...event(2027), 'END:VCALENDAR', ''].join('\r\n');
    return route.fulfill({ contentType: 'text/calendar; charset=utf-8', body });
  });
});

test('region selection drives the calendar, upcoming, search, subscription and reload', async ({ page }) => {
  await page.goto(JANUARY_2026);
  await expect(page.getByRole('button', { name: /January 19, 2026, 1 holiday/ })).toBeVisible();
  const selector = page.getByLabel('Region', { exact: true });
  await expect(selector.locator('option[value="US/CA"]')).toHaveCount(1);
  await selector.selectOption(region);
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /January 19, 2026, 1 holiday/ })).toHaveCount(0);
  await expect(page.getByText('Regional entries are rule predictions unless individually marked with official evidence.', { exact: true })).toBeVisible();
  await expect(page.getByText('California Test Holiday', { exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/jurisdiction=US%2FCA/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox').fill('California');
  await expect(dialog.getByRole('button', { name: /California Test Holiday/ })).toBeVisible();
  await expect(dialog.getByText('Search within the selected region only.')).toBeVisible();
  await dialog.getByRole('button', { name: /California Test Holiday/ }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'California Test Holiday' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  const address = page.getByLabel(/Copy this rolling two-year subscription address/);
  await expect(address).toBeVisible();
  const feed = new URL(await address.inputValue());
  expect(feed.searchParams.get('jurisdiction')).toBe(region);
  expect(feed.searchParams.get('scope')).toBe('public');
  expect(feed.searchParams.has('year')).toBe(false);
  await page.reload();
  await expect(selector).toHaveValue(region);
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toBeVisible();
});

test('a blocked region or scope cannot display national or previously loaded region rows', async ({ page }) => {
  await page.goto(JANUARY_2026 + '&jurisdiction=US%2FCA&regionMode=rule-predicted');
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toBeVisible();
  await page.getByLabel('Region', { exact: true }).selectOption('US/NY');
  await expect(page.getByText(/This region and scope require further review/)).toBeVisible();
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /January 19, 2026, 1 holiday/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  await expect(page.getByText(/The next two years are not fully available/)).toBeVisible();
  await expect(page.getByLabel(/Copy this rolling two-year subscription address/)).toHaveCount(0);
  await page.getByLabel('Region', { exact: true }).selectOption('');
  await expect(page.getByRole('button', { name: /January 19, 2026, 1 holiday/ })).toBeVisible();
  await expect(page).not.toHaveURL(/jurisdiction=/);
});

test('canonical regional share resolves the exact path and refuses an inconsistent link', async ({ page }) => {
  const url = JANUARY_2026 + `&jurisdiction=US%2FCA&regionMode=rule-predicted&country=US&holiday=California+Test+Holiday&date=2026-01-02&holidayId=${id}`;
  await page.goto(url);
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'California Test Holiday' })).toBeVisible();
  await page.goto(url.replace('jurisdiction=US%2FCA', 'jurisdiction=GB%2FSCT'));
  await expect(page.getByText('Invalid region link. Choose the country default to continue.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /January 19, 2026, 1 holiday/ })).toHaveCount(0);
});

test('month navigation cannot leave the dataset range', async ({ page }) => {
  await page.goto(JANUARY_2026.replace('2026-01', '2015-01'));
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  await page.goto(JANUARY_2026.replace('2026-01', '2035-12'));
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
});

test('a delayed shared holiday cannot override newer month navigation', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/holidays?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('jurisdiction') !== region || params.get('year') !== '2026') return route.fallback();
    await gate;
    const february = { ...regionRow('2026'), id: 'ev1-' + 'e'.repeat(64), icsUid: 'february@global-holiday-calendar', date: '2026-02-02', name: 'February Regional Holiday' };
    return route.fulfill({ json: { countryCode: 'US', year: 2026, scope: 'public', jurisdiction: region,
      jurisdictionInventory: inventory, holidays: [regionRow('2026'), february], qualityByCountry: { US: { status: 'complete', verification: 'rule-predicted' } } } });
  });
  const requested = page.waitForRequest(request => {
    const params = new URL(request.url()).searchParams;
    return params.get('jurisdiction') === region && params.get('year') === '2026';
  });
  try {
    await page.goto(JANUARY_2026 + '&jurisdiction=US%2FCA&regionMode=rule-predicted&country=US&holiday=California+Test+Holiday&date=2026-01-02&holidayId=' + id);
    await requested;
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page).toHaveURL(/month=2026-02/);
  } finally { release(); }
  await expect(page.getByRole('button', { name: /February 2, 2026, 1 holiday/ })).toBeVisible();
  await expect(page).toHaveURL(/month=2026-02/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('H2.6A partial region rows are visible and searchable without a national fallback or partial subscription', async ({ page }) => {
  const maryland = 'US/MD';
  const mdInventory = [...inventory, maryland];
  let recover = false;
  await page.route('**/api/holidays?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('country') !== 'US') return route.fallback();
    const year = params.get('year') || '2026', scope = params.get('scope') || 'public';
    const path = params.get('jurisdiction');
    if (!path) return route.fulfill({ json: { countryCode: 'US', year: Number(year), scope, jurisdiction: null,
      jurisdictionInventory: mdInventory, holidays: US_HOLIDAYS, qualityByCountry: { US: { status: 'complete' } } } });
    if (path !== maryland || params.get('regionCoverage') !== 'available') return route.fallback();
    const holiday = { ...regionRow(year), name: 'Maryland Test Holiday', localName: 'Maryland Test Holiday',
      jurisdiction: maryland, jurisdictions: [maryland] };
    const quality = recover ? { status: 'complete', verification: 'rule-predicted' } :
      { status: 'partial', verification: 'rule-predicted', regionReview: { path: maryland, issueCount: 1 } };
    return route.fulfill({ headers: { 'Cache-Control': 'no-store' }, json: { countryCode: 'US', year: Number(year),
      scope, jurisdiction: path, jurisdictionInventory: mdInventory, holidays: [holiday], qualityByCountry: { US: quality } } });
  });
  await page.goto(JANUARY_2026);
  await page.getByLabel('Region', { exact: true }).selectOption(maryland);
  const review = page.getByRole('status').filter({ hasText: 'Regional calendar requires review.' });
  await expect(review).toBeVisible();
  await expect(review).toContainText('Maryland (US/MD)');
  await expect(review).toContainText('Unresolved rule issues: 1');
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /January 19, 2026, 1 holiday/ })).toHaveCount(0);
  await expect(page.getByText('Some holiday data may be missing.', { exact: true })).toHaveCount(0);
  const legend = page.getByRole('button', { name: 'Legend', exact: true }).locator('..');
  const publicHoliday = legend.getByRole('listitem').filter({ hasText: 'Public Holiday' });
  await expect(publicHoliday).toBeVisible();
  await expect(legend.getByText(/^\d+$/)).toHaveCount(0);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Search Holidays' });
  await search.getByRole('textbox').fill('Maryland');
  await expect(search.getByRole('button', { name: /Maryland Test Holiday/ })).toBeVisible();
  await expect(search.getByRole('status').filter({ hasText: 'Regional calendar requires review.' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  await expect(page.getByText(/The next two years are not fully available/)).toBeVisible();
  await expect(page.getByLabel(/Copy this rolling two-year subscription address/)).toHaveCount(0);
  recover = true;
  await page.reload();
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toBeVisible();
  await expect(review).toHaveCount(0);
  await expect(publicHoliday.getByText('1', { exact: true })).toBeVisible();
});


test('Maryland reviewed basis survives reload and legal evidence stays read-only and out of calendar/search', async ({ page }) => {
  const md = 'US/MD', basis = 'regional-state-employee';
  const mdInventory = [...inventory, md];
  await page.route('**/api/holidays?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('country') !== 'US') return route.fallback();
    const year = params.get('year') || '2026', scope = params.get('scope') || 'public', path = params.get('jurisdiction');
    if (!path) return route.fulfill({ json: { countryCode: 'US', year: Number(year), scope, jurisdiction: null,
      jurisdictionInventory: mdInventory, holidays: US_HOLIDAYS, qualityByCountry: { US: { status: 'complete' } } } });
    if (path !== md) return route.fallback();
    if (!['2026','2027'].includes(year) || (params.has('calendarBasis') && params.get('calendarBasis') !== basis)) {
      return route.fulfill({ status: 503, json: { error: 'Selected basis unavailable' } });
    }
    const officialScope = { id: 'md-' + year, path: md, basis, revision: 'test' };
    const holiday = { ...regionRow(year), name: 'State Employee Test Day', localName: 'State Employee Test Day',
      jurisdiction: md, jurisdictions: [md], legalNature: 'sector', verification: 'official-confirmed',
      applicability: 'official-scope', officialEvidence: { ...officialScope, scopeId: officialScope.id,
        status: 'official-confirmed', scopeNote: 'Reviewed employee holiday calendar', officialId: 'test-' + year,
        officialRole: 'nominal', correctionId: null, sourceIds: ['md'],
        references: [{ id: 'md', authority: 'Maryland', document: 'Employee calendar', url: 'https://example.test/employee' }] } };
    return route.fulfill({ json: { countryCode: 'US', year: Number(year), scope, jurisdiction: md,
      ...(params.has('calendarBasis') ? { calendarBasis: basis } : {}),
      jurisdictionInventory: mdInventory, holidays: [holiday], qualityByCountry: { US: { status: 'complete', verification: 'rule-predicted', officialScope } } } });
  });
  let previewRequests = 0;
  await page.route('**/api/holidays/legal-review?*', route => {
    previewRequests++;
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('calendarBasis')).toBe('regional-legal-definition');
    expect(params.get('year')).toBe('2026');
    const events = Array.from({ length: 17 }, (_, i) => {
      const date = '2026-01-' + String(i + 1).padStart(2,'0');
      const next = new Date(date+'T00:00:00Z');
      if (next.getUTCDay() === 0) next.setUTCDate(next.getUTCDate()+1);
      const observed = next.toISOString().slice(0,10);
      return { key: 'legal-' + i, clause: i+1, name: i === 3 ? 'Legal Reference Test Day' : 'Reference ' + i,
        nominalDate: date, statuteDate: observed, manualDate: observed, dateDisagreement: false };
    });
    return route.fulfill({ json: { schema: 'global-holiday-legal-preview-v1', revision: 'test', countryCode: 'US',
      jurisdiction: md, year: 2026, calendarBasis: 'regional-legal-definition', state: 'diagnostic-only',
      coverage: 'enumerated-only', designationStatus: 'open-review', checkedOn: '2026-12-14', events,
      sources: ['md-general-provisions','md-manual-legal'].map(id => ({ id, authority: 'Maryland', document: id, url: 'https://example.test/legal' })) } });
  });
  await page.route('**/api/holidays.ics?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('calendarBasis') !== basis) return route.fallback();
    const events = [2026,2027].flatMap(year => ['BEGIN:VEVENT','UID:'+year+'-employee@global-holiday-calendar',
      'DTSTAMP:20260101T120000Z','DTSTART;VALUE=DATE:'+year+'0102','DTEND;VALUE=DATE:'+year+'0103',
      'SUMMARY:State Employee Test Day','STATUS:CONFIRMED','X-HOLIDAY-VERIFICATION:official-confirmed',
      'X-HOLIDAY-SCOPE:US/MD','X-HOLIDAY-BASIS:'+basis,'END:VEVENT']);
    return route.fulfill({ contentType: 'text/calendar', body: ['BEGIN:VCALENDAR','VERSION:2.0',
      'PRODID:-//Global Holiday Calendar//EN','X-WR-CALNAME:United States (US/MD\\, '+basis+') holidays',
      ...events,'END:VCALENDAR',''].join('\r\n') });
  });
  await page.goto(JANUARY_2026);
  await page.getByLabel('Region', { exact: true }).selectOption(md);
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toBeVisible();
  const selection = page.getByLabel('Calendar basis', { exact: true });
  await selection.selectOption(basis);
  await expect(page).toHaveURL(/calendarBasis=regional-state-employee/);
  await page.reload();
  await expect(selection).toHaveValue(basis);
  await expect(page.getByRole('button', { name: /January 2, 2026, 1 holiday/ })).toBeVisible();
  expect(previewRequests).toBe(0);
  await page.getByRole('button', { name: /State legal holiday reference/ }).click();
  const preview = page.getByRole('region', { name: 'Legal date comparison' });
  await expect(preview.getByText('Legal Reference Test Day', { exact: true })).toBeVisible();
  await expect(preview.getByRole('row')).toHaveCount(18);
  await expect(preview.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /January 4, 2026, 1 holiday/ })).toHaveCount(0);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Search Holidays' });
  await search.getByRole('textbox').fill('Legal Reference');
  await expect(search.getByRole('button', { name: /Legal Reference Test Day/ })).toHaveCount(0);
  await search.getByRole('textbox').fill('State Employee');
  await expect(search.getByRole('button', { name: /State Employee Test Day/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  await expect(page.getByLabel(/Copy this rolling two-year subscription address/)).toHaveValue(/calendarBasis=regional-state-employee/);
  await page.goto(JANUARY_2026.replace('2026-01','2028-01') + '&jurisdiction=US%2FMD&regionMode=rule-predicted&calendarBasis=regional-state-employee');
  await expect(selection).toHaveValue(basis);
  await expect(page.getByText('The selected calendar basis is unavailable for this year. No other calendar is substituted.')).toBeVisible();
  await expect(page.getByRole('button', { name: /State legal holiday reference/ })).toHaveCount(0);
  await page.getByLabel('Region', { exact: true }).selectOption(region);
  await expect.poll(() => new URL(page.url()).searchParams.has('calendarBasis')).toBe(false);
});
