import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildProjections, verifyProjections, projectScope } from '../lib/rule-projections.mjs';
import { compareDates, confirmProjection } from '../lib/confirm-projection.mjs';
import { officialPublicationRegistry, withProjections, indexOfficialPlans, publicationSummary } from '../../shared/official-publication.js';

const text = name => readFileSync(new URL(`../config/${name}.json`, import.meta.url), 'utf8'), read = name => JSON.parse(text(name));
const evidence = read('official-evidence'), rules = read('holiday-rules'), intake = read('us-state-governance'), inputs = { evidence, rules, intake }, committed = read('rule-projections');
const byId = id => committed.scopes.find(s => s.id === id);
const uid = e => e.before?.icsUid ?? `${e.newIdentity.id}@global-holiday-calendar`;

// The engine rows recorded with each calendar; the publication audit compares them with the real build.
const published = [...officialPublicationRegistry.scopes, ...committed.scopes];
const recorded = scope => [...scope.events.flatMap(e => e.before ? [e.before] : []), ...scope.exclusions.map(e => e.before)];
function shardFor(country, year) {
  const records = new Map();
  for (const scope of published.filter(s => s.country === country && s.year === year)) for (const row of recorded(scope)) {
    const record = records.get(row.id) ?? { ...row, paths: [], labels: [], type: 'public', legalNature: 'statutory', providerType: 'public' };
    // Two calendars of one region record the same engine row.
    if (!record.paths.includes(scope.path)) {
      record.paths.push(scope.path);
      record.labels.push({ name: row.name, localName: row.name, paths: [scope.path] });
    }
    records.set(row.id, record);
  }
  return { country, year, holidays: [], jurisdictionInventory: [country, ...new Set([...records.values()].flatMap(r => r.paths))], regionalLedger: { records: [...records.values()] } };
}

// Checked against the statutes and earlier official lists. California: SB 1394 moves Farmworkers Day to April 10 from 2027.
const EXPECTED = {
  'us-2028-nh-statutory': '01-01 01-17 02-21 05-29 07-04 09-04 10-09 11-07 11-11 11-23 12-25',
  'us-2028-nh-named-employee': '01-17 02-21 05-29 07-04 09-04 11-10 11-23 11-24 12-25',
  'us-2028-md-state-employee': '01-17 02-21 05-29 06-19 07-04 09-04 10-09 11-07 11-10 11-23 11-24 12-25',
  'us-2027-ca-excluded-employee': '01-01 01-18 02-15 04-10 05-31 07-05 09-06 11-11 11-25 11-26 12-25',
  'us-2028-ca-excluded-employee': '01-01 01-17 02-21 04-10 05-29 07-04 09-04 11-11 11-23 11-24 12-25',
  'au-2028-regional-statutory-nsw': '01-01 01-03 01-26 04-14 04-15 04-16 04-17 04-25 06-12 10-02 12-25 12-26'
};

test('calculated calendars hold exactly the expected dates and never count as official', () => {
  assert.deepEqual(committed.scopes.map(s => s.id).sort(), Object.keys(EXPECTED).sort());
  for (const scope of committed.scopes) {
    assert.equal(scope.events.map(e => e.date.slice(5)).join(' '), EXPECTED[scope.id], scope.id);
    assert.equal(scope.verification, 'rule-projected');
    assert.match(scope.scopeNote, /await official confirmation and may change/);
    assert(!evidence.scopes.some(s => s.path === scope.path && s.basis === scope.basis && s.year === scope.year));
    // Country-wide lists stay as they are until the dates are official.
    assert.equal(scope.countryInventory, 'exclude');
  }
  assert.equal(publicationSummary().scopes, evidence.scopes.filter(s => s.comparisonPolicy === 'reviewed').length);
  assert.equal(publicationSummary().projectedScopes, committed.scopes.length);
});

test('the committed file follows from the rules; an edited rule or date is detected', async () => {
  assert.deepEqual(await buildProjections(inputs, shardFor), committed);
  const stale = structuredClone(committed); stale.scopes[0].events[0].date = '2028-01-02';
  await assert.rejects(verifyProjections(stale, inputs, shardFor), /out of date/);
  const changed = structuredClone(rules);
  delete changed.ruleSets.find(r => r.id === 'us-md-state-employee').observance.previous;
  await assert.rejects(verifyProjections(committed, { ...inputs, rules: changed }, shardFor));
});

test('rules that miss a law already on record are refused', async () => {
  const outdated = structuredClone(rules), ruleSet = outdated.ruleSets.find(r => r.id === 'us-ca-state-employee');
  const rule = ruleSet.rules.find(r => r.key === 'farmworkers');
  rule.date = { kind: 'fixed', month: 3, day: 31 }; delete rule.exceptions;
  await assert.rejects(buildProjections({ ...inputs, rules: outdated }, shardFor), /contradict the reviewed record us-ca-2027-regional-state-employee/);
  const farmworkers = byId('us-2027-ca-excluded-employee');
  assert.equal(farmworkers.events.find(e => e.key === 'farmworkers').before, null);
  assert(farmworkers.exclusions.some(x => x.before.date === '2027-03-31'));
  assert(farmworkers.sourceIds.includes('ca-sb1394-text'));
});

