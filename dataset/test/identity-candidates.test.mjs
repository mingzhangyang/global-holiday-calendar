import { test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateCountryYear, appendObservances } from '../lib/generator.mjs';
import { getCulturalObservances } from '../../worker/observances.js';
import { buildIdentityShard, selectObservedClaims, newIdentitySummary, addIdentityShard, hashIdentityEvidence, validIdentitySummary } from '../lib/identity-candidates.mjs';

const raw = (date, rule, name, type = 'public', substitute = false) => ({ date: `${date} 00:00:00`, rule, name, type, substitute });
const inventory = ['XX', 'XX/A', 'XX/A/X', 'XX/A/Y', 'XX/B'];
function engine(list, { states = { A: 'A', B: 'B' }, reverse = false } = {}) {
  return class {
    constructor(country, state, region, options) { this.path = [country, state, region].filter(Boolean).join('/'); this.english = !!options?.languages; }
    getCountries() { return { XX: 'Testland' }; }
    getStates() { return states; }
    getRegions(_country, state) { return state === 'A' ? { X: 'X', Y: 'Y' } : {}; }
    getHolidays(year) {
      const rows = [raw(`${year}-01-01`, '01-01', 'New Year'), ...list(this.path, year, this.english)];
      return reverse ? rows.reverse() : rows;
    }
  };
}
function run(list, calculated = [], options = {}) {
  const Engine = engine(list, options), claims = [];
  const root = generateCountryYear(Engine, 'XX', 2027, 'Testland', { onClaim: claim => claims.push(claim) });
  const candidate = appendObservances(root, calculated);
  return { candidate, claims, shard: buildIdentityShard(candidate, claims, calculated) };
}
const record = (shard, rule, type = 'public') => shard.records.find(r => r.sourceKey === rule && r.providerType === type);
const cultural = (extra = {}) => ({ id: 'old-solar-label', countryCode: 'XX', date: '2027-06-21', name: 'Season', localName: 'Season',
  type: 'seasonal', scope: 'extended', source: 'astronomical-calculation', sourceKey: 'june-solstice', ...extra });

test('one recurring rule retains its stable key, occurrence and variant ID across name and date changes', () => {
  const first = run((_p, y) => [raw(`${y}-02-01`, 'source-rule', 'Old name')]).shard;
  const next = run((_p, y) => [raw(`${y}-02-02`, 'source-rule', 'New name')]).shard;
  const a = record(first, 'source-rule'), b = record(next, 'source-rule');
  assert.notEqual(a.date, b.date);
  assert.notEqual(a.name, b.name);
  assert.equal(a.holidayKey, b.holidayKey);
  assert.equal(a.occurrenceId, b.occurrenceId);
  assert.equal(a.id, b.id);
  assert.notDeepEqual(a.legacyPublishedIds, b.legacyPublishedIds);
});

test('same rule and date with national observance versus regional statutory preserves both exact variants', () => {
  const { candidate, shard } = run((p, y) => [raw(`${y}-02-15`, 'rule', 'Anthony Day', p === 'XX' || p === 'XX/B' ? 'observance' : 'public')]);
  const legal = record(shard, 'rule'), observance = record(shard, 'rule', 'observance');
  assert.equal(legal.occurrenceId, observance.occurrenceId);
  assert.notEqual(legal.id, observance.id);
  assert.equal(legal.legalNature, 'statutory');
  assert.equal(legal.scope, 'extended');
  assert.deepEqual(legal.observedPaths, ['XX/A', 'XX/A/X', 'XX/A/Y']);
  assert.deepEqual(observance.observedPaths, ['XX', 'XX/B']);
  assert.ok(legal.reviewReasons.includes('legal-variant-conflict'));
  assert.equal(candidate.holidays.filter(r => r.name === 'Anthony Day').length, 1);
  assert.deepEqual(selectObservedClaims(shard, 'XX/A', 'public').filter(r => r.sourceKey === 'rule').map(r => r.id), [legal.id]);
  assert.equal(selectObservedClaims(shard, 'XX/B', 'public').some(r => r.sourceKey === 'rule'), false);
  const mapping = shard.migration.find(r => r.name === 'Anthony Day');
  assert.equal(mapping.status, 'needs-review');
  assert.equal(mapping.candidateIds.length, 2);
  assert.ok(mapping.reasons.includes('published-identity-split'));
});

test('parent-only and state-only claims never manufacture an omitted child claim', () => {
  const { shard } = run((p, y) => [
    ...(p === 'XX' || p === 'XX/A' ? [raw(`${y}-03-01`, 'root-gap', 'Root gap')] : []),
    ...(p === 'XX/A' || p === 'XX/A/X' ? [raw(`${y}-03-02`, 'state-gap', 'State gap')] : [])
  ]);
  assert.deepEqual(record(shard, 'root-gap').missingDescendantPaths, ['XX/A/X', 'XX/A/Y', 'XX/B']);
  assert.deepEqual(record(shard, 'state-gap').missingDescendantPaths, ['XX/A/Y']);
  assert.equal(selectObservedClaims(shard, 'XX/A/Y').some(r => r.sourceKey === 'root-gap' || r.sourceKey === 'state-gap'), false);
  assert.throws(() => selectObservedClaims(shard, 'XX/Z'), /unknown evidence jurisdiction/);
});

