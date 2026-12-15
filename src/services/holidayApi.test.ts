import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Holiday } from '../types';
import { installBrowserGlobals } from '../test/browserMocks';
import {
  fetchHolidays,
  readCachedHolidayInfo,
  writeCachedHolidayInfo,
  getHolidayInfoCacheCountry,
  clearCache,
  mergeAcrossCountries,
  getHolidaysForMonth,
  getUpcomingHolidays
} from './holidayApi';

function mockHolidayApi(byCountry: Record<string, Partial<Holiday>[]>) {
  return vi.fn(async (url: string) => {
    const requested = (new URL(url).searchParams.get('countries') ?? '').split(',');
    const countries = Object.fromEntries(requested.map(code => [code, byCountry[code] || []]));

    return {
      ok: true,
      json: async () => ({ year: 2026, scope: 'public', countries, qualityByCountry: Object.fromEntries(requested.map(code => [code, { status: 'complete' }])) })
    };
  });
}

describe('holidayApi - AI info caching', () => {
  beforeEach(() => {
    installBrowserGlobals();
    clearCache();
  });

  it('writes and reads cached holiday AI info successfully', () => {
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en')).toBeNull();

    writeCachedHolidayInfo('Test Holiday', 'US', 'en', 'Detailed background.');
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en')).toBe('Detailed background.');
  });

  it('returns null for expired AI info cache entries', () => {
    const cacheKey = `holiday-info-v5:${JSON.stringify(['Old Holiday', 'US', 'en', String(new Date().getUTCFullYear())])}`;
    globalThis.localStorage.setItem(cacheKey, 'Old cached info');
    globalThis.localStorage.setItem(
      `${cacheKey}-timestamp`,
      String(Date.now() - 8 * 24 * 60 * 60 * 1000)
    );

    expect(readCachedHolidayInfo('Old Holiday', 'US', 'en')).toBeNull();
  });

  it('isolates country and date, and ignores legacy AI entries', () => {
    globalThis.localStorage.setItem('holiday-info-Test Holiday-US-en', 'Old unvalidated background');
    globalThis.localStorage.setItem('holiday-info-Test Holiday-US-en-timestamp', String(Date.now()));
    const v2 = `holiday-info-v2:${JSON.stringify(['Test Holiday', 'US', 'en', '2026'])}`;
    globalThis.localStorage.setItem(v2, 'Year-keyed background');
    globalThis.localStorage.setItem(`${v2}-timestamp`, String(Date.now()));
    // v3 entries used the free-form format before the fixed sections.
    const v3 = `holiday-info-v3:${JSON.stringify(['Test Holiday', 'US', 'en', '2026-01-01'])}`;
    globalThis.localStorage.setItem(v3, 'Free-form background');
    globalThis.localStorage.setItem(`${v3}-timestamp`, String(Date.now()));
    const v4 = `holiday-info-v4:${JSON.stringify(['Test Holiday', 'US', 'en', '2026-01-01'])}`;
    globalThis.localStorage.setItem(v4, 'Unvalidated background');
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en', '2026-01-01')).toBeNull();
    writeCachedHolidayInfo('Test Holiday', 'US', 'en', 'US on 1 January', '2026-01-01');
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en', '2026-01-01')).toBe('US on 1 January');
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en', '2026-01-02')).toBeNull();
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en', '2027-01-01')).toBeNull();
    expect(readCachedHolidayInfo('Test Holiday', 'GB', 'en', '2026-01-01')).toBeNull();
    expect(globalThis.localStorage.getItem(v2)).toBeNull();
    expect(globalThis.localStorage.getItem(v3)).toBeNull();
    expect(globalThis.localStorage.getItem(v4)).toBeNull();
  });

  it('keeps one background per date when a name repeats in a year', () => {
    writeCachedHolidayInfo('Repeated Day', 'US', 'en', 'March background', '2026-03-01');
    writeCachedHolidayInfo('Repeated Day', 'US', 'en', 'September background', '2026-09-01');
    expect(readCachedHolidayInfo('Repeated Day', 'US', 'en', '2026-03-01')).toBe('March background');
    expect(readCachedHolidayInfo('Repeated Day', 'US', 'en', '2026-09-01')).toBe('September background');
  });

  it('gives a regional-only row its own cache identity in the country view', () => {
    const national = { name: "Washington's Birthday", date: '2026-02-16', countryCode: 'US', global: true };
    const georgia = {
      name: "Washington's Birthday", date: '2026-12-24', countryCode: 'US', global: false,
      jurisdictions: ['US/GA']
    };
    const several = { ...georgia, jurisdictions: ['US/GA', 'US', 'US/AL', 'US/GA'] };
    const selected = { ...georgia, jurisdiction: 'US/GA' };

    expect(getHolidayInfoCacheCountry(national)).toBe('US');
    expect(getHolidayInfoCacheCountry(georgia)).toBe('US|US/GA');
    expect(getHolidayInfoCacheCountry(several)).toBe('US|US/AL|US/GA');
    expect(getHolidayInfoCacheCountry(selected)).toBe('US');

    // Preseed the national background, then open the Georgia row as the modal
    // does: its auto-load read and its write go through the same identity.
    writeCachedHolidayInfo(national.name, getHolidayInfoCacheCountry(national), 'en', 'National background', national.date);
    expect(readCachedHolidayInfo(georgia.name, getHolidayInfoCacheCountry(georgia), 'en', georgia.date)).toBeNull();
    writeCachedHolidayInfo(georgia.name, getHolidayInfoCacheCountry(georgia), 'en', 'Georgia background', georgia.date);

    // Reopen both rows.
    expect(readCachedHolidayInfo(georgia.name, getHolidayInfoCacheCountry(georgia), 'en', georgia.date)).toBe('Georgia background');
    expect(readCachedHolidayInfo(national.name, getHolidayInfoCacheCountry(national), 'en', national.date)).toBe('National background');
  });

  it('rejects missing and invalid timestamps and oversized backgrounds', () => {
    const key = `holiday-info-v5:${JSON.stringify(['Test Holiday', 'US', 'en', '2026-01-01'])}`;
    globalThis.localStorage.setItem(key, 'cached');
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en', '2026-01-01')).toBeNull();
    globalThis.localStorage.setItem(`${key}-timestamp`, 'NaN');
    expect(readCachedHolidayInfo('Test Holiday', 'US', 'en', '2026-01-01')).toBeNull();
    writeCachedHolidayInfo('Oversized', 'US', 'en', 'x'.repeat(24001), '2026-01-01');
    expect(readCachedHolidayInfo('Oversized', 'US', 'en', '2026-01-01')).toBeNull();
  });
});

