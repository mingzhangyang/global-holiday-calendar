// Offline UID continuity gate. It never guesses identity from a display label
// or date. The initial v2 projection has an exact legacyId mapping; later
// registry revisions must provide one reviewed disposition for each lost ID.
import { createHash } from 'node:crypto';
import { assert, canonicalJson, nonempty } from './contract.mjs';
import { PUBLIC_SCHEMA, isSafeCalendarUid, legacySubscriptionUid } from '../../shared/public-identity.js';

const keyOf = (country, id) => JSON.stringify([country, id]);
const HISTORY_SCHEMA = 'global-holiday-uid-history-v2';
const digest = value => createHash('sha256').update(canonicalJson(value)).digest('hex');
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// Bind the persisted receipt to this exact allocation set and registry version,
// independently of row iteration order or display metadata.
function allocationDigest(snapshot, allocated) {
  return digest({ schema: snapshot.manifest.schema, registry: snapshot.manifest.identityRegistry ?? null,
    allocations: [...allocated.byId.keys()].sort().map(key => allocated.byId.get(key)) });
}

function historyReceipt(snapshot, allocated, retired, transferredSources, previous = null) {
  return { schema: HISTORY_SCHEMA, snapshotSha256: allocationDigest(snapshot, allocated),
    previousHistorySha256: previous ? digest(previous) : null,
    retired: JSON.parse(canonicalJson([...retired].sort((a,b) =>
      a.expectedUid < b.expectedUid ? -1 : a.expectedUid > b.expectedUid ? 1 : 0))),
    transferredSources: JSON.parse(canonicalJson([...transferredSources].sort((a,b) => {
      const ka = keyOf(a.country, a.fromId), kb = keyOf(b.country, b.fromId);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    }))) };
}

function allocations(snapshot) {
  assert(snapshot.manifest.schema === PUBLIC_SCHEMA, 'UID revisions require canonical snapshots');
  const byId = new Map(), byUid = new Map();
  const add = (country, row, retained = false) => {
    assert(nonempty(row.id) && isSafeCalendarUid(row.icsUid), 'invalid allocated UID');
    const key = keyOf(country, row.id), existing = byId.get(key);
    if (existing) {
      assert(retained && existing.uid === row.icsUid, 'incompatible duplicate identity');
      return;
    }
    assert(!retained && !byUid.has(row.icsUid), 'duplicate or orphan allocated UID');
    byId.set(key, { country, id: row.id, uid: row.icsUid });
    byUid.set(row.icsUid, key);
  };
  for (const [key, rows] of snapshot.shards) for (const row of rows.values()) add(key.split('/')[0], row);
  for (const [key, ledger] of snapshot.regionalLedgers) for (const row of ledger.records) add(key.split('/')[0], row, row.allocation === 'retained');
  return { byId, byUid };
}

export function verifyInitialUidContinuity(before, after) {
  assert(before.manifest.schema === 'global-holiday-dataset-v2' && after.manifest.schema === PUBLIC_SCHEMA, 'expected v2 -> v3 UID migration');
  const allocated = allocations(after), { byUid } = allocated;
  const oldUids = new Set();
  let preserved = 0;
  for (const [key, rows] of before.shards) {
    const country = key.split('/')[0];
    const current = after.shards.get(key);
    assert(current && current.size === rows.size, `missing legacy UID shard ${key}`);
    const byLegacy = new Map([...current.values()].map(row => [row.legacyId, row]));
    assert(byLegacy.size === current.size, `duplicate legacy UID mapping ${key}`);
    for (const old of rows.values()) {
      const uid = legacySubscriptionUid({ ...old, countryCode: country });
      const row = byLegacy.get(old.id);
      assert(row && row.icsUid === uid && byUid.get(uid) === keyOf(country, row.id) && !oldUids.has(uid), `historical UID changed: ${key}/${old.id}`);
      oldUids.add(uid); preserved++;
    }
  }
  assert(preserved === after.rowCount && preserved === before.rowCount && before.shards.size === after.shards.size, 'legacy UID coverage changed');
  const uidHistory = historyReceipt(after, allocated, [], []);
  return { historicalPreserved: preserved, newAllocated: byUid.size - preserved, totalUnique: byUid.size,
    uidHistory, uidHistorySha256: digest(uidHistory) };
}

function validReview(review) {
  return !!review && /^[A-Z]{2}$/.test(review.country ?? '') && nonempty(review.fromId) && isSafeCalendarUid(review.expectedUid) &&
    ['transfer','retire'].includes(review.action) && (review.action === 'transfer' ? nonempty(review.toId) && review.toId !== review.fromId : review.toId === undefined) &&
    nonempty(review.authority) && nonempty(review.reason) && /^https:\/\/[^\s]+$/.test(review.reference ?? '') &&
    /^\d{4}-\d{2}-\d{2}$/.test(review.reviewedOn ?? '') && Number.isFinite(Date.parse(`${review.reviewedOn}T00:00:00Z`)) &&
    new Date(`${review.reviewedOn}T00:00:00Z`).toISOString().slice(0,10) === review.reviewedOn;
}