test('all enumerated children without a parent claim never manufacture a state or national claim', () => {
  const { shard } = run((p, y) => p.startsWith('XX/A/') ? [raw(`${y}-04-01`, 'children', 'Child day')] : []);
  const row = record(shard, 'children');
  assert.deepEqual(row.observedPaths, ['XX/A/X', 'XX/A/Y']);
  assert.equal(row.rootClaim, false);
  assert.equal(selectObservedClaims(shard, 'XX/A').some(r => r.id === row.id), false);
  assert.equal(selectObservedClaims(shard, 'XX').some(r => r.id === row.id), false);
  assert.ok(shard.migration.find(r => r.name === 'Child day').reasons.includes('projection-coverage-change'));
});

test('regional label variants preserve labels by path and do not automatically transfer old subscription UIDs', () => {
  const { shard } = run((p, y, en) => [raw(`${y}-05-01`, 'may-rule', p === 'XX/B' ? (en ? 'Local May Day' : 'Local translated May Day') : (en ? 'May Day' : 'Translated May Day'))]);
  const row = record(shard, 'may-rule');
  assert.equal(row.labels.length, 2);
  assert.equal(selectObservedClaims(shard, 'XX/B').find(r => r.id === row.id).label.localName, 'Local translated May Day');
  assert.ok(row.reviewReasons.includes('same-rule-different-name'));
  assert.equal(row.legacyPublishedIds.length, 2);
  assert.ok(shard.migration.filter(m => m.candidateIds.includes(row.id)).every(m => m.reasons.includes('candidate-identity-merge')));
});

test('same name and date under distinct rules retain distinct candidate identities', () => {
  const { shard } = run((_p, y) => [raw(`${y}-06-01`, 'rule-a', 'Same name'), raw(`${y}-06-01`, 'rule-b', 'Same name')]);
  const a = record(shard, 'rule-a'), b = record(shard, 'rule-b');
  assert.notEqual(a.holidayKey, b.holidayKey);
  assert.notEqual(a.id, b.id);
  assert.ok(a.reviewReasons.includes('same-name-date-different-source-key'));
  assert.ok(b.reviewReasons.includes('same-name-date-different-source-key'));
  assert.equal(shard.migration.find(r => r.name === 'Same name').candidateIds.length, 2);
});

test('nominal and substitute roles remain distinct even on the same day', () => {
  const { shard } = run((_p, y) => [raw(`${y}-07-01`, 'role-rule', 'Same day', 'public', false), raw(`${y}-07-01`, 'role-rule', 'Same day', 'public', true)]);
  const rows = shard.records.filter(r => r.sourceKey === 'role-rule');
  assert.equal(rows.length, 2);
  assert.equal(new Set(rows.map(r => r.holidayKey)).size, 1);
  assert.equal(new Set(rows.map(r => r.occurrenceId)).size, 2);
  assert.deepEqual(rows.map(r => r.role).sort(), ['nominal', 'substitute']);
  assert.ok(rows.every(r => r.reviewReasons.includes('role-variant-conflict')));
});

test('multiple dates receive deterministic slots and review instead of one overwritten occurrence', () => {
  const list = (_p, y) => [raw(`${y}-02-01`, 'repeated', 'Early'), raw(`${y}-12-01`, 'repeated', 'Late')];
  const a = run(list).shard, b = run(list, [], { reverse: true }).shard;
  assert.deepEqual(a, b);
  const rows = a.records.filter(r => r.sourceKey === 'repeated');
  assert.deepEqual(rows.map(r => r.slot), [1, 2]);
  assert.ok(rows.every(r => r.reviewReasons.includes('multiple-dates-for-rule-role')));
  assert.notEqual(rows[0].id, rows[1].id);
});

test('cross-year substitute stores actual civil year and raw engine evaluation years, not guessed nominal year', () => {
  const { claims, shard } = run((_p, y) => y === 2028 || y === 2027 ? [raw('2027-12-31', 'next-new-year', 'Observed New Year', 'public', true)] : []);
  const c = claims.find(r => r.rule === 'next-new-year');
  assert.deepEqual(c.evaluationYears, [2027, 2028]);
  const row = record(shard, 'next-new-year');
  assert.equal(row.civilYear, 2027);
  assert.equal(row.role, 'substitute');
  assert.deepEqual(row.labels[0].evaluationYears, [2027, 2028]);
  assert.equal(Object.hasOwn(row, 'nominalDate'), false);
});

test('missing English source name remains evidence rather than an invented translation', () => {
  const { shard } = run((_p, y, en) => en ? [] : [raw(`${y}-08-01`, 'local-rule', 'Local only')]);
  const row = record(shard, 'local-rule');
  assert.ok(row.reviewReasons.includes('missing-english-name'));
  assert.equal(row.labels[0].englishAvailable, false);
  assert.deepEqual(row.labels[0].englishEvaluationYears, []);
});

