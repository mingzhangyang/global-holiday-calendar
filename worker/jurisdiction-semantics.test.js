import { test } from 'vitest';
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
const req = (path, extra = '') => new Request(`https://example.test/api/${path}?country=GB&year=2027${extra}`);
const names = body => body.holidays.map(h => h.name);

test('country default and selected region use different scopes without demoting regional holidays', async () => {
  const env = datasetEnv([make()]);
  const national = await handleHolidays(req('holidays'), env);
  assert.equal(national.status, 200);
  assert.deepEqual(names(await national.json()), ['National Day']);
  const regional = await handleHolidays(req('holidays', '&jurisdiction=GB/SCT'), env);
  assert.equal(regional.status, 200);
  const body = await regional.json();
  assert.deepEqual(names(body), ['National Day', 'Scotland Day']);
  assert.equal(body.holidays[1].type, 'public');
  assert.equal(body.holidays[1].scope, 'extended');
  assert.equal(body.holidays[1].legalNature, 'statutory');
  assert.ok(body.jurisdictionInventory.includes('GB/SCT'));
  const all = await handleHolidays(req('holidays', '&jurisdiction=GB/SCT&scope=all'), env);
  assert.deepEqual(names(await all.json()), ['National Day', 'Scotland Day', 'Scotland Bank Day']);
});

test('search and ICS respect the same selected-region statutory scope', async () => {
  const env = datasetEnv([make()]);
  const search = await handleHolidaySearch(req('holidays/search', '&q=day&jurisdiction=GB/SCT'), env);
  assert.equal(search.status, 200);
  assert.deepEqual((await search.json()).results.map(h => h.name), ['National Day', 'Scotland Day']);
  const feed = await handleIcsFeed(req('holidays.ics', '&years=1&jurisdiction=GB/SCT'), env);
  assert.equal(feed.status, 200);
  const ics = await feed.text();
  assert.match(ics, /SUMMARY:Scotland Day/);
  assert.match(ics, /SUMMARY:National Day/);
  assert.doesNotMatch(ics, /England Day|Scotland Bank Day/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
});

test('all three endpoints reject malformed and unknown jurisdictions without caching', async () => {
  const env = datasetEnv([make()]);
  for (const [handler, path, extra] of [[handleHolidays, 'holidays', ''], [handleHolidaySearch, 'holidays/search', '&q=day'], [handleIcsFeed, 'holidays.ics', '&years=1']]) {
    for (const value of ['GB/BOGUS', 'US/CA', 'GB', '']) {
      const response = await handler(req(path, `${extra}&jurisdiction=${value}`), env);
      assert.equal(response.status, 400, `${path}: ${value}`);
      assert.match(response.headers.get('Cache-Control') || '', /no-store/);
    }
  }
});

test('an old schema or broken inventory is unavailable, not an empty regional calendar', async () => {
  for (const invalid of [{ ...make(), schema: 'global-holiday-dataset-v1' }, { ...make(), jurisdictionInventory: ['GB'] }]) {
    const env = datasetEnv([invalid]);
    const results = await Promise.all([
      handleHolidays(req('holidays', '&jurisdiction=GB/SCT'), env),
      handleHolidaySearch(req('holidays/search', '&q=day&jurisdiction=GB/SCT'), env),
      handleIcsFeed(req('holidays.ics', '&years=1&jurisdiction=GB/SCT'), env),
    ]);
    assert.deepEqual(results.map(r => r.status), [502, 503, 503]);
    for (const response of results) assert.match(response.headers.get('Cache-Control') || '', /no-store/);
  }
});

test('ICS fails closed when a selected region disappears from a later year', async () => {
  const second = shard('GB', 2028, [holiday('2028-01-01', 'National Day')]);
  const response = await handleIcsFeed(req('holidays.ics', '&years=2&jurisdiction=GB/SCT'), datasetEnv([make(), second]));
  assert.equal(response.status, 503);
  assert.match(response.headers.get('Cache-Control') || '', /no-store/);
});
