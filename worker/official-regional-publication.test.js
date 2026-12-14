import { test } from 'vitest';
import assert from 'node:assert/strict';
import { officialPlans, buildOfficialPublication } from '../shared/official-publication.js';
import { REGIONAL_SCHEMA, validRegionalLedger, selectRegionalClaims } from '../shared/regional-ledger.js';
import { legacySubscriptionUid, validPublicIdentityRows } from '../shared/public-identity.js';
import { handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { holiday, shard, datasetEnv } from './test-helpers.js';

const country = 'GB', year = 2026, scotland = 'GB/SCT', england = 'GB/ENG';
// Real registry tuples and historical UIDs, with a synthetic but fully linked
// v3 envelope/ledger. The root-only claim deliberately leaves an ancestor gap.
function fixture() {
  const plans = officialPlans(country, year), records = new Map();
  const inventory = [country, ...plans.map(plan => plan.path)].sort();
  function add(before, path) {
    let record = records.get(before.id);
    if (!record) {
      record = { ...before, candidateId: before.id, holidayKey: 'hk1-' + before.id.slice(4),
        occurrenceId: 'oc1-' + before.id.slice(4), slot: 1, source: 'date-holidays', sourceVersion: '3.26.0',
        sourceKey: 'fixture:' + before.id, localName: before.name, providerType: 'public', type: 'public',
        legalNature: 'statutory', verification: 'rule-predicted', applicability: 'exact-engine-paths',
        allocation: 'retained', paths: [], labels: [], reviewReasons: [], legacyIds: [] };
      records.set(before.id, record);
    }
    record.paths.push(path);
    let label = record.labels.find(entry => entry.name === before.name);
    if (!label) { label = { name: before.name, localName: before.name, paths: [] }; record.labels.push(label); }
    label.paths.push(path);
  }
  for (const plan of plans) {
    for (const before of [...plan.events.filter(event => event.before).map(event => event.before), ...plan.exclusions.map(event => event.before)]) add(before, plan.path);
  }
  const gap = { id: 'ev1-' + 'f'.repeat(64), date: '2026-02-01', name: 'Fixture ancestor claim', role: 'nominal' };
  add({ ...gap, icsUid: legacySubscriptionUid({ ...gap, countryCode: country }) }, country);
  const rows = [], decisions = [];
  for (const record of records.values()) {
    const legacyId = `dataset-${record.date}-${encodeURIComponent(record.name)}-${country}`;
    const global = record.paths.includes(country);
    record.legacyIds.push(legacyId);
    rows.push(holiday(record.date, record.name, { id: record.id, icsUid: record.icsUid, legacyId,
      global, scope: global ? 'public' : 'extended', jurisdictions: [...record.paths], providerType: 'public',
      substitute: record.role === 'substitute', identity: { status: 'adopted', holidayKey: record.holidayKey,
        occurrenceId: record.occurrenceId, role: record.role, slot: record.slot } }));
    decisions.push({ legacyId, publishedUid: record.icsUid, action: 'retain-adopted-uid',
      variantIds: [record.id], candidateIds: [record.candidateId], reasons: [] });
  }
  const data = shard(country, year, rows, 'United Kingdom', inventory);
  data.regionalLedger = { schema: REGIONAL_SCHEMA, country, year, records: [...records.values()],
    recordCount: records.size, sourceClaims: [...records.values()].reduce((sum, record) => sum + record.paths.length, 0),
    calculatedClaims: 0, legacyDecisions: decisions, reviewedDecisions: [] };
  assert(validPublicIdentityRows(data.holidays, country));
  assert(validRegionalLedger(data.regionalLedger, country, year, inventory, data.holidays));
  assert.equal(selectRegionalClaims(data.regionalLedger, scotland, 'all').status, 'unavailable');
  assert.equal(selectRegionalClaims(data.regionalLedger, scotland, 'public').status, 'unavailable');
  data.officialPublication = buildOfficialPublication(data);
  return data;
}
const request = (endpoint, path, extra = '') => new Request(`https://example.test/api/${endpoint}?country=${country}&year=${year}&jurisdiction=${path}&regionMode=rule-predicted${extra}`);
const endpoints = [[handleHolidays, 'holidays', ''], [handleHolidaySearch, 'holidays/search', '&q=World%20Cup'], [handleIcsFeed, 'holidays.ics', '&years=1']];
const unfold = text => text.replace(/\r\n[ \t]/g, '');

test('real reviewed bank scope reaches exact-path API, search and ICS despite raw ancestor gap', async () => {
  const data = fixture(), env = datasetEnv([data]);
  const plan = officialPlans(country, year).find(p => p.path === scotland);
  const api = await handleHolidays(request('holidays', scotland), env);
  assert.equal(api.status, 200);
  const { holidays: rows, qualityByCountry } = await api.json();
  assert.equal(rows.length, plan.events.length);
  assert.equal(qualityByCountry.GB.officialScope.id, plan.id);
  assert.equal(qualityByCountry.GB.officialScope.path, scotland);
  assert.equal(qualityByCountry.GB.officialScope.basis, 'regional-bank');
  for (const row of rows) {
    assert.equal(row.jurisdiction, scotland);
    assert.equal(row.legalNature, 'bank');
    assert.equal(row.verification, 'official-confirmed');
    assert.equal(row.officialEvidence.basis, 'regional-bank');
    assert.equal(row.officialEvidence.scopeId, plan.id);
  }
  for (const event of plan.events.filter(e => e.before)) assert(rows.some(row => row.id === event.before.id && row.icsUid === event.before.icsUid));
  const added = rows.find(row => row.date === '2026-06-15');
  assert.equal(added.id, plan.events.find(event => !event.before).newIdentity.id);
  assert.equal(added.icsUid, `${added.id}@global-holiday-calendar`);
  const excluded = plan.exclusions.find(event => event.before.date === '2026-04-06').before;
  assert(!rows.some(row => row.id === excluded.id));
  assert(data.regionalLedger.records.some(row => row.id === excluded.id && row.icsUid === excluded.icsUid));
  for (const path of [scotland, england]) {
    const response = await handleHolidaySearch(request('holidays/search', path, '&q=World%20Cup'), env);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).results.map(row => [row.id, row.icsUid]), path === scotland ? [[added.id, added.icsUid]] : []);
    const feed = await handleIcsFeed(request('holidays.ics', path, '&years=1'), env);
    assert.equal(feed.status, 200);
    const text = unfold(await feed.text());
    assert(text.includes(`X-HOLIDAY-SCOPE:${path}\r\n`));
    assert(text.includes('X-HOLIDAY-BASIS:regional-bank'));
    assert(text.includes('STATUS:CONFIRMED'));
    assert.equal(text.includes(`UID:${added.icsUid}\r\n`), path === scotland);
    assert.equal(text.includes(`UID:${excluded.icsUid}\r\n`), path === england);
  }
  const neighbor = await handleHolidays(request('holidays', england), env);
  assert.equal(neighbor.status, 200);
  const other = (await neighbor.json()).holidays;
  assert(other.some(row => row.id === excluded.id && row.icsUid === excluded.icsUid));
  assert(!other.some(row => row.id === added.id));
  for (const [handler, endpoint, extra] of endpoints) {
    const response = await handler(request(endpoint, scotland, extra + '&scope=all'), env);
    assert.equal(response.status, 503);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
  }
});

