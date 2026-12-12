import { test } from 'vitest';
import assert from 'node:assert/strict';
import { allocateIdentity, adoptIdentityRows, legacyIdentityRow, legacyIdentitySnapshot, validRegistry, verifyIdentityProjection } from '../lib/identity-adoption.mjs';
import { IDENTITY_REGISTRY, PUBLIC_SCHEMA, isSafeCalendarUid, legacySubscriptionUid, subscriptionUid, validPublicIdentityRows } from '../../shared/public-identity.js';

const id = (prefix, digit) => `${prefix}-${digit.repeat(64)}`;
const stable = id('ev1', 'a');
const regional = id('ev1', 'b');
const alternate = id('ev1', 'c');
const oldRow = (name, date, extra = {}) => ({ id: `dataset-${date}-${encodeURIComponent(name)}-XX`, name, localName: name, date,
  type: 'public', providerType: 'public', legalNature: 'statutory', scope: 'public', source: 'date-holidays',
  global: true, substitute: false, jurisdictions: ['XX'], subdivisionCodes: [], ...extra });
const old = oldRow('New Year', '2027-01-01');
const conflict = oldRow('Regional Day', '2027-02-01', { global: false, scope: 'extended', jurisdictions: ['XX/A'] });
const candidate = (row, eventId, digit, extra = {}) => ({ ...row, id: eventId, holidayKey: id('hk1', digit), occurrenceId: id('oc1', digit),
  role: 'nominal', slot: 1, applicability: 'exact-engine-paths', observedPaths: row.global ? ['XX','XX/A'] : ['XX/A'],
  legacyPublishedIds: [row.id], reviewReasons: [], ...extra });
const edge = (row, candidateIds, reasons = []) => ({ publishedId: row.id, publishedUid: legacySubscriptionUid({ ...row, countryCode: 'XX' }),
  date: row.date, name: row.name, candidateIds, reasons, status: reasons.length ? 'needs-review' : 'one-to-one-candidate' });
const evidence = () => ({ country: 'XX', year: 2027, jurisdictionInventory: ['XX','XX/A'], records: [
  candidate(old, stable, 'a'), candidate(conflict, regional, 'b', { reviewReasons: ['legal-variant-conflict'] }),
  candidate(conflict, alternate, 'c', { type: 'observance', legalNature: 'bank', providerType: 'bank', reviewReasons: ['legal-variant-conflict'] })
], migration: [edge(old, [stable]), edge(conflict, [regional, alternate], ['published-identity-split','candidate-needs-review'])] });

test('adopts the actual canonical ID and keeps the historical subscription UID', () => {
  const rows = adoptIdentityRows([old, conflict], evidence());
  assert.equal(rows[0].id, stable);
  assert.equal(rows[0].legacyId, old.id);
  assert.equal(rows[0].icsUid, legacySubscriptionUid({ ...old, countryCode: 'XX' }));
  assert.equal(rows[0].identity.status, 'adopted');
  assert.equal(rows[0].identity.holidayKey, id('hk1','a'));
  assert.deepEqual(rows.map(legacyIdentityRow), [old, conflict]);
  assert.equal(validPublicIdentityRows(rows, 'XX'), true);
  verifyIdentityProjection(rows, evidence());
});

test('preserves an unresolved row and every distinct candidate without granting a canonical identity', () => {
  const [,row] = adoptIdentityRows([old, conflict], evidence());
  assert.equal(row.id, conflict.id);
  assert.equal(row.identity.status, 'needs-review');
  assert.deepEqual(row.identity.candidateIds, [regional, alternate]);
  assert.equal(row.legalNature, 'statutory');
  assert.equal(row.scope, 'extended');
  assert.equal(row.icsUid, legacySubscriptionUid({ ...conflict, countryCode: 'XX' }));
});

test('refuses to mark a split, a candidate review reason, or a nonreciprocal edge eligible', () => {
  const s = evidence();
  s.migration[1].status = 'one-to-one-candidate'; s.migration[1].reasons = [];
  assert.throws(() => allocateIdentity(s), /ambiguous identity/);
  const t = evidence(); t.records[0].reviewReasons = ['same-rule-different-name'];
  assert.throws(() => allocateIdentity(t), /ambiguous identity/);
  const u = evidence(); u.records[0].legacyPublishedIds = [conflict.id];
  assert.throws(() => allocateIdentity(u), /nonreciprocal/);
});

