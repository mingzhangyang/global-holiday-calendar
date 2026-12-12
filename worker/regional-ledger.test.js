import { test, vi } from 'vitest';
// Synthetic raw-data fixture suite; real official registry is tested separately.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));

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
  const env = datasetEnv([fixture().shard]);
  const result = await handleIcsFeed(request('holidays.ics', mode + '&years=2'), env);
  assert.equal(result.status, 503);
  assert.match(result.headers.get('Cache-Control'), /no-store/);
  assert.doesNotMatch(await result.text(), /BEGIN:VCALENDAR/);
});
