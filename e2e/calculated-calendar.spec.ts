import { test, expect } from '@playwright/test';
import { JANUARY_2026, US_HOLIDAYS, stubHolidayApi } from './fixtures';

// 2027 is official; the 2028 dates are calculated from the rules.
const path = 'US/MD', basis = 'regional-state-employee', inventory = ['US', path];
const view = (year: number) => JANUARY_2026.replace('2026-01', year + '-01') + '&jurisdiction=US%2FMD&regionMode=rule-predicted';

test('calculated years are labelled in the calendar, the event details and the subscription', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-05T12:00:00Z'));
  await stubHolidayApi(page);
  await page.route('**/api/holidays?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('country') !== 'US') return route.fallback();
    const year = Number(params.get('year')), scope = params.get('scope') || 'public', jurisdiction = params.get('jurisdiction');
    if (!jurisdiction) return route.fulfill({ json: { countryCode: 'US', year, scope, jurisdiction: null,
      jurisdictionInventory: inventory, holidays: US_HOLIDAYS, qualityByCountry: { US: { status: 'complete' } } } });
    if (jurisdiction !== path || ![2027, 2028].includes(year)) return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
    const status = year === 2028 ? 'rule-projected' : 'official-confirmed';
    const officialScope = { id: `md-${year}`, basis, path, revision: 'test', ...(year === 2028 ? { projected: true } : {}) };
    const holiday = { id: 'ev1-' + (year === 2027 ? 'a' : 'b').repeat(64), icsUid: `${year}-md@global-holiday-calendar`, date: `${year}-01-12`,
      name: 'MD Test Holiday', localName: 'MD Test Holiday', type: 'public', scope: 'extended', global: false, legalNature: 'sector',
      countryCode: 'US', country: 'United States', jurisdiction: path, jurisdictions: [path], identity: { status: 'adopted' }, verification: status,
      applicability: 'official-scope', officialEvidence: { path, basis, revision: 'test', scopeId: officialScope.id, status, scopeNote: 'Employee calendar',
        officialId: 'test', officialRole: 'nominal', correctionId: null, sourceIds: ['md'],
        references: [{ id: 'md', authority: 'Maryland', document: 'Law', url: 'https://example.test/md' }] } };
    return route.fulfill({ json: { countryCode: 'US', year, scope, jurisdiction: path, ...(params.has('calendarBasis') ? { calendarBasis: basis } : {}),
      jurisdictionInventory: inventory, holidays: [holiday],
      qualityByCountry: { US: { status: 'complete', verification: 'rule-predicted', officialScope, officialScopes: [officialScope] } } } });
  });
  await page.route('**/api/holidays.ics?*', route => {
    const label = new URL(route.request().url()).searchParams.get('calendarBasis') ?? 'rule-predicted';
    const event = (year: number, status: string, verification: string) => ['BEGIN:VEVENT', `UID:${year}-md@global-holiday-calendar`, 'DTSTAMP:20270105T120000Z',
      `DTSTART;VALUE=DATE:${year}0112`, `DTEND;VALUE=DATE:${year}0113`, 'SUMMARY:MD Test Holiday', `STATUS:${status}`,
      `X-HOLIDAY-VERIFICATION:${verification}`, `X-HOLIDAY-SCOPE:${path}`, `X-HOLIDAY-BASIS:${basis}`, 'END:VEVENT'];
    return route.fulfill({ contentType: 'text/calendar', body: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Global Holiday Calendar//EN',
      `X-WR-CALNAME:United States (${path}\\, ${label}) holidays`, ...event(2027, 'CONFIRMED', 'official-confirmed'),
      ...event(2028, 'TENTATIVE', 'rule-projected'), 'END:VCALENDAR', ''].join('\r\n') });
  });

  const notice = page.getByText('The 2028 dates are calculated from the holiday rules. They await official confirmation and may change.');
  const calculated = page.getByText(/Calculated from the holiday rules, awaiting official confirmation/);
  await page.goto(view(2027));
  await expect(page.getByText(/Reviewed against official sources/)).toBeVisible();
  await expect(calculated).toHaveCount(0);
  await expect(notice).toHaveCount(0);

  await page.goto(view(2028));
  await expect(notice).toBeVisible();
  await expect(calculated).toBeVisible();
  await expect(page.getByText(/Reviewed against official sources/)).toHaveCount(0);
  await page.getByRole('button', { name: /January 12, 2028, 1 holiday/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/Calculated from the holiday rules, awaiting official confirmation/)).toBeVisible();
  await expect(dialog.getByText(/Reviewed against official sources/)).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Subscribe to calendar' }).click();
  await expect(page.getByLabel(/Copy this rolling two-year subscription address/)).toBeVisible();
  await expect(page.getByText(/The 2028 dates are calculated from the holiday rules and await official confirmation\. The subscription updates itself/)).toBeVisible();
});
