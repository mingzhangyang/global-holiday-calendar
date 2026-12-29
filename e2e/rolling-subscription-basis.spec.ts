import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

const path = 'US/NH';
const statutory = 'regional-statutory';
const employee = 'regional-state-employee';
const inventory = ['US', path];
const historical = JANUARY_2026.replace('2026-01', '2025-01') + '&jurisdiction=US%2FNH&regionMode=rule-predicted';

test.use({ timezoneId: 'Pacific/Kiritimati' });

test('rolling NH subscription resolves both UTC years independently of the displayed year', async ({ page }) => {
  // Local time is already 2027, but the Worker still uses 2026/2027.
  await page.clock.setFixedTime(new Date('2026-12-31T23:30:00Z'));
  await stubHolidayApi(page);
  await page.route('**/api/holidays?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('country') !== 'US') return route.fallback();
    const year = Number(params.get('year')), scope = params.get('scope') || 'public';
    const jurisdiction = params.get('jurisdiction');
    if (!jurisdiction) return route.fulfill({ json: { countryCode: 'US', year, scope, jurisdiction: null,
      jurisdictionInventory: inventory, holidays: US_HOLIDAYS, qualityByCountry: { US: { status: 'complete' } } } });
    if (jurisdiction !== path || ![2026, 2027].includes(year)) return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
    const officialScopes = [statutory, employee].map(basis => ({ id: `${basis}-${year}`, basis, path, revision: 'test' }));
    const officialScope = officialScopes.find(entry => entry.basis === (params.get('calendarBasis') || statutory));
    if (!officialScope) return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
    const holiday = { id: 'ev1-' + (year === 2026 ? 'a' : 'b').repeat(64),
      icsUid: `${year}-${officialScope.basis}@global-holiday-calendar`, date: `${year}-01-02`,
      name: 'NH Test Holiday', localName: 'NH Test Holiday', type: 'public', scope: 'extended', global: false,
      legalNature: officialScope.basis === employee ? 'sector' : 'statutory', countryCode: 'US', country: 'United States',
      jurisdiction: path, jurisdictions: [path], identity: { status: 'adopted' }, verification: 'official-confirmed',
      applicability: 'official-scope', officialEvidence: { ...officialScope, scopeId: officialScope.id,
        status: 'official-confirmed', scopeNote: 'Reviewed calendar', officialId: 'test', officialRole: 'nominal',
        correctionId: null, sourceIds: ['nh'], references: [{ id: 'nh', authority: 'NH', document: 'Calendar', url: 'https://example.test/nh' }] } };
    return route.fulfill({ json: { countryCode: 'US', year, scope, jurisdiction: path,
      ...(params.has('calendarBasis') ? { calendarBasis: officialScope.basis } : {}), jurisdictionInventory: inventory,
      holidays: [holiday], qualityByCountry: { US: { status: 'complete', verification: 'rule-predicted', officialScope, officialScopes } } } });
  });
  const requestedBases: (string | null)[] = [];
  await page.route('**/api/holidays.ics?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const basis = params.get('calendarBasis');
    requestedBases.push(basis);
    expect(params.has('year')).toBe(false);
    expect(params.get('years')).toBe('2');
    expect(params.get('jurisdiction')).toBe(path);
    if (basis !== statutory && basis !== employee) return route.fulfill({ status: 400, body: 'Choose an explicit calendar basis' });
    const events = [2026, 2027].flatMap(year => ['BEGIN:VEVENT', `UID:${year}-${basis}@global-holiday-calendar`,
      'DTSTAMP:20261231T233000Z', `DTSTART;VALUE=DATE:${year}0102`, `DTEND;VALUE=DATE:${year}0103`,
      'SUMMARY:NH Test Holiday', 'STATUS:CONFIRMED', 'X-HOLIDAY-VERIFICATION:official-confirmed',
      `X-HOLIDAY-SCOPE:${path}`, `X-HOLIDAY-BASIS:${basis}`, 'END:VEVENT']);
    return route.fulfill({ contentType: 'text/calendar', body: ['BEGIN:VCALENDAR', 'VERSION:2.0',
      'PRODID:-//Global Holiday Calendar//EN', `X-WR-CALNAME:United States (${path}\\, ${basis}) holidays`,
      ...events, 'END:VCALENDAR', ''].join('\r\n') });
  });
  await page.goto(historical);
  await expect(page.getByLabel('Region', { exact: true })).toHaveValue(path);
  await expect(page.getByText(/This region and scope require further review/)).toBeVisible();
  await expect(page.getByLabel('Calendar basis', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  const choice = page.getByLabel('Subscribe to calendar · Calendar basis', { exact: true });
  const address = page.getByLabel(/Copy this rolling two-year subscription address/);
  await expect(choice).toHaveValue(statutory);
  await expect(address).toHaveValue(/calendarBasis=regional-statutory/);
  await choice.selectOption(employee);
  await expect(address).toHaveValue(/calendarBasis=regional-state-employee/);
  expect(requestedBases).toEqual([statutory, employee]);
  await expect(page).toHaveURL(/month=2025-01/);
  expect(new URL(page.url()).searchParams.has('calendarBasis')).toBe(false);
  await expect(page.getByText(/This region and scope require further review/)).toBeVisible();
  // An explicit calendar basis is never replaced with an available alternative.
  await page.goto(historical + '&calendarBasis=regional-bank');
  await expect(page.getByLabel('Calendar basis', { exact: true })).toHaveValue('regional-bank');
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  await expect(page.getByText(/The next two years are not fully available/)).toBeVisible();
  await expect(address).toHaveCount(0);
  expect(requestedBases).toEqual([statutory, employee, 'regional-bank']);
});

