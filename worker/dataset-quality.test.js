import { describe, it, expect, vi } from 'vitest';
// Synthetic raw-data fixture suite; real official registry is tested separately.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

import { handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { handleCountryMonthPage } from './pages.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

const origin = 'https://example.com';
const request = path => new Request(origin + path);
const US_2026 = shard('US', 2026, [holiday('2026-01-01', 'New Year')], 'United States');
const GB_2026 = shard('GB', 2026, [holiday('2026-01-01', 'New Year')], 'United Kingdom');

// A shard that cannot be read must never look like a year without holidays:
// a calendar client may delete events that disappear from a feed.
describe('degraded dataset reads', () => {
  it('searches the requested countries and caches a complete answer', async () => {
    const response = await handleHolidaySearch(request('/api/holidays/search?year=2026&countries=US,GB&q=new'), datasetEnv([US_2026, GB_2026]));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect(body.results.map(result => result.countryCode).sort()).toEqual(['GB', 'US']);
    expect(body.results[0].description).toBeUndefined();
  });

  it('makes degraded search results explicit and non-cacheable', async () => {
    const response = await handleHolidaySearch(request('/api/holidays/search?year=2026&countries=US,GB&q=new'), datasetEnv([US_2026], { failing: ['GB'] }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(body.results).toHaveLength(1);
    expect(body.qualityByCountry.GB.status).toBe('unavailable');
  });

  it('answers 503 when no searched country could be read', async () => {
    const response = await handleHolidaySearch(request('/api/holidays/search?year=2026&countries=US&q=new'), datasetEnv([], { throwing: ['US'] }));
    expect(response.status).toBe(503);
  });

  it('rejects a degraded subscription and SEO page', async () => {
    const env = datasetEnv([], { failing: ['US'] });
    const responses = await Promise.all([
      handleIcsFeed(request('/api/holidays.ics?year=2026&years=1&country=US'), env),
      handleCountryMonthPage({ code: 'US', year: 2026, month: 1 }, request('/us/2026-01'), env)
    ]);
    for (const response of responses) {
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.text()).not.toContain('BEGIN:VCALENDAR');
    }
  });

  it('rejects a multi-year subscription when any year is missing', async () => {
    const response = await handleIcsFeed(request('/api/holidays.ics?year=2026&years=2&country=US'), datasetEnv([US_2026]));
    expect(response.status).toBe(503);
  });

  it.each([
    ['an empty shard', [], 'US'],
    ['a row without scope', [{ ...holiday('2026-01-01', 'New Year'), scope: undefined }], 'US']
  ])('rejects a subscription built from %s', async (_label, rows) => {
    const response = await handleIcsFeed(request('/api/holidays.ics?year=2026&years=1&country=US'), datasetEnv([shard('US', 2026, rows)]));
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toContain('BEGIN:VCALENDAR');
  });

  it.each([
    ['a truncated country list', [{ code: 'GB', name: 'United Kingdom', popular: true }]],
    ['a malformed country list', [{}]]
  ])('answers API 502 and page 503 for a covered country whose shard is missing, even with %s', async (_label, countries) => {
    const env = datasetEnv([], { countries });
    const api = await handleHolidays(request('/api/holidays?year=2027&country=US'), env);
    expect(api.status).toBe(502);
    expect((await api.json()).failed).toEqual(['US']);
    expect(api.headers.get('Cache-Control')).toBe('no-store');

    const page = await handleCountryMonthPage({ code: 'US', year: 2027, month: 1 }, request('/us/2027-01'), env);
    expect(page.status).toBe(503);
    expect(page.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers 404 for a country page the dataset does not cover', async () => {
    const response = await handleCountryMonthPage({ code: 'ZZ', year: 2026, month: 1 }, request('/zz/2026-01'), datasetEnv([US_2026]));
    expect(response.status).toBe(404);
  });
});
