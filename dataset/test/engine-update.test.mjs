import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngineAdapter } from '../lib/engine-adapter.mjs';
import { SOURCE_VERSION } from '../lib/contract.mjs';
import { liveShard } from '../lib/live-shard.mjs';
import { rebindOfficial } from '../lib/rebind.mjs';
import { compareShards } from '../engine-diff.mjs';
import { officialUid } from '../../shared/official-publication.js';
import { selectRegionalClaims } from '../../shared/regional-ledger.js';

const read = name => JSON.parse(readFileSync(new URL(`../config/${name}.json`, import.meta.url), 'utf8'));
const config = { schema: 'global-holiday-engine-adapter-v1', engineVersion: SOURCE_VERSION, names: {}, ruleNames: {}, rules: {}, shiftDays: {}, drop: {} };
const row = (date, rule, name) => ({ date: `${date} 00:00:00`, rule, name });

test('the adapter keeps published spellings, rules and dates, and lets corrections through', () => {
  const adapt = createEngineAdapter({ ...config, names: { XX: { 'New Name': 'Old Name' } }, ruleNames: { XX: { eve: 'Festival' } },
    rules: { XX: { '3rd monday in June': '3rd monday after 06-01' } }, shiftDays: { XX: { eve: 1 } }, drop: { XX: { reason: 'x', rules: ['term'] } } });
  assert.deepEqual(adapt('XX', row('2027-01-01', '01-01', 'New Year’s Day ')), { date: '2027-01-01', name: "New Year's Day", rule: '01-01' });
  assert.equal(adapt('XX', row('2027-01-02', '01-02', 'New Name (substitute day)')).name, 'Old Name (substitute day)');
  assert.deepEqual(adapt('XX', row('2027-06-21', '3rd monday in June', 'New Name')), { date: '2027-06-21', name: 'Old Name', rule: '3rd monday after 06-01' });
  assert.deepEqual(adapt('XX', row('2027-02-28', 'eve', 'Eve')), { date: '2027-03-01', name: 'Festival', rule: 'eve' });
  assert.equal(adapt('XX', row('2027-03-01', 'term', 'School term')), null);
  assert.equal(adapt('YY', row('2027-02-28', 'eve', 'Eve')).date, '2027-02-28');
});
test('an adapter reviewed for another engine version is refused', () => {
  assert.throws(() => createEngineAdapter({ ...config, engineVersion: '0.0.1' }), /not reviewed for this date-holidays version/);
  assert.equal(read('engine-adapter').engineVersion, SOURCE_VERSION);
});
test('Canadian federal holidays stay national, and provinces without them are complete', () => {
  const shard = liveShard('CA', 2027), national = shard.holidays.filter(h => h.scope === 'public').map(h => h.date);
  assert.deepEqual(national, read('official-evidence').scopes.find(s => s.id === 'ca-2027-federal-entitlement-nominal').events.map(e => e.date).sort());
  const dates = path => { const r = selectRegionalClaims(shard.regionalLedger, path, 'public'); assert.equal(r.status, 'complete', path); return r.holidays.map(h => h.date); };
  assert(dates('CA/BC').includes('2027-09-30') && !dates('CA/BC').includes('2027-12-26'));
  assert(!dates('CA/ON').includes('2027-09-30') && dates('CA/ON').includes('2027-12-26'));
});
test('rebinding keeps what subscribers have, and stops at a row nobody reviewed', () => {
  const evidence = read('official-evidence'), corrections = read('official-corrections'), publication = read('official-publication');
  const only = { ...publication, scopes: publication.scopes.filter(s => s.id === 'au-2027-regional-statutory-act') };
  const again = rebindOfficial(evidence, corrections, only, liveShard);
  assert.deepEqual([again.changes, again.problems, again.scopes], [[], [], only.scopes]);
  // As if the engine had listed Anzac Day differently when the calendar was published.
  const before = structuredClone(only), anzac = before.scopes[0].events.find(e => e.key === 'labour');
  Object.assign(anzac.before, { id: 'ev1-' + 'a'.repeat(64), name: 'Labour Day (old)', icsUid: 'old-uid@global-holiday-calendar' });
  const moved = rebindOfficial(evidence, corrections, before, liveShard), next = moved.scopes[0].events.find(e => e.key === 'labour');
  assert.deepEqual([next.retainedUid, next.retainedName, officialUid(next)], ['old-uid@global-holiday-calendar', 'Labour Day (old)', 'old-uid@global-holiday-calendar']);
  assert.equal(moved.changes.length, 1);
  const unreviewed = { ...only, scopes: publication.scopes.filter(s => s.id === 'au-2027-regional-expansion-qld') };
  assert.match(rebindOfficial(evidence, { ...corrections, decisions: [] }, unreviewed, liveShard).problems.join(), /not explained by a decision/);
});
test('the comparison reports a changed official calendar and a UID with another name', () => {
  const h = (date, name, icsUid) => ({ date, name, icsUid, scope: 'public' });
  const shard = (rows, official = rows) => ({ country: 'XX', year: 2027, holidays: rows, officialPublication: { scopes: [{ id: 'xx', publicRows: official }] } });
  const base = shard([h('2027-01-01', "New Year's Day", 'a'), h('2027-05-01', 'Labour Day', 'b')]);
  const same = compareShards(base, shard([h('2027-01-01', 'New Year’s Day', 'a'), h('2027-05-01', 'Labour Day', 'b')]));
  assert.deepEqual([same.violations, same.renamed, same.changes, same.kept], [[], [], [], 2]);
  const other = compareShards(base, shard([h('2027-01-01', "New Year's Day", 'a'), h('2027-05-02', 'May Day', 'b'), h('2027-06-01', 'New', 'c')]));
  assert.equal(other.violations.length, 3);
  assert.deepEqual(other.renamed, [['b', ['labour day'], ['may day']]]);
  assert.deepEqual(other.changes.map(c => c.kind), ['moved', 'added']);
  assert.match(compareShards(base, { ...base, officialPublication: undefined }).violations[0], /no longer official/);
});