test('on 1 January the subscription is offered for the published year, pinned and labelled', async ({ page }) => {
  const bank = 'regional-bank', england = 'GB/ENG', uid = (year: number) => `${year}-${bank}@global-holiday-calendar`;
  await page.clock.setFixedTime(new Date('2027-01-01T00:30:00Z'));
  await stubHolidayApi(page);
  await page.route('**/api/holidays?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('country') !== 'GB') return route.fallback();
    const year = Number(params.get('year')), jurisdictionInventory = ['GB', england];
    if (!params.get('jurisdiction')) return route.fulfill({ json: { countryCode: 'GB', year, scope: params.get('scope') || 'public', jurisdiction: null,
      jurisdictionInventory, holidays: [], qualityByCountry: { GB: { status: 'complete' } } } });
    if (year !== 2027) return route.fulfill({ status: 503, json: { error: 'Holiday lookup failed', year, scope: 'public', jurisdiction: england,
      qualityByCountry: { GB: { status: 'unavailable', verification: 'rule-predicted' } }, failed: ['GB'] } });
    const officialScope = { id: 'bank-2027', basis: bank, path: england, revision: 'test' };
    return route.fulfill({ json: { countryCode: 'GB', year, scope: 'public', jurisdiction: england, jurisdictionInventory,
      ...(params.has('calendarBasis') ? { calendarBasis: bank } : {}),
      holidays: [{ id: 'ev1-' + 'c'.repeat(64), icsUid: uid(2027), date: '2027-01-04', name: 'Bank Test Holiday', localName: 'Bank Test Holiday',
        type: 'public', scope: 'extended', global: false, legalNature: 'bank', countryCode: 'GB', country: 'United Kingdom', jurisdiction: england,
        jurisdictions: [england], identity: { status: 'adopted' }, verification: 'official-confirmed', applicability: 'official-scope',
        officialEvidence: { ...officialScope, scopeId: officialScope.id, status: 'official-confirmed', scopeNote: 'Reviewed calendar', officialId: 'test',
          officialRole: 'nominal', correctionId: null, sourceIds: ['gb'], references: [{ id: 'gb', authority: 'GB', document: 'Calendar', url: 'https://example.test/gb' }] } }],
      qualityByCountry: { GB: { status: 'complete', verification: 'rule-predicted', officialScope, officialScopes: [officialScope] } } } });
  });
  let through = ['X-HOLIDAY-COVERED-THROUGH:2027'];
  await page.route('**/api/holidays.ics?*', route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('calendarBasis')).toBe(bank);
    expect(params.get('years')).toBe('2');
    expect(params.has('year')).toBe(false);
    return route.fulfill({ contentType: 'text/calendar', body: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Global Holiday Calendar//EN',
      `X-WR-CALNAME:United Kingdom (${england}\\, ${bank}) holidays`, ...through, 'BEGIN:VEVENT', `UID:${uid(2027)}`, 'DTSTAMP:20270101T003000Z',
      'DTSTART;VALUE=DATE:20270104', 'DTEND;VALUE=DATE:20270105', 'SUMMARY:Bank Test Holiday', 'STATUS:CONFIRMED',
      'X-HOLIDAY-VERIFICATION:official-confirmed', `X-HOLIDAY-SCOPE:${england}`, `X-HOLIDAY-BASIS:${bank}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n') });
  });
  const url = JANUARY_2026.replace('2026-01', '2027-01').replace(/countries=[^&]*/, 'countries=GB') + '&jurisdiction=GB%2FENG&regionMode=rule-predicted';
  await page.goto(url);
  await expect(page.getByLabel('Region', { exact: true })).toHaveValue(england);
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  const address = page.getByLabel(/Copy this rolling two-year subscription address/);
  const notice = page.getByText('This subscription covers 2027 for now. 2028 will be added once its official dates are reviewed.', { exact: true });
  await expect(address).toHaveValue(/calendarBasis=regional-bank/);
  await expect(notice).toBeVisible();
  // The same single year without the declaration is a truncated feed.
  through = [];
  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  await expect(page.getByText(/The next two years are not fully available/)).toBeVisible();
  await expect(address).toHaveCount(0);
  await expect(notice).toHaveCount(0);
});
