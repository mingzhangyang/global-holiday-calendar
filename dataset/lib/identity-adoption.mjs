// Versioned structural adoption policy, not certification of holiday law.
// The exact reviewed B1 evidence digest is the registry seed. No engine drift,
// date correction, or change of UID allocation is accepted implicitly.
import { assert, canonicalJson, SOURCE_VERSION } from './contract.mjs';
import { PUBLIC_SCHEMA, IDENTITY_REGISTRY, legacySubscriptionUid, validPublicIdentityRows } from '../../shared/public-identity.js';
import { appliesToJurisdiction } from '../../shared/holiday-jurisdictions.js';

export function validRegistry(registry, summary, manifest, digest) {
  return registry?.version === IDENTITY_REGISTRY && registry.sourceVersion === SOURCE_VERSION &&
    /^[a-f0-9]{64}$/.test(registry.evidenceSha256 ?? '') && registry.evidenceSha256 === digest &&
    summary?.sha256 === digest && manifest?.schema === PUBLIC_SCHEMA && manifest.identityRegistry === registry.version &&
    registry.countries === manifest.countryCount && registry.shards === manifest.shardCount &&
    registry.rows === manifest.rowCount && registry.rows === summary.publishedRows &&
    registry.adopted === summary.oneToOneCandidates && registry.held === summary.publishedReviewRows &&
    registry.adopted + registry.held === registry.rows && registry.candidates === summary.candidates &&
    registry.sourceClaims === summary.sourceClaims && registry.calculatedClaims === summary.calculatedClaims;
}

/** Derive the exact allocation from the pinned evidence, not from names.
 * A one-to-one mapping is structurally eligible only with no candidate or
 * migration review reasons and reciprocal unique links. All others hold.
 */
export function allocateIdentity(shard) {
  const records = new Map(shard.records.map(row => [row.id, row]));
  assert(records.size === shard.records.length, 'duplicate identity candidate');
  const allocations = new Map(), ids = new Set(), uids = new Set();
  for (const edge of shard.migration) {
    const { publishedId, publishedUid, candidateIds, reasons, status } = edge;
    assert(typeof publishedId === 'string' && publishedId.length && !allocations.has(publishedId) &&
      publishedUid === legacySubscriptionUid({ ...edge, countryCode: shard.country }) && !uids.has(publishedUid) &&
      Array.isArray(candidateIds) && candidateIds.length && new Set(candidateIds).size === candidateIds.length &&
      Array.isArray(reasons), 'invalid identity allocation edge');
    const matches = candidateIds.map(id => records.get(id));
    assert(matches.every(row => row && row.legacyPublishedIds.includes(publishedId)), 'nonreciprocal identity allocation');
    let allocation;
    if (status === 'one-to-one-candidate') {
      const [row] = matches;
      assert(matches.length === 1 && reasons.length === 0 && row.reviewReasons.length === 0 &&
        row.legacyPublishedIds.length === 1 && row.date === edge.date && row.name === edge.name,
      'ambiguous identity marked eligible');
      allocation = { id: row.id, legacyId: publishedId, icsUid: publishedUid,
        identity: { status: 'adopted', holidayKey: row.holidayKey, occurrenceId: row.occurrenceId, role: row.role, slot: row.slot } };
    } else {
      assert(status === 'needs-review' && reasons.length > 0, 'unknown identity migration status');
      allocation = { id: publishedId, legacyId: publishedId, icsUid: publishedUid,
        identity: { status: 'needs-review', candidateIds: [...candidateIds].sort(), reasons: [...new Set(reasons)].sort() } };
    }
    assert(!ids.has(allocation.id), 'duplicate allocated identity');
    ids.add(allocation.id); uids.add(publishedUid); allocations.set(publishedId, allocation);
  }
  // No dropped or extra candidate edge, including held and unpublished cases.
  for (const row of records.values()) for (const id of row.legacyPublishedIds) {
    const allocation = allocations.get(id);
    assert(allocation && (allocation.identity.status === 'adopted' ? allocation.id === row.id :
      allocation.identity.candidateIds.includes(row.id)), 'missing reciprocal allocation');
  }
  return allocations;
}

export function adoptIdentityRows(rows, shard) {
  const allocations = allocateIdentity(shard);
  const records = new Map(shard.records.map(row => [row.id, row]));
  assert(rows.length === allocations.size, 'identity allocation/public row count mismatch');
  const seen = new Set();
  const adopted = rows.map(old => {
    const allocation = allocations.get(old.id);
    assert(allocation && !seen.has(old.id) && allocation.icsUid === legacySubscriptionUid({ ...old, countryCode: shard.country }),
      'legacy identity/UID mismatch');
    seen.add(old.id);
    if (allocation.identity.status === 'adopted') {
      const row = records.get(allocation.id);
      assert(row.date === old.date && row.name === old.name && row.localName === old.localName &&
        row.source === old.source && row.type === old.type && row.scope === old.scope &&
        row.legalNature === old.legalNature && row.providerType === (old.providerType ?? null) &&
        row.substitute === old.substitute, 'eligible identity projection mismatch');
      if (row.applicability === 'exact-engine-paths') assert(shard.jurisdictionInventory.every(path =>
        row.observedPaths.includes(path) === appliesToJurisdiction(old, path, shard.jurisdictionInventory)),
      'eligible identity coverage mismatch');
    }
    return { ...old, ...allocation };
  });
  assert(validPublicIdentityRows(adopted, shard.country), 'invalid public identity projection');
  return adopted;
}

// Used only by offline audit/migration tools, never by the public Worker.
export function legacyIdentityRow(row) {
  const { legacyId, icsUid, identity, ...rest } = row;
  assert(typeof legacyId === 'string' && typeof icsUid === 'string' && identity, 'missing public identity envelope');
  return { ...rest, id: legacyId };
}

export function verifyIdentityProjection(rows, shard) {
  const expected = adoptIdentityRows(rows.map(legacyIdentityRow), shard);
  assert(canonicalJson(expected) === canonicalJson(rows), 'public identity allocation mismatch');
}

export function legacyIdentitySnapshot(snapshot) {
  assert(snapshot.manifest.schema === PUBLIC_SCHEMA && snapshot.manifest.identityRegistry === IDENTITY_REGISTRY,
    'expected v3 identity snapshot');
  const shards = new Map();
  for (const [key, rows] of snapshot.shards) {
    const projected = [...rows.values()].map(legacyIdentityRow);
    const byId = new Map(projected.map(row => [row.id, row]));
    assert(byId.size === projected.length, 'duplicate legacy identity');
    shards.set(key, byId);
  }
  const { identityRegistry, ...manifest } = snapshot.manifest;
  return { ...snapshot, shards, manifest: { ...manifest, schema: 'global-holiday-dataset-v2' } };
}
