// Offline UID continuity gate. It never guesses identity from a display label
// or date. The initial v2 projection has an exact legacyId mapping; later
// registry revisions must provide one reviewed disposition for each lost ID.
import { assert, canonicalJson, nonempty } from './contract.mjs';
import { PUBLIC_SCHEMA, isSafeCalendarUid, legacySubscriptionUid } from '../../shared/public-identity.js';

const keyOf = (country, id) => JSON.stringify([country, id]);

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
  const { byUid } = allocations(after);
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
  return { historicalPreserved: preserved, newAllocated: byUid.size - preserved, totalUnique: byUid.size };
}

function validReview(review) {
  return !!review && /^[A-Z]{2}$/.test(review.country ?? '') && nonempty(review.fromId) && isSafeCalendarUid(review.expectedUid) &&
    ['transfer','retire'].includes(review.action) && (review.action === 'transfer' ? nonempty(review.toId) && review.toId !== review.fromId : review.toId === undefined) &&
    nonempty(review.authority) && nonempty(review.reason) && /^https:\/\/[^\s]+$/.test(review.reference ?? '') &&
    /^\d{4}-\d{2}-\d{2}$/.test(review.reviewedOn ?? '') && Number.isFinite(Date.parse(`${review.reviewedOn}T00:00:00Z`)) &&
    new Date(`${review.reviewedOn}T00:00:00Z`).toISOString().slice(0,10) === review.reviewedOn;
}

/** Future reviewed registry revisions. A transfer preserves exactly one UID;
 * a retired UID cannot be recycled. New identities need independent UIDs.
 * This validates continuity, not the legal accuracy of the reviewed change. */
export function verifyUidRevision(before, after, config = { schema: 'global-holiday-uid-reviews-v1', decisions: [] }) {
  assert(config?.schema === 'global-holiday-uid-reviews-v1' && Array.isArray(config.decisions), 'invalid UID review registry');
  const prior = allocations(before), current = allocations(after), reviews = new Map(), transferred = new Set();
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
      transferred.add(target); moved++;
    } else {
      assert(!current.byUid.has(old.uid), `retired UID reused: ${key}`);
      retired++;
    }
    reviews.delete(key);
  }
  assert(!reviews.size, 'stale or unknown UID review decisions');
  for (const [key, row] of current.byId) {
    const old = prior.byUid.get(row.uid);
    assert(!old || old === key || transferred.has(key), `historical UID reused by another identity: ${key}`);
  }
  return { schema: config.schema, preserved, transferred: moved, retired,
    newAllocated: current.byId.size - preserved - moved, totalUnique: current.byId.size,
    reviewCount: config.decisions.length, reviews: JSON.parse(canonicalJson(config.decisions)) };
}
