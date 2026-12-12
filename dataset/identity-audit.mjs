// Verify the offline evidence against its bound report and public snapshot, then inspect
// one country's records or one country-year. No network or public API needed.
// node dataset/identity-audit.mjs [--public-data public/data] [.cache/dataset] [CC] [YYYY]
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { assert, canonicalJson, eventUid, isCountry, isYear, isDate, nonempty, SCHEMA, SOURCE, sortUnique } from './lib/contract.mjs';
import { validJurisdictionInventory } from '../shared/holiday-jurisdictions.js';
import { readSnapshot } from './lib/dataset-diff.mjs';
import { PUBLIC_SCHEMA } from '../shared/public-identity.js';
import { verifyRegionalLedger, newRegionalSummary, addRegionalShard, regionalReviewIndex, validRegionalRegistry } from './lib/regional-adoption.mjs';
import { legacyIdentityRow, verifyIdentityProjection, validRegistry } from './lib/identity-adoption.mjs';
import { IDENTITY_SCHEMA, newIdentitySummary, addIdentityShard, hashIdentityEvidence, validIdentitySummary } from './lib/identity-candidates.mjs';

const { values, positionals } = parseArgs({
  options: { 'public-data': { type: 'string', default: 'public/data' } }, allowPositionals: true
});
const [cache = '.cache/dataset', country, yearText, ...rest] = positionals;
const year = yearText === undefined ? null : Number(yearText);
assert(rest.length === 0 && (country === undefined || isCountry(country)) &&
  (year === null || (country && isYear(year))), 'usage: node dataset/identity-audit.mjs [--public-data path] [cache] [CC] [YYYY]');
const report = JSON.parse(await readFile(join(cache, 'report.json'), 'utf8'));
const path = join(cache, 'identity-candidates.jsonl');
const digest = await hashIdentityEvidence(path);
assert(Array.isArray(report.failures) && report.failures.length === 0 &&
  validIdentitySummary(report.identityAudit, report.manifest, digest), 'incomplete or mismatched identity evidence');
