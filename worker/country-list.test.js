import { describe, it, expect } from 'vitest';
import { handleCountries } from './country-list.js';
import { getCountryName } from './countries.js';
import { COVERED_COUNTRY_CODES, isCoveredCountry, validateCountryList } from './coverage.js';
import { datasetEnv } from './test-helpers.js';

const request = new Request('https://example.com/api/countries');
const fullList = () => [...COVERED_COUNTRY_CODES].map(code => ({ code, name: `Name ${code}`, popular: code === 'US' }));

describe('pinned coverage', () => {
  it('is the 199-code inventory the dataset build enforces', () => {
    expect(COVERED_COUNTRY_CODES.size).toBe(199);
    expect(isCoveredCountry('us')).toBe(true);
    expect(isCoveredCountry('ZZ')).toBe(false);
  });

  it.each([
    ['not an array', { countries: [] }],
    ['an empty entry', [...fullList().slice(1), {}]],
    ['a null entry', [...fullList().slice(1), null]],
    ['a missing name', [...fullList().slice(1), { code: fullList()[0].code, name: ' ' }]],
    ['an uncovered code', [...fullList(), { code: 'ZZ', name: 'Nowhere' }]],
    ['a duplicate code', [...fullList(), fullList()[0]]],
    ['a truncated list', fullList().slice(0, 1)]
  ])('rejects a country list with %s', (_label, countries) => {
    expect(() => validateCountryList(countries)).toThrow();
  });
});

describe('GET /api/countries', () => {
  it('serves the generated country list once it matches the pinned coverage', async () => {
    const response = await handleCountries(request, datasetEnv([], { countries: fullList() }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect(body.source).toBe('dataset');
    expect(body.total).toBe(199);
    expect(body.countries[0]).toEqual({ code: fullList()[0].code, name: fullList()[0].name, popular: fullList()[0].popular });
    expect(body.countries.filter(country => country.popular)).toEqual([{ code: 'US', name: 'Name US', popular: true }]);
  });

  it.each([
    ['missing', false],
    ['truncated', [{ code: 'US', name: 'United States', popular: true }]],
    ['malformed', [{}]]
  ])('answers 503, not a shorter picker, when the list is %s', async (_label, countries) => {
    const response = await handleCountries(request, datasetEnv([], { countries }));
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('getCountryName', () => {
  it('uses the curated English name, then Intl, then the code', () => {
    expect(getCountryName('tr')).toBe('Türkiye');
    expect(getCountryName('ZW')).toBe('Zimbabwe');
    expect(getCountryName('XX')).toBe('XX');
  });
});
