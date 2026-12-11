import { describe, it, expect } from 'vitest';
import { handleCountries } from './country-list.js';
import { getCountryName } from './countries.js';
import { datasetEnv } from './test-helpers.js';

const request = new Request('https://example.com/api/countries');

describe('GET /api/countries', () => {
  it('serves the generated country list, popular countries flagged', async () => {
    const env = datasetEnv([], { countries: [
      { code: 'US', name: 'United States', popular: true },
      { code: 'ZW', name: 'Zimbabwe', popular: false }
    ] });
    const response = await handleCountries(request, env);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect(body).toEqual({
      source: 'dataset',
      total: 2,
      countries: [
        { code: 'US', name: 'United States', popular: true },
        { code: 'ZW', name: 'Zimbabwe', popular: false }
      ]
    });
  });

  it('answers 503, not an empty list, when the list cannot be read', async () => {
    const response = await handleCountries(request, datasetEnv());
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
