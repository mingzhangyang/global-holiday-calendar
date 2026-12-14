// A same-schema migration may append exact, reviewed regional decisions, but
// cannot change any raw ledger claims, legacy allocations, or national rows.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

const shardKey = decision => `${decision.country}/${decision.year}`;
const decisionKey = decision => JSON.stringify([decision.path, decision.ancestor, decision.candidateId]);

function indexDecisions(decisions, shard) {
  assert(Array.isArray(decisions), `missing reviewed decisions: ${shard}`);
  const index = new Map();
  for (const decision of decisions) {
    assert(decision && shardKey(decision) === shard, `misplaced reviewed decision: ${shard}`);
    const key = decisionKey(decision);
    assert(!index.has(key), `duplicate reviewed decision: ${shard}/${key}`);
    index.set(key, decision);
  }
  return index;
}

function registryIndex(registry) {
  assert(registry?.schema === 'global-holiday-regional-reviews-v1' && Array.isArray(registry.decisions), 'invalid regional review registry');
  const grouped = new Map();
  for (const decision of registry.decisions) {
    assert(decision && typeof decision.country === 'string' && Number.isSafeInteger(decision.year), 'invalid registered decision');
    const shard = shardKey(decision);
    if (!grouped.has(shard)) grouped.set(shard, []);
    grouped.get(shard).push(decision);
  }
  return new Map([...grouped].map(([shard, decisions]) => [shard, indexDecisions(decisions, shard)]));
}

// readSnapshot has already validated each ledger against its actual rows and
// inventory, including the candidate, path, alias and source evidence. Match
// the complete decision objects against the independent base/head registries.
// Keep the ordinary snapshot diff intact for auditing (including changed ledgers).
export function verifyReviewedRegionalMigration(before, after, diff, beforeRegistry, afterRegistry) {
  const c = diff.counts;
  assert(c.rowsBefore === c.rowsAfter && !c.added && !c.removed && !c.changed &&
    Object.entries(diff.coverage).every(([field, entries]) => field === 'changedRegionalLedgers' || entries.length === 0),
  'Identity migration failed: legacy projection or coverage changed');

  const oldIndex = registryIndex(beforeRegistry), newIndex = registryIndex(afterRegistry);
  const shards = [...new Set([...before.regionalLedgers.keys(), ...after.regionalLedgers.keys(), ...oldIndex.keys(), ...newIndex.keys()])].sort();
  const changedShards = [], addedDecisions = [];
  for (const shard of shards) {
    const oldLedger = before.regionalLedgers.get(shard), newLedger = after.regionalLedgers.get(shard);
    assert(oldLedger && newLedger, `missing regional ledger: ${shard}`);
    const oldReviews = oldIndex.get(shard) ?? new Map(), newReviews = newIndex.get(shard) ?? new Map();
    assert(isDeepStrictEqual(indexDecisions(oldLedger.reviewedDecisions, shard), oldReviews), `base registry/ledger mismatch: ${shard}`);
    assert(isDeepStrictEqual(indexDecisions(newLedger.reviewedDecisions, shard), newReviews), `head registry/ledger mismatch: ${shard}`);
    for (const [key, decision] of oldReviews) {
      assert(isDeepStrictEqual(newReviews.get(key), decision), `existing reviewed decision removed or rewritten: ${shard}/${key}`);
    }
    // Compare every field other than reviewedDecisions, including all record
    // fields, identities, UIDs, counts and legacy decisions, in every shard.
    assert(isDeepStrictEqual({ ...oldLedger, reviewedDecisions: newLedger.reviewedDecisions }, newLedger), `non-review regional ledger changed: ${shard}`);
    const additions = [...newReviews].filter(([key]) => !oldReviews.has(key)).map(([, decision]) => decision);
    if (additions.length) {
      changedShards.push(shard);
      addedDecisions.push(...additions);
    }
  }
  assert(isDeepStrictEqual(diff.coverage.changedRegionalLedgers, changedShards), 'regional ledger changes differ from exact registered additions');
  return { changedShards, addedDecisions };
}