describe('holidayApi - empty query handling', () => {
  beforeEach(() => {
    installBrowserGlobals();
    clearCache();
  });

  it('does not call the API when no country is selected', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(getHolidaysForMonth(2026, 0, [])).resolves.toEqual({
      holidaysByDate: {},
      failedCountries: [],
      qualityByCountry: {}
    });
    await expect(getUpcomingHolidays({ countries: [] })).resolves.toEqual([]);

    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('holidayApi - month data is fetched once per country', () => {
  beforeEach(() => {
    installBrowserGlobals();
    clearCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('batches countries into a single request and serves later calls from cache', async () => {
    const fetchMock = mockHolidayApi({
      US: [{ name: "New Year's Day", date: '2026-01-01', countryCode: 'US', type: 'public', scope: 'public' }],
      GB: [{ name: "New Year's Day", date: '2026-01-01', countryCode: 'GB', type: 'public', scope: 'public' }]
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await getHolidaysForMonth(2026, 0, ['US', 'GB']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(Object.keys(first.holidaysByDate)).toEqual(['2026-01-01']);

    // The same day reported by both countries collapses into one entry that
    // remembers where it applies.
    expect(first.holidaysByDate['2026-01-01']).toHaveLength(1);
    expect(first.holidaysByDate['2026-01-01'][0].countryCodes.slice().sort()).toEqual(['GB', 'US']);

    await getHolidaysForMonth(2026, 0, ['US', 'GB']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the countries that resolved when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })));

    const { holidaysByDate, failedCountries } = await getHolidaysForMonth(2026, 0, ['US']);

    expect(holidaysByDate).toEqual({});
    expect(failedCountries).toEqual(['US']);
  });

  it('looks into the following year for upcoming holidays', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const params = new URL(url).searchParams;
      const year = params.get('year');
      const countries = (params.get('countries') ?? '').split(',');

      const holidays = year === '2027'
        ? [{ name: "New Year's Day", date: '2027-01-01', countryCode: 'US', type: 'public', scope: 'public' }]
        : [];

      return {
        ok: true,
        json: async () => ({ countries: Object.fromEntries(countries.map(code => [code, holidays])), qualityByCountry: Object.fromEntries(countries.map(code => [code, { status: 'complete' }])) })
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const upcoming = await getUpcomingHolidays({
      fromDate: new Date(2026, 11, 28),
      countries: ['US'],
      limit: 1
    });

    expect(upcoming).toHaveLength(1);
    expect(upcoming[0].date).toBe('2027-01-01');
  });
});

/** Test fixtures only carry the fields the merge actually reads. */
function asHolidays(records: Partial<Holiday>[]): Holiday[] {
  return records.map(record => ({ type: 'public', scope: 'public', ...record }) as Holiday);
}

describe('mergeAcrossCountries', () => {
  it('merges identical holidays and keeps every country code', () => {
    const merged = mergeAcrossCountries(asHolidays([
      { name: 'Christmas Day', date: '2026-12-25', countryCode: 'US', countryCodes: ['US'] },
      { name: 'Christmas day', date: '2026-12-25', countryCode: 'GB', countryCodes: ['GB'] },
      { name: 'Boxing Day', date: '2026-12-26', countryCode: 'GB', countryCodes: ['GB'] }
    ]));

    expect(merged).toHaveLength(2);
    expect(merged[0].countryCodes).toEqual(['US', 'GB']);
  });

  it('does not collapse legal differences or regional holidays with the same name and date', () => {
    const common = { name: 'Common Day', date: '2027-02-01' };
    const merged = mergeAcrossCountries(asHolidays([
      { ...common, countryCode: 'US', legalNature: 'statutory', global: true, jurisdictions: ['US'] },
      { ...common, countryCode: 'GB', legalNature: 'statutory', global: true, jurisdictions: ['GB'] },
      { ...common, countryCode: 'JP', type: 'observance', scope: 'extended', legalNature: 'bank' },
      { ...common, countryCode: 'US', legalNature: 'statutory', global: false, scope: 'extended', jurisdictions: ['US/CA'] },
      { ...common, countryCode: 'US', legalNature: 'statutory', global: true, substitute: true },
      { ...common, countryCode: 'GB', legalNature: 'statutory', global: false, scope: 'extended', jurisdictions: ['GB/SCT'] }
    ]));
    expect(merged).toHaveLength(5);
    expect(merged[0].countryCodes).toEqual(['US', 'GB']);
    expect(merged[0].jurisdictions).toEqual(['GB', 'US']);
    expect(merged.filter(row => row.global === false).map(row => row.jurisdictions)).toEqual([['US/CA'], ['GB/SCT']]);
  });

  it('keeps distinct same-country canonical IDs inside cross-country display groups', () => {
    const common = { name: 'Same Day', date: '2027-01-01', global: true };
    const merged = mergeAcrossCountries(asHolidays([
      { ...common, id: 'first-us', countryCode: 'US' },
      { ...common, id: 'first-gb', countryCode: 'GB' },
      { ...common, id: 'second-gb', countryCode: 'GB' },
      { ...common, id: 'first-gb', countryCode: 'GB' },
      { ...common, id: 'second-us', countryCode: 'US' }
    ]));
    expect(merged.map(row => row.id)).toEqual(['first-us', 'second-gb']);
    expect(merged.map(row => row.countryCodes)).toEqual([['US', 'GB'], ['GB', 'US']]);
  });

  it('keeps different holidays that fall on the same date apart', () => {
    const merged = mergeAcrossCountries(asHolidays([
      { name: 'Constitution Day', date: '2026-05-03', countryCode: 'PL', countryCodes: ['PL'] },
      { name: 'Golden Week', date: '2026-05-03', countryCode: 'JP', countryCodes: ['JP'] }
    ]));

    expect(merged).toHaveLength(2);
  });
});

describe('holidayApi - cache identity', () => {
  beforeEach(() => {
    installBrowserGlobals();
    clearCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not let a prose-free payload answer a request that wants prose', async () => {
    const fetchMock = mockHolidayApi({
      DE: [{ date: '2026-01-01', name: "New Year's Day", type: 'public', scope: 'public' }]
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchHolidays({ year: 2026, countries: ['DE'], includeDescription: false });
    await fetchHolidays({ year: 2026, countries: ['DE'], includeDescription: true });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('lets a full payload answer a prose-free request', async () => {
    const fetchMock = mockHolidayApi({
      DE: [{ date: '2026-01-01', name: "New Year's Day", type: 'public', scope: 'public' }]
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchHolidays({ year: 2026, countries: ['DE'], includeDescription: true });
    await fetchHolidays({ year: 2026, countries: ['DE'], includeDescription: false });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('holidayApi - partial failures', () => {
  beforeEach(() => {
    installBrowserGlobals();
    clearCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports a country the Worker could not answer for instead of showing it empty', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        year: 2026,
        scope: 'public',
        countries: {
          DE: [{ date: '2026-01-01', name: "New Year's Day", type: 'public', scope: 'public' }]
        },
        qualityByCountry: { DE: { status: 'complete' }, JP: { status: 'unavailable' } },
        failed: ['JP']
      })
    })));

    const { byCountry, failedCountries } = await fetchHolidays({
      year: 2026,
      countries: ['DE', 'JP']
    });

    expect(byCountry.DE).toHaveLength(1);
    expect(byCountry.JP).toBeUndefined();
    expect(failedCountries).toEqual(['JP']);
  });
});

describe('H1 data quality', () => {
  beforeEach(() => { installBrowserGlobals(); clearCache(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('does not persist partial or unconfirmed results and recovers on retry', async () => {
    const response = (status: string) => ({ ok: true, json: async () => ({ countries: { US: [] }, qualityByCountry: { US: { status } } }) });
    const fetchMock = vi.fn().mockResolvedValueOnce(response('partial')).mockResolvedValueOnce(response('complete'));
    vi.stubGlobal('fetch', fetchMock);
    expect((await fetchHolidays({ year: 2026, countries: ['US'] })).qualityByCountry.US.status).toBe('partial');
    expect((await fetchHolidays({ year: 2026, countries: ['US'] })).qualityByCountry.US.status).toBe('complete');
    await fetchHolidays({ year: 2026, countries: ['US'] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('marks expired complete empty snapshots stale on failure for concurrent callers', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
    const fetchMock = mockHolidayApi({ US: [] });
    vi.stubGlobal('fetch', fetchMock);
    await fetchHolidays({ year: 2026, countries: ['US'] });
    vi.setSystemTime(new Date('2026-12-03T00:00:00Z'));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })));
    const results = await Promise.all([fetchHolidays({ year: 2026, countries: ['US'] }), fetchHolidays({ year: 2026, countries: ['US'] })]);
    for (const result of results) {
      expect(result.byCountry.US).toEqual([]);
      expect(result.qualityByCountry.US.status).toBe('stale');
    }
  });

  it('does not cache a legacy success response without quality metadata', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ countries: { US: [] } }) }));
    vi.stubGlobal('fetch', fetchMock);
    for (let i = 0; i < 2; i++) {
      expect((await fetchHolidays({ year: 2026, countries: ['US'] })).qualityByCountry.US.status).toBe('partial');
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