// The previous approved receipt is mandatory. Keep it under version control
// or in an immutable release record; a caller must not recreate genesis from
// a later snapshot. A digest binds the receipt to its UID allocation baseline,
// not to an external authority or the integrity of an untrusted receipt file.
function priorReservations(before, allocated, history) {
  assert(history?.schema === HISTORY_SCHEMA && Array.isArray(history.retired) && Array.isArray(history.transferredSources) &&
    (history.previousHistorySha256 === null || isDigest(history.previousHistorySha256)) &&
    history.snapshotSha256 === allocationDigest(before, allocated), 'missing or mismatched approved UID history');
  assert(history.previousHistorySha256 !== null || (history.retired.length === 0 && history.transferredSources.length === 0), 'invalid genesis UID history');
  const ids = new Set(), uids = new Set();
  for (const review of history.retired) {
    assert(validReview(review) && review.action === 'retire', 'invalid retired UID tombstone');
    const key = keyOf(review.country, review.fromId);
    assert(!ids.has(key) && !uids.has(review.expectedUid), 'duplicate retired UID tombstone');
    assert(!allocated.byId.has(key) && !allocated.byUid.has(review.expectedUid), 'retired identity or UID active in baseline');
    ids.add(key); uids.add(review.expectedUid);
  }
  const vacatedIds = new Set(), transitions = new Map(history.retired.map(review => [keyOf(review.country, review.fromId), review]));
  for (const review of history.transferredSources) {
    assert(validReview(review) && review.action === 'transfer', 'invalid transferred identity reservation');
    const key = keyOf(review.country, review.fromId);
    assert(!transitions.has(key), 'duplicate historical identity reservation');
    assert(!allocated.byId.has(key), 'transferred identity active in baseline');
    vacatedIds.add(key); transitions.set(key, review);
  }
  // A transferred UID remains live at its reviewed successor (or is later
  // explicitly retired). Validate the complete lineage, allowing chained
  // transfers but not dangling targets, cycles or merged transfer histories.
  const targets = new Set(), verified = new Set();
  for (const review of history.transferredSources) {
    const target = keyOf(review.country, review.toId);
    assert(!targets.has(target), 'duplicate historical transfer target');
    targets.add(target);
    const seen = new Set();
    let key = keyOf(review.country, review.fromId);
    while (!verified.has(key)) {
      assert(!seen.has(key), 'cyclic historical UID transfer');
      seen.add(key);
      const transition = transitions.get(key);
      if (!transition) {
        assert(allocated.byId.get(key)?.uid === review.expectedUid, 'missing historical UID successor');
        break;
      }
      assert(transition.expectedUid === review.expectedUid, 'historical UID successor mismatch');
      if (transition.action === 'retire') break;
      key = keyOf(transition.country, transition.toId);
    }
    // A verified suffix must also belong to the same UID lineage.
    if (verified.has(key)) assert((transitions.get(key)?.expectedUid ?? allocated.byId.get(key)?.uid) === review.expectedUid, 'historical UID successor mismatch');
    for (const visited of seen) verified.add(visited);
  }
  return { ids, uids, vacatedIds, retired: [...history.retired], transferredSources: [...history.transferredSources] };
}

/** Future reviewed registry revisions. A transfer preserves exactly one UID;
 * a retired UID cannot be recycled. Neither retired nor transferred-away
 * IDs can be reused. A future alias/reversal needs a separate reviewed contract.
 * This validates continuity, not the legal accuracy of the reviewed change. */
export function verifyUidRevision(before, after, config, history) {
  assert(config?.schema === 'global-holiday-uid-reviews-v1' && Array.isArray(config.decisions) &&
    isDigest(config.previousHistorySha256), 'invalid UID review registry: pin the previous approved history digest');
  const prior = allocations(before), current = allocations(after), reviews = new Map(), transferred = new Set();
  const tombstones = priorReservations(before, prior, history);
  assert(config.previousHistorySha256 === digest(history), 'previous approved UID history digest mismatch');
  for (const [key, row] of current.byId) {
    assert(!tombstones.ids.has(key) && !tombstones.uids.has(row.uid), `retired identity or UID reused: ${key}`);
    assert(!tombstones.vacatedIds.has(key), `transferred identity reused: ${key}`);
  }
  for (const review of config.decisions) {
    assert(validReview(review), 'invalid UID review decision');
    const key = keyOf(review.country, review.fromId);
    assert(!reviews.has(key), 'duplicate UID review decision');
    reviews.set(key, review);
  }
  let preserved = 0, moved = 0, retired = 0;
  for (const [key, old] of prior.byId) {
    if (current.byId.has(key)) {
      assert(current.byId.get(key).uid === old.uid && !reviews.has(key), `existing identity UID changed or stale decision: ${key}`);
      preserved++;
      continue;
    }
    const review = reviews.get(key);
    assert(review && review.expectedUid === old.uid, `unreviewed missing identity: ${key}`);
    if (review.action === 'transfer') {
      const target = keyOf(review.country, review.toId);
      assert(!prior.byId.has(target) && !transferred.has(target) && current.byId.get(target)?.uid === old.uid, `invalid UID transfer: ${key}`);
      transferred.add(target); tombstones.transferredSources.push(review); moved++;
    } else {
      assert(!current.byUid.has(old.uid), `retired UID reused: ${key}`);
      tombstones.retired.push(review);
      retired++;
    }
    reviews.delete(key);
  }
  assert(!reviews.size, 'stale or unknown UID review decisions');
  for (const [key, row] of current.byId) {
    const old = prior.byUid.get(row.uid);
    assert(!old || old === key || transferred.has(key), `historical UID reused by another identity: ${key}`);
  }
  const uidHistory = historyReceipt(after, current, tombstones.retired, tombstones.transferredSources, history);
  return { schema: config.schema, preserved, transferred: moved, retired,
    newAllocated: current.byId.size - preserved - moved, totalUnique: current.byId.size,
    reviewCount: config.decisions.length, reviews: JSON.parse(canonicalJson(config.decisions)),
    uidHistory, uidHistorySha256: digest(uidHistory) };
}