test('a calendar that needs judgement is not calculated', async () => {
  const ruleSet = rules.ruleSets.find(r => r.id === 'us-md-state-employee');
  const official = evidence.scopes.filter(s => s.path === ruleSet.path).sort((a, b) => a.year - b.year);
  assert.throws(() => projectScope(ruleSet, 2031, official, shardFor('US', 2028)));
  const twice = shardFor('US', 2028), row = twice.regionalLedger.records.find(r => r.date === '2028-12-25' && r.paths.includes('US/MD'));
  twice.regionalLedger.records.push({ ...row, id: 'ev1-' + 'e'.repeat(64) });
  assert.throws(() => projectScope(ruleSet, 2028, official, twice), /ambiguous projection/);
  // Alabama depends on yearly proclamations, so its rules end with the reviewed years.
  await assert.rejects(buildProjections(inputs, shardFor, { through: 2028, ruleSets: ['us-al-statutory'] }));
});

test('an official calendar replaces the calculated one without editing the latter', () => {
  const projection = byId('us-2028-nh-statutory');
  const { verification, ...rest } = projection;
  assert.equal(verification, 'rule-projected');
  const official = { ...officialPublicationRegistry, scopes: [...officialPublicationRegistry.scopes, { ...rest, id: 'official-nh', verification: 'official-confirmed' }],
    defaultScopes: { ...officialPublicationRegistry.defaultScopes, 'US/NH/2028': 'official-nh' } };
  const served = withProjections(official, committed), group = served.scopes.filter(s => s.path === 'US/NH' && s.year === 2028);
  assert.deepEqual(group.map(s => [s.id, s.verification]), [['official-nh', 'official-confirmed'], ['us-2028-nh-named-employee', 'rule-projected']]);
  assert.equal(served.defaultScopes['US/NH/2028'], 'official-nh');
  indexOfficialPlans(served);
  // Before that, the path keeps last year's default among two calculated calendars.
  assert.equal(withProjections(officialPublicationRegistry, committed).defaultScopes['US/NH/2028'], 'us-2028-nh-statutory');
});

test('confirmation reports any difference and otherwise changes only the status', async () => {
  const id = 'us-2028-md-state-employee', projection = byId(id), dates = projection.events.map(e => e.date);
  assert.deepEqual(compareDates(projection, dates), { onlyOfficial: [], onlyCalculated: [] });
  const other = dates.map(d => d === '2028-11-10' ? '2028-11-13' : d);
  assert.deepEqual(compareDates(projection, other), { onlyOfficial: ['2028-11-13'], onlyCalculated: [{ date: '2028-11-10', name: 'Veterans Day' }] });
  for (const bad of [[], [dates[0], dates[0]], ['2027-12-31', ...dates], ['17 January']]) assert.throws(() => compareDates(projection, bad));

  const texts = { evidence: text('official-evidence'), corrections: text('official-corrections'), publication: text('official-publication'), rules: text('holiday-rules'), intake: text('us-state-governance') };
  // The recorded rows of every published calendar, as the build would supply them.
  const decisions = JSON.parse(texts.corrections).decisions, planOf = scope => published.find(p => p.id === scope.id);
  const engineRow = x => ({ sourceKey: 'recorded', providerType: 'public', ...(decisions.find(d => d.id === x.correctionId)?.before ?? x.before) });
  const loadContext = async () => ({ publicShard: shardFor, publishedRows: s => recorded(planOf(s)),
    engineRows: s => [...planOf(s).events.filter(e => e.before), ...planOf(s).exclusions].map(x => ({ ...engineRow(x), path: s.path })) });
  const source = { id: 'md-dbm-2028', authority: 'Test authority', url: 'https://example.test/2028', document: '2028 schedule' };
  const input = { projections: committed, id, source, checkedOn: '2027-06-01', texts, loadContext };
  assert.equal((await confirmProjection({ ...input, dates: other })).status, 'different');
  await assert.rejects(confirmProjection({ ...input, id: 'us-2028-unknown', dates }), /unknown calculated calendar/);
  await assert.rejects(confirmProjection({ ...input, dates, source: { ...source, url: 'http://example.test' } }));
  const { status, files } = await confirmProjection({ ...input, dates });
  assert.equal(status, 'confirmed');
  const registry = JSON.parse(files.publication), scope = registry.scopes.find(s => s.id === id);
  assert.equal(scope.verification, 'official-confirmed');
  assert.deepEqual(scope.sourceIds, ['md-dbm-2028', 'md-employee-law', 'md-observed-law', 'md-general-law']);
  assert.deepEqual(scope.events.map(e => [e.key, e.date, e.officialId, uid(e)]), projection.events.map(e => [e.key, e.date, e.officialId, uid(e)]));
  assert(!withProjections(registry, committed).scopes.some(s => s.id === id && s.verification === 'rule-projected'));
  assert(JSON.parse(files.rules).ruleSets.find(r => r.id === 'us-md-state-employee').scopeRefs.includes(`official-evidence:${id}`));
});
