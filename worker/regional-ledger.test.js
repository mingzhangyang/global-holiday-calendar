import { test, vi } from 'vitest';
// Synthetic raw-data fixture suite; real official registry is tested separately.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

import assert from 'node:assert/strict';
import { handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { datasetEnv } from './test-helpers.js';
import { fixture, raw } from '../dataset/test/regional-fixtures.mjs';
import { generateIcsContent } from '../src/utils/calendarExport.ts';

const request = (endpoint, args = '') => new Request(`https://example.test/api/${endpoint}?country=US&year=2027${args}`);
const mode = '&jurisdiction=US/CA&regionMode=rule-predicted';
const endpoints = [[handleHolidays,'holidays',''],[handleHolidaySearch,'holidays/search','&q=new'],[handleIcsFeed,'holidays.ics','&years=1']];
const unfold = text => text.replace(/\r\n[ \t]/g, '');

test('exact region API, search and both calendar serializers share the allocated UID', async () => {
  const env = datasetEnv([fixture().shard]);
  const api = await handleHolidays(request('holidays', mode), env);
  assert.equal(api.status, 200);
  const { holidays } = await api.json();
  assert.equal(holidays.length, 1);
  const [row] = holidays;
  assert.equal(row.jurisdiction, 'US/CA');
  assert.equal(row.verification, 'rule-predicted');
  const search = await handleHolidaySearch(request('holidays/search', mode + '&q=new'), env);
  assert.equal(search.status, 200);
  assert.deepEqual((await search.json()).results.map(x => x.id), [row.id]);
  const feed = await handleIcsFeed(request('holidays.ics', mode + '&years=1'), env);
  assert.equal(feed.status, 200);
  for (const ics of [unfold(await feed.text()), unfold(generateIcsContent(row))]) {
    assert.ok(ics.includes(`UID:${row.icsUid}\r\n`));
    assert.ok(ics.includes('STATUS:TENTATIVE'));
  }
});

test('exact region requests fail closed on unresolved ancestor gaps and invalid ledger', async () => {
  const bad = fixture('US',2027,['US','US/CA','US/NY'],[raw('US','2027-02-01','root-only','Unresolved')]).shard;
  const corrupt = fixture().shard;
  corrupt.regionalLedger.recordCount++;
  for (const shard of [bad, corrupt]) {
    const env = datasetEnv([shard]);
    for (const [handler,path,extra] of endpoints) {
      const response = await handler(request(path, mode + extra), env);
      assert.equal(response.status, 503);
      assert.match(response.headers.get('Cache-Control'), /no-store/);
      assert.doesNotMatch(await response.text(), /BEGIN:VCALENDAR/);
    }
  }
});

test('region opt-in is required and unknown paths cannot return national data', async () => {
  const env = datasetEnv([fixture().shard]);
  for (const [handler,path,extra] of endpoints) {
    const gated = await handler(request(path, '&jurisdiction=US/CA' + extra), env);
    assert.equal(gated.status, 503);
    const unknown = await handler(request(path, '&jurisdiction=US/ZZ&regionMode=rule-predicted' + extra), env);
    assert.equal(unknown.status, 400);
    assert.match(unknown.headers.get('Cache-Control'), /no-store/);
  }
  const malformed = await handleHolidaySearch(request('holidays/search', '&regionMode=rule-predicted'), env);
  assert.equal(malformed.status, 400);
});

test('a multi-year region subscription never returns a successful partial calendar', async () => {
  // Next year missing, or loaded but held for review: without an official
  // calendar for the first year, neither may shorten the feed.
  const held = fixture('US',2028,['US','US/CA','US/NY'],[raw('US','2028-02-01','root-only','Unresolved')]).shard;
  for (const shards of [[fixture().shard], [fixture().shard, held]]) {
    const result = await handleIcsFeed(request('holidays.ics', mode + '&years=2'), datasetEnv(shards));
    assert.equal(result.status, 503);
    assert.match(result.headers.get('Cache-Control'), /no-store/);
    assert.doesNotMatch(await result.text(), /BEGIN:VCALENDAR/);
  }
});

test('H2.6A JSON browsing keeps exact local predictions despite unresolved aliases and ancestor gaps', async () => {
  const path = 'US/MD';
  const inventory = ['US', path, 'US/NY'];
  const data = fixture('US', 2027, inventory, [
    raw('US','2027-02-15','presidents','Washington Birthday'),
    raw(path,'2027-02-15','presidents','Presidents Day'),
    raw('US','2027-11-26','root-only','Root only'),
    raw('US/NY','2027-03-01','other-state','Other state only'),
    raw(path,'2027-03-25','state-only','Maryland Day')
  ]).shard;
  const env = datasetEnv([data]);
  const regional = '&jurisdiction=US/MD&regionMode=rule-predicted&scope=public';
  const strict = await handleHolidays(request('holidays', regional), env);
  assert.equal(strict.status, 503);
  const partial = await handleHolidays(request('holidays', regional + '&regionCoverage=available'), env);
  assert.equal(partial.status, 200);
  assert.match(partial.headers.get('Cache-Control'), /no-store/);
  const body = await partial.json();
  assert.equal(body.qualityByCountry.US.status, 'partial');
  assert.equal(body.qualityByCountry.US.verification, 'rule-predicted');
  assert.deepEqual(body.qualityByCountry.US.regionReview, { path, issueCount: 2 });
  assert.deepEqual(body.jurisdictionInventory, inventory);
  assert.deepEqual(body.holidays.map(row => row.name), ['New Year', 'Presidents Day', 'Maryland Day']);
  assert.ok(body.holidays.every(row => row.jurisdiction === path && row.verification === 'rule-predicted'));
  assert.ok(body.holidays.every(row => data.regionalLedger.records.some(record =>
    record.paths.includes(path) && record.id === row.id && record.icsUid === row.icsUid)));
  const batch = await handleHolidays(new Request('https://example.test/api/holidays?countries=US&year=2027' + regional + '&regionCoverage=available'), env);
  assert.equal(batch.status, 200);
  const batchBody = await batch.json();
  assert.deepEqual(batchBody.countries.US, body.holidays);
  assert.deepEqual(batchBody.jurisdictionInventoryByCountry.US, inventory);
  // The strict search and ICS endpoints cannot opt into a partial annual feed.
  for (const [handler, endpoint, query] of [[handleHolidaySearch,'holidays/search','&q=Maryland'], [handleIcsFeed,'holidays.ics','&years=1']]) {
    const result = await handler(request(endpoint, regional + '&regionCoverage=available' + query), env);
    assert.equal(result.status, 503);
    assert.match(result.headers.get('Cache-Control'), /no-store/);
    assert.doesNotMatch(await result.text(), /BEGIN:VCALENDAR/);
  }
});

test('H2.6A withholds all conflicting exact-path rows and never guesses a parent record', async () => {
  const data = fixture('US', 2027, ['US','US/CA','US/NY'], [
    raw('US/CA','2027-02-01','rule-a','Collision'),
    raw('US/CA','2027-02-01','rule-b','Collision'),
    raw('US','2027-03-01','root-only','Parent only')
  ]).shard;
  const response = await handleHolidays(request('holidays', mode + '&regionCoverage=available&scope=all'), datasetEnv([data]));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.holidays.map(row => row.name), ['New Year']);
  assert.equal(body.qualityByCountry.US.status, 'partial');
  assert.ok(body.qualityByCountry.US.issues.some(issue => issue.code === 'same-path-display-conflict'));
});

test('H2.6A does not change ready scopes or accept malformed coverage requests or corrupt data', async () => {
  const env = datasetEnv([fixture().shard]);
  const strict = await handleHolidays(request('holidays', mode), env);
  const browse = await handleHolidays(request('holidays', mode + '&regionCoverage=available'), env);
  assert.equal(browse.status, 200);
  assert.deepEqual(await browse.json(), await strict.json());
  for (const query of ['&regionCoverage=available', mode + '&regionCoverage=other', mode + '&regionCoverage=available&regionCoverage=available']) {
    assert.equal((await handleHolidays(request('holidays', query), env)).status, 400);
  }
  const corrupt = fixture().shard;
  corrupt.regionalLedger.recordCount++;
  const response = await handleHolidays(request('holidays', mode + '&regionCoverage=available'), datasetEnv([corrupt]));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).qualityByCountry.US.regionReview, undefined);
  const unknown = await handleHolidays(request('holidays', '&jurisdiction=US/ZZ&regionMode=rule-predicted&regionCoverage=available'), env);
  assert.equal(unknown.status, 400);
});