test('reviewed regional endpoints reject missing and forged overlays or malformed ledger', async () => {
  for (const mutate of [data => delete data.officialPublication,
    data => { data.officialPublication.scopes.find(scope => scope.path === scotland).publicRows.pop(); },
    data => { data.regionalLedger.recordCount++; }]) {
    const data = fixture(); mutate(data);
    const env = datasetEnv([data]);
    for (const [handler, endpoint, extra] of endpoints) {
      const response = await handler(request(endpoint, scotland, extra), env);
      assert.equal(response.status, 503);
      assert.match(response.headers.get('Cache-Control'), /no-store/);
      assert.doesNotMatch(await response.text(), /BEGIN:VCALENDAR/);
    }
  }
});

test('H2.6A browsing cannot bypass the official regional extended-scope gate', async () => {
  const env = datasetEnv([fixture()]);
  const strict = await handleHolidays(request('holidays', scotland, '&scope=all'), env);
  const browse = await handleHolidays(request('holidays', scotland, '&scope=all&regionCoverage=available'), env);
  assert.equal(strict.status, 503);
  assert.equal(browse.status, 503);
  assert.deepEqual(await browse.json(), await strict.json());
});

test('explicit reviewed basis binds API, search and ICS and never falls back', async () => {
  const env = datasetEnv([fixture()]);
  const explicit = '&scope=public&calendarBasis=regional-bank';
  const response = await handleHolidays(request('holidays', scotland, explicit), env);
  assert.equal(response.status, 200);
  const payload = await response.json();
  const automatic = await (await handleHolidays(request('holidays', scotland), env)).json();
  assert.equal(payload.calendarBasis, 'regional-bank');
  assert.deepEqual(payload.holidays, automatic.holidays);
  const found = await handleHolidaySearch(request('holidays/search', scotland, '&q=World%20Cup' + explicit), env);
  assert.equal(found.status, 200);
  assert.equal((await found.json()).calendarBasis, 'regional-bank');
  const feed = await handleIcsFeed(request('holidays.ics', scotland, '&years=1' + explicit), env);
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get('Content-Disposition'), /regional-bank\.ics/);
  assert(unfold(await feed.text()).includes('GB/SCT\\, regional-bank) holidays'));
  for (const [handler, endpoint, extra] of endpoints) {
    const wrong = await handler(request(endpoint, scotland, extra + '&calendarBasis=regional-statutory'), env);
    assert.equal(wrong.status, 503);
    assert.match(wrong.headers.get('Cache-Control'), /no-store/);
    const missing = await handler(new Request(request(endpoint, scotland, extra + '&calendarBasis=regional-bank').url.replace('year=2026','year=2028')), env);
    assert.equal(missing.status, 503);
    for (const invalid of ['&calendarBasis=regional-legal-definition','&calendarBasis=regional-bank&calendarBasis=regional-bank','&scope=all&calendarBasis=regional-bank']) {
      const result = await handler(request(endpoint, scotland, extra + invalid), env);
      assert.equal(result.status, 400);
      assert.match(result.headers.get('Cache-Control'), /no-store/);
    }
  }
});
