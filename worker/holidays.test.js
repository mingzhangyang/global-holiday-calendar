import { describe, it, expect, vi } from 'vitest';
// Synthetic raw-data fixture suite; real official registry is tested separately.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

import { getCountryHolidayData, handleHolidays, omitProse, parseYear } from './holidays.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

const request = path => new Request(`https://example.com${path}`);

const DE_2026 = shard('DE', 2026, [
  holiday('2026-01-01', "New Year's Day", { localName: 'Neujahr' }),
  holiday('2026-02-14', "Valentine's Day", { type: 'observance', localName: 'Valentinstag' })
], 'Germany');
const US_2026 = shard('US', 2026, [holiday('2026-01-01', "New Year's Day")], 'United States');
const GB_2026 = shard('GB', 2026, [holiday('2026-01-01', "New Year's Day")], 'United Kingdom');

describe('parseYear', () => {
  it('accepts years the dataset covers and rejects the rest', () => {
    expect(parseYear('2015')).toBe(2015);
    expect(parseYear('2035')).toBe(2035);
    expect(parseYear('2014')).toBeNull();
    expect(parseYear('2036')).toBeNull();
    expect(parseYear('not-a-year')).toBeNull();
  });
});

describe('omitProse', () => {
  it('removes the prose fields without mutating the original', () => {
    const record = { name: 'X', description: 'long', culturalInfo: {} };
    const trimmed = omitProse(record);

    expect(trimmed).toEqual({ name: 'X' });
    expect(record.description).toBe('long');
  });
});

describe('getCountryHolidayData', () => {
  it('reads one shard through the ASSETS binding and adds country fields', async () => {
    const env = datasetEnv([DE_2026]);
    const data = await getCountryHolidayData(2026, 'DE', env);

    expect(env.ASSETS.fetch).toHaveBeenCalledTimes(1);
    expect(new URL(env.ASSETS.fetch.mock.calls[0][0].url).pathname).toBe('/data/holidays/DE/2026.json');
    expect(data.quality).toMatchObject({ status: 'complete', dataset: 'date-holidays@3.40.1' });
    expect(data.holidays[0]).toMatchObject({ countryCode: 'DE', country: 'Germany', localName: 'Neujahr' });
    expect(data.holidays[0].description).toBe("New Year's Day is a public holiday in Germany.");
  });

  it('accepts a legacy display name and adds curated cultural context', async () => {
    const data = await getCountryHolidayData(2026, 'united states', datasetEnv([US_2026]));
    expect(data.holidays[0].culturalInfo?.significance).toMatch(/Gregorian/);
  });

  it('describes regional and bank days without calling them statutory', async () => {
    const env = datasetEnv([shard('JP', 2027, [
      holiday('2027-01-01', "New Year's Day"),
      holiday('2027-12-31', "New Year's Eve", { type: 'observance', providerType: 'bank' })
    ], 'Japan'), shard('GB', 2027, [
      holiday('2027-01-01', "New Year's Day"),
      holiday('2027-03-17', "St Patrick's Day", { global: false, subdivisionCodes: ['GB-NIR'], jurisdictions: ['GB/NIR'] })
    ], 'United Kingdom')]);

    const jp = await getCountryHolidayData(2027, 'JP', env);
    expect(jp.holidays[1].description).toMatch(/bank holiday in Japan; .*not included in the default public calendar/);
    const gb = await getCountryHolidayData(2027, 'GB', env);
    expect(gb.holidays[1].description).toBe("St Patrick's Day is a public holiday in parts of United Kingdom.");
  });

  it('keeps a description the dataset already carries', async () => {
    const env = datasetEnv([shard('CN', 2026, [
      holiday('2026-01-01', "New Year's Day"),
      holiday('2026-02-04', '立春', { type: 'seasonal', subtype: 'solar-term', description: 'One of the 24 solar terms.' })
    ])]);
    const data = await getCountryHolidayData(2026, 'CN', env);
    expect(data.holidays[1].description).toBe('One of the 24 solar terms.');
  });

  it('reports a country outside the pinned coverage as unsupported without reading assets', async () => {
    const env = datasetEnv([US_2026]);
    expect((await getCountryHolidayData(2026, 'ZZ', env)).quality.status).toBe('unsupported');
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['no country list', false],
    ['a truncated country list', [{ code: 'GB', name: 'United Kingdom', popular: true }]],
    ['a malformed nonempty list', [{}]],
    ['a list of nulls', [null]]
  ])('reports a missing shard of a covered country as unavailable with %s', async (_label, countries) => {
    const env = datasetEnv([], { countries });
    expect((await getCountryHolidayData(2027, 'US', env)).quality).toMatchObject({ status: 'unavailable', reason: 'dataset shard missing' });
  });

  it.each([
    ['an empty holiday list', []],
    ['a row without scope', [{ ...holiday('2026-01-01', 'New Year'), scope: undefined }]],
    ['a scope that contradicts the type', [holiday('2026-01-01', 'New Year'), { ...holiday('2026-02-01', 'Other'), type: 'observance', scope: 'public' }]],
    ['a date outside the year', [holiday('2025-12-31', 'Old Year')]],
    ['an impossible date', [holiday('2026-02-30', 'Nowhere')]],
    ['no public holiday', [holiday('2026-02-14', "Valentine's Day", { type: 'observance' })]],
    ['a duplicate event UID', [holiday('2026-01-01', 'New Year'), holiday('2026-01-01', 'New Year')]],
    ['an unknown type', [holiday('2026-01-01', 'New Year'), { ...holiday('2026-02-01', 'Other'), type: 'bank', scope: 'extended' }]]
  ])('rejects a shard with %s as unavailable', async (_label, rows) => {
    const env = datasetEnv([shard('US', 2026, rows)]);
    expect((await getCountryHolidayData(2026, 'US', env)).quality).toMatchObject({ status: 'unavailable', reason: 'dataset shard malformed' });
  });

  it('reports an unreadable or malformed shard as unavailable, never as an empty year', async () => {
    const failing = datasetEnv([], { failing: ['US'] });
    expect((await getCountryHolidayData(2026, 'US', failing)).quality.status).toBe('unavailable');

    const throwing = datasetEnv([], { throwing: ['US'] });
    expect((await getCountryHolidayData(2026, 'US', throwing)).quality.status).toBe('unavailable');

    const wrongYear = datasetEnv([], { files: { '/data/holidays/US/2026.json': JSON.stringify(shard('US', 2025, [])) } });
    expect((await getCountryHolidayData(2026, 'US', wrongYear)).quality.status).toBe('unavailable');

    const badRow = datasetEnv([shard('US', 2026, [{ name: 'X', date: 'tomorrow' }])]);
    expect((await getCountryHolidayData(2026, 'US', badRow)).quality.status).toBe('unavailable');

    const notJson = datasetEnv([], { files: { '/data/holidays/US/2026.json': '<html>' } });
    expect((await getCountryHolidayData(2026, 'US', notJson)).quality.status).toBe('unavailable');
  });

  it('does not read the dataset for an out-of-range year', async () => {
    const env = datasetEnv([US_2026]);
    expect((await getCountryHolidayData(2040, 'US', env)).quality.status).toBe('unsupported');
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });
});

