import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index.js';
import { getCountryHolidayData } from './holidays.js';
import { datasetEnabled, toApiHoliday } from './dataset.js';
import {
  LICENSE, MAX_YEAR, MIN_YEAR, SCHEMA, SOURCE, SOURCE_VERSION, canonicalJson, sha256
} from '../tools/holiday-dataset-h15/lib/contract.mjs';
import { TEST_CONTEXT, stubEmptyCache } from './test-helpers.js';

// A synthetic, fully valid release held in a fake R2 bucket. Not real data.
const VERSION = 'test-2027.01';
const digest = () => 'a'.repeat(64);

function row(code, date, name, extra = {}) {
  return {
    countryCode: code, date, name, localName: name, type: 'public', scope: 'public',
    global: true, substitute: false, jurisdictions: [code], subdivisionCodes: [],
    source: SOURCE, sourceVersion: SOURCE_VERSION, providerType: 'public',
    rules: ['rule'], localNameVariants: { [code]: name }, ...extra
  };
}

function shardRows(code, year) {
  return [
    row(code, `${year}-01-01`, "New Year's Day"),
    row(code, `${year}-08-02`, 'Regional Day', {
      global: false, jurisdictions: [`${code}/SC`], subdivisionCodes: [`${code}-SC`]
    }),
    row(code, `${year}-12-31`, "New Year's Eve", { type: 'observance', scope: 'extended', providerType: 'bank' })
  ];
}

async function buildRelease(countries = [{ code: 'JP', name: 'Japan', popular: true }, { code: 'ZW', name: 'Zimbabwe', popular: false }, { code: 'GB', name: 'UK', popular: true }]) {
  const objects = new Map();
  const attribution = 'Global Holiday Calendar test attribution';
  const lockSha256 = digest(), licenseSha256 = 'b'.repeat(64);
  const manifest = {
    schema: SCHEMA, version: VERSION, status: 'release', source: SOURCE, sourceVersion: SOURCE_VERSION,
    license: LICENSE, minYear: MIN_YEAR, maxYear: MAX_YEAR, licenseSha256, lockSha256,
    attributionSha256: await sha256(attribution), licenseReviewReference: 'test', inventoryReference: 'test',
    packageLicense: '(ISC AND CC-BY-3.0)',
    candidateRun: { repoHead: 'c'.repeat(40), lockSha256, licenseSha256, auditSha256: 'd'.repeat(64) },
    countries, entries: {}
  };
  for (const { code } of countries) {
    for (let year = MIN_YEAR; year <= MAX_YEAR; year++) {
      const holidays = shardRows(code, year);
      const text = canonicalJson({ schema: SCHEMA, country: code, year, status: 'complete', source: SOURCE,
        sourceVersion: SOURCE_VERSION, license: LICENSE, dateAuthority: 'rule-calculated', holidays });
      const path = `datasets/${VERSION}/holidays/${code}/${year}.json`;
      objects.set(path, text);
      manifest.entries[`${code}/${year}`] = { path, sha256: await sha256(text), status: 'complete', count: holidays.length, dateAuthority: 'rule-calculated' };
    }
  }
  const manifestText = canonicalJson(manifest);
  objects.set(`datasets/${VERSION}/manifest.json`, manifestText);
  objects.set(`datasets/${VERSION}/attribution.txt`, attribution);
  const bucket = { get: vi.fn(async path => {
    const text = objects.get(path);
    return text === undefined ? null : { size: new TextEncoder().encode(text).length, text: async () => text };
  }) };
  return {
    env: { HOLIDAY_DATASET: bucket, HOLIDAY_DATASET_VERSION: VERSION, HOLIDAY_DATASET_MANIFEST_SHA256: await sha256(manifestText) },
    bucket, attribution
  };
}

const call = (path, env) => worker.fetch(new Request(`https://holiday.example${path}`), env, TEST_CONTEXT);