test('calculated observance uses explicit stable source key, with no inferred regional legal applicability', () => {
  const a = run(() => [], [cultural()]).shard;
  const b = run(() => [], [cultural({ id: 'other-old-label', name: 'Revised label', date: '2027-06-22' })]).shard;
  const one = a.records.find(r => r.sourceKey === 'june-solstice'), two = b.records.find(r => r.sourceKey === 'june-solstice');
  assert.equal(one.id, two.id);
  assert.equal(one.legalNature, 'none');
  assert.equal(one.applicability, 'country-context-only');
  assert.deepEqual(one.contextPaths, ['XX']);
  assert.deepEqual(one.observedPaths, []);
  assert.equal(selectObservedClaims(a, 'XX/A').some(r => r.id === one.id), false);
  assert.throws(() => run(() => [], [cultural({ sourceKey: undefined })]), /invalid calculated identity source/);
  assert.throws(() => run(() => [], [cultural(), cultural({ id: 'another', date: '2027-06-22' })]), /duplicate calculated source key/);
});

test('same-name calculated and legal events are retained for review even when old projection suppresses the calculated event', () => {
  const { shard } = run((_p, y) => [raw(`${y}-06-21`, 'legal-season', 'Season')], [cultural()]);
  const legal = record(shard, 'legal-season'), calc = shard.records.find(r => r.sourceKey === 'june-solstice');
  assert.notEqual(legal.id, calc.id);
  assert.deepEqual(calc.legacyPublishedIds, []);
  assert.ok(calc.reviewReasons.includes('not-in-v2-projection'));
  assert.ok(calc.reviewReasons.includes('same-name-date-different-source-key'));
});

test('legacy projection mapping rejects missing or duplicate IDs, and malformed claims', () => {
  const { candidate, claims } = run(() => []);
  assert.throws(() => buildIdentityShard({ ...candidate, holidays: [...candidate.holidays, candidate.holidays[0]] }, claims, []), /duplicate or missing published row ID/);
  assert.throws(() => buildIdentityShard({ ...candidate, holidays: [{ ...candidate.holidays[0], id: 'invented' }] }, claims, []), /unmatched published identity/);
  assert.throws(() => buildIdentityShard(candidate, [...claims, claims[0]], []), /duplicate identity source claim/);
  assert.throws(() => buildIdentityShard(candidate, [{ ...claims[0], path: 'XX/UNKNOWN' }], []), /invalid identity source claim/);
});

test('the offline evidence summary binds artifact bytes and complete published coverage', async () => {
  const { shard } = run(() => []);
  const summary = newIdentitySummary();
  addIdentityShard(summary, shard);
  const dir = await mkdtemp(join(tmpdir(), 'identity-evidence-'));
  try {
    const path = join(dir, 'identity-candidates.jsonl');
    await writeFile(path, `${JSON.stringify(shard)}\n`);
    const digest = await hashIdentityEvidence(path);
    const manifest = { shardCount: 1, rowCount: 1 };
    summary.sha256 = digest;
    assert.equal(validIdentitySummary(summary, manifest, digest), true);
    assert.equal(validIdentitySummary({ ...summary, shards: 0 }, manifest, digest), false);
    assert.equal(validIdentitySummary({ ...summary, oneToOneCandidates: 0 }, manifest, digest), false);
    await writeFile(path, 'changed');
    assert.equal(validIdentitySummary(summary, manifest, await hashIdentityEvidence(path)), false);
    await rm(path);
    await assert.rejects(hashIdentityEvidence(path), /ENOENT/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('evidence collection does not change the existing candidate or national projection', () => {
  const Engine = engine((p, y) => p === 'XX/A' ? [raw(`${y}-08-01`, 'regional', 'Local Day')] : []);
  const claims = [];
  const before = appendObservances(generateCountryYear(Engine, 'XX', 2027, 'Testland'), []);
  const after = appendObservances(generateCountryYear(Engine, 'XX', 2027, 'Testland', { onClaim: claim => claims.push(claim) }), []);
  assert.deepEqual(after, before);
  assert.ok(claims.length > 0);
  assert.deepEqual(after.jurisdictionInventory, inventory);
});

// Real built-in source declarations: no third-party engine needed here.
test('every calculated source key is explicit, unique within its source and stable across all 199 countries and 21 supported years', async () => {
  const { ruleCountries } = JSON.parse(await readFile(new URL('../config/countries.json', import.meta.url), 'utf8'));
  const countries = ruleCountries.split(' ');
  assert.equal(countries.length, 199);
  for (const country of countries) {
    let previous;
    for (let year = 2015; year <= 2035; year++) {
      const records = getCulturalObservances(year, country);
      assert.ok(records.every(row => /^[a-z0-9-]+$/.test(row.sourceKey ?? '') && row.countryCode === country));
      const keys = records.map(row => `${row.source}/${row.sourceKey}`).sort();
      assert.equal(new Set(keys).size, keys.length);
      if (previous) assert.deepEqual(keys, previous, `${country}/${year}`);
      previous = keys;
    }
  }
});