describe('GET /api/holidays', () => {
  it('returns only statutory days by default', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&country=DE'), datasetEnv([DE_2026]));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect(body.scope).toBe('public');
    expect(body.country).toBe('Germany');
    expect(body.holidays.map(entry => entry.name)).toEqual(["New Year's Day"]);
  });

  it('returns the extended set on request; scope=extended means the same', async () => {
    const env = datasetEnv([DE_2026]);
    const all = await (await handleHolidays(request('/api/holidays?year=2026&country=DE&scope=all'), env)).json();
    const extended = await (await handleHolidays(request('/api/holidays?year=2026&country=DE&scope=extended'), env)).json();

    expect(all.scope).toBe('all');
    expect(all.holidays.map(entry => entry.name)).toEqual(["New Year's Day", "Valentine's Day"]);
    expect(extended.scope).toBe('all');
    expect(extended.total).toBe(all.total);
  });

  it('answers a batch request keyed by country', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&countries=US,GB'), datasetEnv([US_2026, GB_2026]));
    const body = await response.json();

    expect(Object.keys(body.countries)).toEqual(['US', 'GB']);
    expect(body.total).toBe(2);
  });

  it('omits prose when asked', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&country=US&description=false'), datasetEnv([US_2026]));
    const body = await response.json();
    expect(body.holidays[0].description).toBeUndefined();
    expect(body.holidays[0].culturalInfo).toBeUndefined();
  });

  it('serves compact JSON', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&country=US'), datasetEnv([US_2026]));
    expect(await response.text()).not.toContain('\n');
  });

  it('rejects unusable parameters', async () => {
    const env = datasetEnv([US_2026]);
    expect((await handleHolidays(request('/api/holidays?year=1900&country=US'), env)).status).toBe(400);
    expect((await handleHolidays(request('/api/holidays?year=2026&country=123'), env)).status).toBe(400);
    expect((await handleHolidays(new Request('https://example.com/api/holidays', { method: 'POST' }), env)).status).toBe(405);
  });

  it('reports one failed country in a batch instead of an empty holiday list', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&countries=DE,US'), datasetEnv([DE_2026], { failing: ['US'] }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.failed).toEqual(['US']);
    // Absent, not empty: the client must be able to tell a failure from a
    // country that genuinely has no holidays.
    expect(body.countries.US).toBeUndefined();
    expect(body.countries.DE.length).toBeGreaterThan(0);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('fails the request when nothing at all resolved', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&countries=DE,JP'), datasetEnv([], { throwing: ['DE', 'JP'] }));
    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers a missing shard of a covered country with 502, not an empty year', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2027&country=US'), datasetEnv([US_2026]));
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.failed).toEqual(['US']);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers an empty shard with 502 and never caches it', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&country=US'), datasetEnv([shard('US', 2026, [])]));
    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers an uncovered country with an explicit unsupported status', async () => {
    const response = await handleHolidays(request('/api/holidays?year=2026&country=ZZ'), datasetEnv([US_2026]));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.qualityByCountry.ZZ.status).toBe('unsupported');
    expect(body.holidays).toEqual([]);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
