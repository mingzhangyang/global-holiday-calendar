import { test } from 'vitest';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { verifyReviewedRegionalMigration } from '../lib/reviewed-regional-migration.mjs';

const registry = decisions => ({ schema: 'global-holiday-regional-reviews-v1', decisions });
const decision = (year, candidateId, action) => ({ country: 'US', year, path: 'US/MD', ancestor: 'US', candidateId, action,
  expectedDate: `${year}-02-16`, expectedName: 'Example', authority: 'Reviewed authority', reference: 'https://example.org', reason: 'Exact decision' });
const additions = [2026, 2027].flatMap(year => [decision(year, 'a', 'accept-exact-local-alias'), decision(year, 'b', 'exclude-ancestor-claim')]);
const prior = decision(2026, 'prior', 'exclude-ancestor-claim');
function fixture() {
  const keys = ['US/2026', 'US/2027', 'US/2028', 'CA/2026'];
  const old = { regionalLedgers: new Map(keys.map(key => [key, { records: [{ id: key, icsUid: `${key}@calendar`, date: '01-01' }],
    legacyDecisions: [{ legacyId: key, publishedUid: `${key}@calendar` }], recordCount: 1, reviewedDecisions: key === 'US/2026' ? [prior] : [] }])) };
  const current = structuredClone(old);
  for (const review of additions) current.regionalLedgers.get(`US/${review.year}`).reviewedDecisions.push(structuredClone(review));
  return { old, current, oldRegistry: registry([prior]), newRegistry: registry([prior, ...additions]) };
}
function verify(f, editDiff = () => {}) {
  const diff = { counts: { rowsBefore: 4, rowsAfter: 4, added: 0, removed: 0, changed: 0 }, coverage: {
    changedJurisdictionInventories: [], addedShards: [], changedRegionalLedgers: [...f.old.regionalLedgers.keys()].filter(key =>
      !isDeepStrictEqual(f.old.regionalLedgers.get(key), f.current.regionalLedgers.get(key))).sort() } };
  editDiff(diff);
  return verifyReviewedRegionalMigration(f.old, f.current, diff, f.oldRegistry, f.newRegistry);
}

test('accepts the exact four appended decisions on the two reviewed shards, and an unchanged rerun', () => {
  const f = fixture();
  assert.deepEqual(verify(f), { changedShards: ['US/2026', 'US/2027'], addedDecisions: additions });
  f.old = structuredClone(f.current);
  f.oldRegistry = structuredClone(f.newRegistry);
  assert.deepEqual(verify(f), { changedShards: [], addedDecisions: [] });
});

test('rejects record, UID, legacy decision and unrelated shard drift despite authorized additions', () => {
  for (const [shard, mutate] of [
    ['US/2026', ledger => { ledger.records[0].date = '01-02'; }],
    ['US/2027', ledger => { ledger.records[0].icsUid = 'new@calendar'; }],
    ['US/2026', ledger => { ledger.legacyDecisions[0].publishedUid = 'new@calendar'; }],
    ['CA/2026', ledger => { ledger.recordCount++; }],
    ['US/2028', ledger => { ledger.records[0].id = 'unexpected'; }]
  ]) {
    const f = fixture();
    mutate(f.current.regionalLedgers.get(shard));
    assert.throws(() => verify(f), /non-review regional ledger changed/);
  }
});

test('rejects unregistered, missing, duplicate, rewritten and removed decisions', () => {
  let f = fixture();
  f.current.regionalLedgers.get('US/2028').reviewedDecisions.push(decision(2028, 'extra', 'exclude-ancestor-claim'));
  assert.throws(() => verify(f), /head registry\/ledger mismatch/);
  f = fixture();
  f.current.regionalLedgers.get('US/2027').reviewedDecisions.pop();
  assert.throws(() => verify(f), /head registry\/ledger mismatch/);
  f = fixture();
  f.newRegistry.decisions.push(additions[0]);
  assert.throws(() => verify(f), /duplicate reviewed decision/);
  f = fixture();
  f.newRegistry.decisions[0] = { ...prior, reason: 'Rewritten' };
  f.current.regionalLedgers.get('US/2026').reviewedDecisions[0] = f.newRegistry.decisions[0];
  assert.throws(() => verify(f), /existing reviewed decision removed or rewritten/);
  f = fixture();
  f.newRegistry.decisions.shift();
  f.current.regionalLedgers.get('US/2026').reviewedDecisions.shift();
  assert.throws(() => verify(f), /existing reviewed decision removed or rewritten/);
  f = fixture();
  f.oldRegistry = registry([]);
  assert.throws(() => verify(f), /base registry\/ledger mismatch/);
});

test('rejects legacy row, inventory, coverage or unaccounted ledger differences', () => {
  assert.throws(() => verify(fixture(), diff => { diff.counts.changed = 1; }), /legacy projection or coverage changed/);
  assert.throws(() => verify(fixture(), diff => { diff.coverage.changedJurisdictionInventories.push({ shard: 'US/2026' }); }), /legacy projection or coverage changed/);
  assert.throws(() => verify(fixture(), diff => { diff.coverage.addedShards.push('US/2029'); }), /legacy projection or coverage changed/);
  assert.throws(() => verify(fixture(), diff => { diff.coverage.changedRegionalLedgers.push('US/2028'); }), /differ from exact registered additions/);
});
