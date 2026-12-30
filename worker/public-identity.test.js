import { test, vi } from 'vitest';
// Synthetic raw-data fixture suite; real official registry is tested separately.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

import assert from 'node:assert/strict';
import { isValidShard, handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { buildCalendar, handleIcsFeed } from './ics.js';
import { holiday, shard, datasetEnv } from './test-helpers.js';
import { generateIcsContent } from '../src/utils/calendarExport.ts';
import { legacySubscriptionUid } from '../shared/public-identity.js';

const canonicalId = 'ev1-' + 'a'.repeat(64);
const old = holiday('2027-01-01', 'New Year');
const uid = legacySubscriptionUid({ ...old, countryCode: 'GB' });
const row = { ...old, id: canonicalId, legacyId: old.id, icsUid: uid,
  identity: { status: 'adopted', holidayKey: 'hk1-' + 'b'.repeat(64), occurrenceId: 'oc1-' + 'c'.repeat(64), role: 'nominal', slot: 1 } };
const make = () => shard('GB', 2027, [row]);
const request = path => new Request(`https://example.test/api/${path}`);
const unfold = ics => ics.replace(/\r\n[ \t]/g, '');

test('v3 API, search and both ICS producers retain the allocated identity and subscription UID', async () => {
  const env = datasetEnv([make()]);
  const api = await handleHolidays(request('holidays?country=GB&year=2027'), env);
  assert.equal(api.status, 200);
  const entry = (await api.json()).holidays[0];
  assert.equal(entry.id, canonicalId);
  assert.equal(entry.icsUid, uid);
  assert.equal(entry.legacyId, old.id);
  const search = await handleHolidaySearch(request('holidays/search?country=GB&year=2027&q=new'), env);
  assert.equal(search.status, 200);
  assert.equal((await search.json()).results[0].id, canonicalId);
  const feed = await handleIcsFeed(request('holidays.ics?country=GB&year=2027&years=1'), env);
  assert.equal(feed.status, 200);
  assert.ok(unfold(await feed.text()).includes(`UID:${uid}\r\n`));
  assert.ok(unfold(generateIcsContent(entry)).includes(`UID:${uid}\r\n`));
});

test('damaged identity envelope and previous schema fail closed; serializers use explicit UID', () => {
  assert.equal(isValidShard(make(), 'GB', 2027), true);
  assert.equal(isValidShard({ ...make(), schema: 'global-holiday-dataset-v2' }, 'GB', 2027), false);
  assert.equal(isValidShard({ ...make(), identityRegistry: 'wrong' }, 'GB', 2027), false);
  assert.equal(isValidShard({ ...make(), holidays: [{ ...make().holidays[0], icsUid: 'bad' }] }, 'GB', 2027), false);
  // Pure serializers do not derive a new UID if a later reviewed correction
  // changes the display fields; the current registry rejects such drift.
  const corrected = { ...row, countryCode: 'GB', date: '2027-01-02', name: 'Renamed' };
  assert.ok(unfold(buildCalendar([corrected], 'Test')).includes(`UID:${uid}\r\n`));
  assert.ok(unfold(generateIcsContent(corrected)).includes(`UID:${uid}\r\n`));
});