describe('holiday dataset switch', () => {
  let fetchSpy;
  beforeEach(() => {
    stubEmptyCache();
    fetchSpy = vi.fn(async () => { throw new Error('legacy upstream must not be called'); });
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is off unless HOLIDAY_DATASET_VERSION is set', () => {
    expect(datasetEnabled(undefined)).toBe(false);
    expect(datasetEnabled({})).toBe(false);
    expect(datasetEnabled({ HOLIDAY_DATASET_VERSION: '  ' })).toBe(false);
    expect(datasetEnabled({ HOLIDAY_DATASET_VERSION: VERSION })).toBe(true);
  });

  it('keeps using the legacy providers when the switch is off', async () => {
    const data = await getCountryHolidayData(2027, 'JP', {}, TEST_CONTEXT);
    expect(fetchSpy).toHaveBeenCalled();
    expect(String(fetchSpy.mock.calls[0][0])).toContain('date.nager.at');
    expect(data.quality.status).toBe('unavailable');
  });

  it('serves a verified shard and never calls the legacy upstreams when enabled', async () => {
    const { env } = await buildRelease();
    const data = await getCountryHolidayData(2027, 'JP', env, TEST_CONTEXT);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(data.quality).toMatchObject({ status: 'complete', datasetVersion: VERSION, dateAuthority: 'rule-calculated' });
    expect(data.holidays.map(h => h.name)).toEqual(["New Year's Day", 'Regional Day', "New Year's Eve"]);
    const newYear = data.holidays[0];
    expect(newYear).toMatchObject({ country: 'Japan', countryCode: 'JP', scope: 'public', source: 'date-holidays' });
    expect(newYear.culturalInfo).toBeDefined();
    expect(newYear).not.toHaveProperty('rules');
    expect(newYear).not.toHaveProperty('localNameVariants');
  });

  it('shows regional statutory days only with scope=all', async () => {
    const { env } = await buildRelease();
    const pub = await (await call('/api/holidays?country=JP&year=2027', env)).json();
    expect(pub.holidays.map(h => h.name)).toEqual(["New Year's Day"]);
    const all = await (await call('/api/holidays?country=JP&year=2027&scope=all', env)).json();
    const regional = all.holidays.find(h => h.name === 'Regional Day');
    expect(regional).toMatchObject({ type: 'public', scope: 'extended', global: false, subdivisionCodes: ['JP-SC'] });
    expect(regional.description).toContain('regional public holiday');
  });

  it('fails closed, without falling back to old providers, when misconfigured', async () => {
    const { env } = await buildRelease();
    for (const broken of [
      { ...env, HOLIDAY_DATASET_MANIFEST_SHA256: 'f'.repeat(64) },
      { ...env, HOLIDAY_DATASET: undefined },
      { ...env, HOLIDAY_DATASET_VERSION: 'missing-version' }
    ]) {
      const data = await getCountryHolidayData(2027, 'JP', broken, TEST_CONTEXT);
      expect(data.quality.status).toBe('unavailable');
      expect(data.holidays).toEqual([]);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    const response = await call('/api/holidays?country=JP&year=2027', { ...env, HOLIDAY_DATASET_MANIFEST_SHA256: 'f'.repeat(64) });
    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('reports a country outside the released inventory as unsupported', async () => {
    const { env } = await buildRelease();
    const data = await getCountryHolidayData(2027, 'FR', env, TEST_CONTEXT);
    expect(data.quality.status).toBe('unsupported');
  });

  it('serves the released country inventory, curated countries first', async () => {
    const { env } = await buildRelease();
    const response = await call('/api/countries', env);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source).toBe('dataset');
    expect(body.datasetVersion).toBe(VERSION);
    expect(body.countries.map(c => c.code)).toEqual(['GB', 'JP', 'ZW']);
    expect(body.countries[0]).toMatchObject({ name: 'United Kingdom', popular: true, coverage: 'primary' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to the curated country list, uncached, when the release cannot be read', async () => {
    const { env } = await buildRelease();
    const response = await call('/api/countries', { ...env, HOLIDAY_DATASET_MANIFEST_SHA256: 'f'.repeat(64) });
    const body = await response.json();
    expect(body.source).toBe('fallback');
    expect(body.countries.length).toBeGreaterThan(0);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('serves the attribution bound to the release, and 503 when disabled', async () => {
    const { env, attribution } = await buildRelease();
    const ok = await call('/api/holiday-dataset/attribution', env);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe(attribution);
    const off = await call('/api/holiday-dataset/attribution', {});
    expect(off.status).toBe(503);
    expect(off.headers.get('Cache-Control')).toBe('no-store');
  });

  it('adds the attribution line to ICS feeds built from the dataset', async () => {
    const { env } = await buildRelease();
    const response = await call('/api/holidays.ics?country=JP&year=2027&years=1', env);
    expect(response.status).toBe(200);
    const body = (await response.text()).replace(/\r\n /g, '');
    expect(body).toContain('X-WR-CALDESC:Holiday data derived from date-holidays');
    expect(body).toContain('https://holiday.example/api/holiday-dataset/attribution');
    expect(body).toContain("UID:20270101-New%20Year's%20Day-JP@global-holiday-calendar");
    expect(body).not.toContain('Regional Day');
  });
});

describe('toApiHoliday', () => {
  it('does not change a nationwide or non-public row beyond dropping provenance', () => {
    const shaped = toApiHoliday(row('JP', '2027-12-31', 'Eve', { type: 'observance', scope: 'extended' }), 'Japan');
    expect(shaped).toMatchObject({ scope: 'extended', type: 'observance', country: 'Japan' });
    expect(shaped.description).toBe('Eve is a day observed in Japan.');
  });
});
