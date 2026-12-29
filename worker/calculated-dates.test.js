import { test, vi } from 'vitest';
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

import assert from 'node:assert/strict';
import { handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { holiday, shard, datasetEnv } from './test-helpers.js';
import { legacySubscriptionUid } from '../shared/public-identity.js';
import { calculatedDateCorrections } from '../shared/calculated-date-corrections.js';

const request = path => new Request(`https://example.test/api/${path}`);
const unfold = value => value.replace(/\r\n[ \t]/g, '');

test('corrected calculated dates agree across API, search and ICS without changing the UID', async () => {
  const [id, source, before, after] = calculatedDateCorrections.shards['JP/2025'].find(entry => entry[2] === '2025-02-03');
  const old = holiday(before, 'Setsubun', {type:'cultural',source});
  const uid = legacySubscriptionUid({...old,countryCode:'JP'});
  const row = {...old,id,legacyId:'japanese-season-2025-setsubun',icsUid:uid,
    identity:{status:'adopted',holidayKey:'hk1-'+'a'.repeat(64),occurrenceId:'oc1-'+'b'.repeat(64),role:'observance',slot:1}};
  const env = datasetEnv([shard('JP',2025,[holiday('2025-01-01','New Year'),row])]);
  const api = await handleHolidays(request('holidays?country=JP&year=2025&scope=all'),env);
  assert.equal(api.status,200);
  const entry = (await api.json()).holidays.find(h=>h.id===id);
  assert.equal(entry.date,after);
  assert.equal(entry.icsUid,uid);
  assert.equal(entry.verification,'rule-predicted');
  const pub = await handleHolidays(request('holidays?country=JP&year=2025&scope=public'),env);
  assert.equal(pub.status,200);
  assert(!(await pub.json()).holidays.some(h=>h.id===id));
  const search = await handleHolidaySearch(request('holidays/search?country=JP&year=2025&scope=all&q=setsubun'),env);
  assert.equal(search.status,200);
  const result = (await search.json()).results.find(h=>h.id===id);
  assert.equal(result.date,after);
  assert.equal(result.icsUid,uid);
  const feed = await handleIcsFeed(request('holidays.ics?country=JP&year=2025&years=1&scope=all'),env);
  assert.equal(feed.status,200);
  const event = unfold(await feed.text()).split('BEGIN:VEVENT\r\n').find(s=>s.includes(`UID:${uid}\r\n`));
  assert(event);
  assert(event.includes('DTSTART;VALUE=DATE:20250202\r\n'));
  assert(event.includes('STATUS:TENTATIVE\r\n'));
});


test('Indian cultural festival additions are searchable and exported but never become public holidays', async () => {
  const env = datasetEnv([shard('IN',2027,[holiday('2027-01-26','Republic Day')])]);
  const pub = await handleHolidays(request('holidays?country=IN&year=2027&scope=public'),env);
  assert.equal(pub.status,200);
  assert(!(await pub.json()).holidays.some(row=>/Holi|Diwali/.test(row.name)));
  const extended = await handleHolidays(request('holidays?country=IN&year=2027&scope=all'),env);
  assert.equal(extended.status,200);
  const rows = (await extended.json()).holidays;
  const diwali = rows.find(row=>row.source==='traditional-festival-reference' && row.name.includes('Diwali'));
  assert(diwali); assert.equal(diwali.date,'2027-10-29'); assert.equal(diwali.scope,'extended');
  const search = await handleHolidaySearch(request('holidays/search?country=IN&year=2027&scope=all&q=diwali'),env);
  assert.equal(search.status,200);
  assert((await search.json()).results.some(row=>row.id===diwali.id&&row.icsUid===diwali.icsUid));
  const feed = await handleIcsFeed(request('holidays.ics?country=IN&year=2027&years=1&scope=all'),env);
  assert.equal(feed.status,200);
  const event = unfold(await feed.text()).split('BEGIN:VEVENT\r\n').find(s=>s.includes(`UID:${diwali.icsUid}\r\n`));
  assert(event && event.includes('DTSTART;VALUE=DATE:20271029\r\n') && event.includes('STATUS:TENTATIVE\r\n'));
});
