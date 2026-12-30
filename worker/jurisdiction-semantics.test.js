import { test, vi } from 'vitest';
// Synthetic raw-data fixture suite; real official registry is tested separately.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

import assert from 'node:assert/strict';
import { handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { holiday, shard, datasetEnv } from './test-helpers.js';

const rows = year => [
  holiday(`${year}-01-01`, 'National Day'),
  holiday(`${year}-02-01`, 'Scotland Day', { global: false, jurisdictions: ['GB/SCT'] }),
  holiday(`${year}-03-01`, 'England Day', { global: false, jurisdictions: ['GB/ENG'] }),
  holiday(`${year}-04-01`, 'Scotland Bank Day', { type: 'observance', providerType: 'bank', global: false, jurisdictions: ['GB/SCT'] }),
];
const make = (year = 2027) => shard('GB', year, rows(year), 'United Kingdom');
const req = (path, extra = '', country = 'GB') => new Request(`https://example.test/api/${path}?country=${country}&year=2027${extra}`);
const names = body => body.holidays.map(h => h.name);
const endpoints = [[handleHolidays, 'holidays', ''], [handleHolidaySearch, 'holidays/search', '&q=day'], [handleIcsFeed, 'holidays.ics', '&years=1']];

test('country default remains root statutory; country-wide extended rows retain regional legal nature', async () => {
  const env = datasetEnv([make()]);
  const national = await handleHolidays(req('holidays'), env);
  assert.equal(national.status, 200);
  assert.deepEqual(names(await national.json()), ['National Day']);
  const all = await handleHolidays(req('holidays', '&scope=all'), env);
  assert.equal(all.status, 200);
  const body = await all.json();
  assert.deepEqual(names(body), ['National Day', 'Scotland Day', 'England Day', 'Scotland Bank Day']);
  assert.equal(body.holidays[1].type, 'public');
  assert.equal(body.holidays[1].scope, 'extended');
  assert.equal(body.holidays[1].legalNature, 'statutory');
  assert.ok(body.jurisdictionInventory.includes('GB/SCT'));
});

test('country-default search and ICS are unchanged by the regional release gate', async () => {
  const env = datasetEnv([make()]);
  const search = await handleHolidaySearch(req('holidays/search', '&q=day'), env);
  assert.equal(search.status, 200);
  assert.deepEqual((await search.json()).results.map(h => h.name), ['National Day']);
  const feed = await handleIcsFeed(req('holidays.ics', '&years=1'), env);
  assert.equal(feed.status, 200);
  const ics = await feed.text();
  assert.match(ics, /SUMMARY:National Day/);
  assert.doesNotMatch(ics, /Scotland Day|England Day|Scotland Bank Day/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
});

test('all three endpoints reject malformed jurisdictions without caching', async () => {
  const env = datasetEnv([make()]);
  for (const [handler, path, extra] of endpoints) {
    for (const value of ['US/CA', 'GB', '', 'GB/SCT&jurisdiction=GB/ENG']) {
      const response = await handler(req(path, `${extra}&jurisdiction=${value}`), env);
      assert.equal(response.status, 400, `${path}: ${value}`);
      assert.match(response.headers.get('Cache-Control') || '', /no-store/);
    }
  }
  assert.equal(env.ASSETS.fetch.mock.calls.length, 0);
});

// Model the lossy v2 rows from the generator regressions: a parent-only
// claim with a missing child; a merged statutory/observance conflict; and a
// national event plus its regional rename. All are valid shard metadata,
// but none is sufficient to serve a complete selected-region calendar.
const unsafeShards = [
  {
    country: 'BA', target: 'BA/BIH/W',
    data: shard('BA', 2027, [
      holiday('2027-01-01', 'National Day'),
      holiday('2027-11-25', 'Statehood Day', { global: false, jurisdictions: ['BA/BIH'] })
    ], 'Bosnia and Herzegovina', ['BA', 'BA/BIH', 'BA/BIH/W', 'BA/BIH/X'])
  },
  {
    country: 'US', target: 'US/AL',
    data: shard('US', 2027, [
      holiday('2027-01-01', 'National Day'),
      holiday('2027-02-15', 'Anthony Day', { type: 'observance', providerType: 'observance' }),
      holiday('2027-03-01', 'Regional Day', { global: false, jurisdictions: ['US/AL', 'US/GA'] })
    ], 'United States', ['US', 'US/AL', 'US/GA'])
  },
  {
    country: 'US', target: 'US/AL',
    data: shard('US', 2027, [
      holiday('2027-01-18', 'Martin Luther King Jr. Day', { localNameVariants: { 'US/AL': 'MLK / Lee Day' } }),
      holiday('2027-01-18', 'MLK / Lee Day', { global: false, jurisdictions: ['US/AL'] })
    ], 'United States', ['US', 'US/AL'])
  }
];

test('omissions, legal conflicts and aliases cannot publish regional holidays, search results or ICS events', async () => {
  for (const { country, target, data } of unsafeShards) {
    const env = datasetEnv([data]);
    const national = await handleHolidays(req('holidays', '&scope=all', country), env);
    assert.equal(national.status, 200);
    const reads = env.ASSETS.fetch.mock.calls.length;
    for (const [handler, path, extra] of endpoints) {
      for (const scope of ['public', 'all']) {
        const response = await handler(req(path, `${extra}&scope=${scope}&jurisdiction=${target}`, country), env);
        assert.equal(response.status, 503, `${path}: ${target}, ${scope}`);
        assert.match(response.headers.get('Cache-Control') || '', /no-store/);
        const body = await response.text();
        assert.match(body, /Regional calendars are not yet available/);
        assert.doesNotMatch(body, /BEGIN:VCALENDAR|"holidays"|"results"/);
      }
    }
    assert.equal(env.ASSETS.fetch.mock.calls.length, reads);
  }
});

test('the gate covers otherwise uniform, unknown, short-search and multi-year region requests', async () => {
  const env = datasetEnv([make()]);
  for (const [handler, path, extra] of endpoints) {
    for (const target of ['GB/SCT', 'GB/BOGUS']) {
      const response = await handler(req(path, `${extra}&jurisdiction=${target}`), env);
      assert.equal(response.status, 503);
      assert.match(response.headers.get('Cache-Control') || '', /no-store/);
    }
  }
  const short = await handleHolidaySearch(req('holidays/search', '&q=&jurisdiction=GB/SCT'), env);
  const multi = await handleIcsFeed(req('holidays.ics', '&years=2&jurisdiction=GB/SCT'), env);
  assert.equal(short.status, 503);
  assert.equal(multi.status, 503);
  assert.equal(env.ASSETS.fetch.mock.calls.length, 0);
});

test('an old schema or broken inventory is unavailable for national requests as before', async () => {
  for (const invalid of [{ ...make(), schema: 'global-holiday-dataset-v1' }, { ...make(), jurisdictionInventory: ['GB'] }]) {
    const env = datasetEnv([invalid]);
    const results = await Promise.all(endpoints.map(([handler, path, extra]) => handler(req(path, extra), env)));
    assert.deepEqual(results.map(r => r.status), [502, 503, 503]);
    for (const response of results) assert.match(response.headers.get('Cache-Control') || '', /no-store/);
  }
});