test('rejects lost or duplicate allocations and changed historical UIDs', () => {
  const s = evidence(); s.migration.pop();
  assert.throws(() => allocateIdentity(s), /missing reciprocal/);
  const t = evidence(); t.migration.push(t.migration[0]);
  assert.throws(() => allocateIdentity(t), /invalid identity allocation edge/);
  const u = evidence(); u.migration[0].publishedUid = 'replacement@global-holiday-calendar';
  assert.throws(() => allocateIdentity(u), /invalid identity allocation edge/);
});

test('does not trust a one-to-one status if actual public legal fields or coverage differ', () => {
  assert.throws(() => adoptIdentityRows([{ ...old, legalNature: 'bank' }, conflict], evidence()), /projection mismatch/);
  assert.throws(() => adoptIdentityRows([{ ...old, jurisdictions: ['XX/A'] }, conflict], evidence()), /coverage mismatch/);
  assert.throws(() => adoptIdentityRows([{ ...old, localName: 'Wrong' }, conflict], evidence()), /projection mismatch/);
});

test('rejects corrupt canonical metadata, duplicate old identities, and UID injection', () => {
  const rows = adoptIdentityRows([old, conflict], evidence());
  assert.equal(validPublicIdentityRows([{ ...rows[0], id: 'fake' }, rows[1]], 'XX'), false);
  assert.equal(validPublicIdentityRows([rows[0], { ...rows[1], legacyId: rows[0].legacyId }], 'XX'), false);
  assert.equal(validPublicIdentityRows([{ ...rows[0], icsUid: 'bad\r\nSUMMARY:injected' }, rows[1]], 'XX'), false);
  assert.equal(isSafeCalendarUid('bad\r\nSUMMARY:injected'), false);
  assert.equal(validPublicIdentityRows([{ ...rows[0], identity: { ...rows[0].identity, slot: 0 } }, rows[1]], 'XX'), false);
  assert.throws(() => verifyIdentityProjection([{ ...rows[0], id: id('ev1','f') },rows[1]], evidence()), /allocation mismatch/);
});

test('subscription UID uses an explicit allocation independent of mutable display fields', () => {
  const [row] = adoptIdentityRows([old, conflict], evidence());
  assert.equal(subscriptionUid({ ...row, name: 'Renamed', date: '2027-01-02', countryCode: 'XX' }), row.icsUid);
  // B2.1 forbids this unreviewed correction in actual assets; future registry
  // revisions must explicitly preserve the previous allocation.
  assert.equal(validPublicIdentityRows([{ ...row, name: 'Renamed' }], 'XX'), false);
  assert.equal(subscriptionUid({ ...old, countryCode: 'XX' }), row.icsUid);
});

test('registry pins the real evidence digest, coverage and migration cohort', () => {
  const digest = 'a'.repeat(64);
  const registry = {version:IDENTITY_REGISTRY, sourceVersion:'3.26.0', evidenceSha256:digest, countries:1, shards:1, rows:2, adopted:1, held:1, candidates:3, sourceClaims:3, calculatedClaims:0};
  const manifest = { schema:PUBLIC_SCHEMA, identityRegistry:IDENTITY_REGISTRY, countryCount:1, shardCount:1, rowCount:2 };
  const summary = { sha256:digest, publishedRows:2, oneToOneCandidates:1, publishedReviewRows:1, candidates:3, sourceClaims:3, calculatedClaims:0 };
  assert.equal(validRegistry(registry, summary, manifest, digest), true);
  assert.equal(validRegistry(registry, summary, manifest, 'b'.repeat(64)), false);
  assert.equal(validRegistry(registry, { ...summary, publishedReviewRows:0 }, manifest, digest), false);
  assert.equal(validRegistry(registry, summary, {...manifest, shardCount:2}, digest), false);
});

test('v3 migration projection uses the old IDs without changing any calendar fields', () => {
  const rows = adoptIdentityRows([old, conflict], evidence());
  const snapshot = { manifest: {schema:PUBLIC_SCHEMA,identityRegistry:IDENTITY_REGISTRY}, shards: new Map([['XX/2027',new Map(rows.map(r=>[r.id,r]))]]) };
  const projected = legacyIdentitySnapshot(snapshot);
  assert.equal(projected.manifest.schema, 'global-holiday-dataset-v2');
  assert.deepEqual([...projected.shards.get('XX/2027').values()], [old, conflict]);
  assert.throws(() => legacyIdentitySnapshot(projected), /expected v3/);
});