// The report and NDJSON may agree with each other while naming the wrong
// public identities. Bind both to the independently read generated assets.
const snapshot = await readSnapshot(values['public-data']);
assert([SCHEMA, PUBLIC_SCHEMA].includes(snapshot.manifest.schema) && canonicalJson(snapshot.manifest) === canonicalJson(report.manifest), 'identity report/public manifest mismatch');
const adopted = snapshot.manifest.schema === PUBLIC_SCHEMA;
const registry = adopted ? JSON.parse(await readFile(new URL('./config/identity-registry.json', import.meta.url), 'utf8')) : null;
const reviews = adopted ? JSON.parse(await readFile(new URL('./config/regional-reviews.json', import.meta.url), 'utf8')) : null;
const reviewIndex = adopted ? regionalReviewIndex(reviews) : new Map();
const regionalSummary = newRegionalSummary(), regionalReviewQueue = [], variantUids = new Set(), publicUids = new Set();
if (adopted) assert(validRegistry(registry, report.identityAudit, snapshot.manifest, digest), 'identity registry mismatch');
const summary = newIdentitySummary(), seen = new Set(), selected = [];
for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
  const shard = JSON.parse(line);
  const key = `${shard.country}/${shard.year}`;
  assert(shard.schema === IDENTITY_SCHEMA && isCountry(shard.country) && Number.isInteger(shard.year) &&
    !seen.has(key) && Array.isArray(shard.records) && Array.isArray(shard.migration), `invalid evidence shard: ${key}`);
  const actualRows = snapshot.shards.get(key), inventory = snapshot.inventories.get(key);
  assert(actualRows, `unexpected evidence shard: ${key}`);
  if (adopted) {
    const rows = [...actualRows.values()];
    verifyIdentityProjection(rows, shard);
    const ledger = snapshot.regionalLedgers.get(key);
    verifyRegionalLedger(ledger, shard, rows, reviewIndex.get(key) ?? []);
    const review = addRegionalShard(regionalSummary, ledger, inventory);
    if (review.blocked.length) regionalReviewQueue.push(review);
    for (const row of rows) {
      assert(!publicUids.has(row.icsUid), 'duplicate public UID across shards');
      publicUids.add(row.icsUid);
    }
    for (const row of ledger.records) {
      assert(!variantUids.has(row.icsUid), 'duplicate canonical UID across shards');
      variantUids.add(row.icsUid);
    }
  }
  const publicRows = adopted
    ? new Map([...actualRows.values()].map(legacyIdentityRow).map(row => [row.id, row]))
    : actualRows;
  assert(validJurisdictionInventory(shard.country, shard.jurisdictionInventory) &&
    canonicalJson(sortUnique(shard.jurisdictionInventory)) === canonicalJson(inventory), `identity jurisdiction inventory mismatch: ${key}`);
  seen.add(key);
  const records = new Map(shard.records.map(row => [row.id, row]));
  const migration = new Map(shard.migration.map(row => [row.publishedId, row]));
  assert(records.size === shard.records.length && migration.size === shard.migration.length, `duplicate identity evidence: ${key}`);
  assert(migration.size === publicRows.size, `identity published row count mismatch: ${key}`);
  // Validate public endpoints before checking edges against the actual rows.
  for (const row of shard.migration) {
    const published = publicRows.get(row.publishedId);
    // Shard rows omit countryCode; the public shard key supplies it for the
    // existing ICS UID contract (not the candidate's proposed identity).
    assert(published && row.date === published.date && row.name === published.name &&
      row.publishedUid === eventUid({ ...published, countryCode: shard.country }), `identity published tuple mismatch: ${key}/${row.publishedId}`);
  }
  const expectedLinks = new Map();
  let sourceClaims = 0, calculatedClaims = 0;
  for (const row of shard.records) {
    assert(nonempty(row.id) && row.country === shard.country && row.civilYear === shard.year && isDate(row.date, shard.year) &&
      Array.isArray(row.labels) && Array.isArray(row.observedPaths), `invalid candidate evidence: ${key}/${row.id}`);
    assert(Array.isArray(row.legacyIdCandidates) && row.legacyIdCandidates.length > 0 &&
      row.legacyIdCandidates.every(nonempty) && new Set(row.legacyIdCandidates).size === row.legacyIdCandidates.length &&
      Array.isArray(row.legacyPublishedIds), `invalid legacy candidate IDs: ${key}/${row.id}`);
    if (row.source === SOURCE) {
      assert(row.applicability === 'exact-engine-paths' && row.labels.length > 0 &&
        row.labels.every(label => nonempty(label.name) && Array.isArray(label.paths) && label.paths.length > 0), `invalid source labels: ${key}/${row.id}`);
      const paths = row.labels.flatMap(label => label.paths);
      assert(paths.every(path => inventory.includes(path)) && new Set(paths).size === paths.length &&
        canonicalJson([...paths].sort()) === canonicalJson([...row.observedPaths].sort()), `identity source path mismatch: ${key}/${row.id}`);
      // Recover legacy rule IDs independently from the exact label names,
      // not from the supplied migration graph or candidate ID list.
      const legacyIds = sortUnique(row.labels.map(label => `dataset-${row.date}-${encodeURIComponent(label.name)}-${shard.country}`));
      assert(canonicalJson(legacyIds) === canonicalJson([...row.legacyIdCandidates].sort()), `identity legacy candidate IDs mismatch: ${key}/${row.id}`);
      sourceClaims += paths.length;
    } else {
      assert(nonempty(row.source) && row.applicability === 'country-context-only' && !row.labels.length && !row.observedPaths.length &&
        canonicalJson(row.contextPaths) === canonicalJson([shard.country]) && row.legacyIdCandidates.length === 1 &&
        nonempty(row.name), `invalid calculated evidence: ${key}/${row.id}`);
      calculatedClaims++;
    }
    // Reconstruct the full set of eligible edges using the builder's exact
    // source/date projection contract; do not accept merely reciprocal links.
    const expected = row.legacyIdCandidates.filter(id => {
      const published = publicRows.get(id);
      return published && published.source === row.source && published.date === row.date &&
        (row.source === SOURCE || published.name === row.name);
    });
    assert(canonicalJson([...expected].sort()) === canonicalJson([...row.legacyPublishedIds].sort()), `identity candidate link mismatch: ${key}/${row.id}`);
    for (const id of expected) {
      if (!expectedLinks.has(id)) expectedLinks.set(id, []);
      expectedLinks.get(id).push(row.id);
    }
  }
  assert(shard.sourceClaims === sourceClaims && shard.calculatedClaims === calculatedClaims, `identity claim count mismatch: ${key}`);
  for (const row of shard.migration) {
    const expected = expectedLinks.get(row.publishedId) ?? [];
    assert(expected.length > 0 && Array.isArray(row.candidateIds) &&
      canonicalJson([...expected].sort()) === canonicalJson([...row.candidateIds].sort()), `identity published link mismatch: ${key}/${row.publishedId}`);
  }
  addIdentityShard(summary, shard);
  if (country === shard.country && (year === null || year === shard.year)) selected.push(shard);
}
assert(seen.size === snapshot.shards.size, 'identity coverage mismatch');
assert(canonicalJson({ ...summary, sha256: digest }) === canonicalJson(report.identityAudit), 'identity summary mismatch');
if (adopted) {
  assert(validRegionalRegistry(registry, regionalSummary, snapshot.manifest, summary, reviews), 'regional registry mismatch');
  assert(canonicalJson(regionalSummary) === canonicalJson(report.regionalAudit) &&
    canonicalJson(regionalReviewQueue) === canonicalJson(report.regionalReviewQueue), 'regional audit report mismatch');
  for (const ledger of snapshot.regionalLedgers.values()) for (const row of ledger.records) {
    assert(publicUids.has(row.icsUid) === (row.allocation === 'retained'), 'canonical UID overlaps a different historical allocation');
  }
}
assert(country === undefined || selected.length > 0, 'requested country-year not covered');
console.log(JSON.stringify({ identityAudit: report.identityAudit, ...(adopted ? { regionalAudit: regionalSummary } : {}), ...(country ? { selected } : {}) }, null, 2));
