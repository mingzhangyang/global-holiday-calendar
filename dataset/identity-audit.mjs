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
assert(snapshot.manifest.schema === SCHEMA && canonicalJson(snapshot.manifest) === canonicalJson(report.manifest), 'identity report/public manifest mismatch');
const summary = newIdentitySummary(), seen = new Set(), selected = [];
for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
  const shard = JSON.parse(line);
  const key = `${shard.country}/${shard.year}`;
  assert(shard.schema === IDENTITY_SCHEMA && isCountry(shard.country) && Number.isInteger(shard.year) &&
    !seen.has(key) && Array.isArray(shard.records) && Array.isArray(shard.migration), `invalid evidence shard: ${key}`);
  const publicRows = snapshot.shards.get(key), inventory = snapshot.inventories.get(key);
  assert(publicRows, `unexpected evidence shard: ${key}`);
  assert(validJurisdictionInventory(shard.country, shard.jurisdictionInventory) &&
    canonicalJson(sortUnique(shard.jurisdictionInventory)) === canonicalJson(inventory), `identity jurisdiction inventory mismatch: ${key}`);
  seen.add(key);
  const records = new Map(shard.records.map(row => [row.id, row]));
  const migration = new Map(shard.migration.map(row => [row.publishedId, row]));
  assert(records.size === shard.records.length && migration.size === shard.migration.length, `duplicate identity evidence: ${key}`);
  assert(migration.size === publicRows.size, `identity published row count mismatch: ${key}`);
  let sourceClaims = 0, calculatedClaims = 0;
  for (const row of shard.records) {
    assert(nonempty(row.id) && row.country === shard.country && row.civilYear === shard.year && isDate(row.date, shard.year) &&
      Array.isArray(row.labels) && Array.isArray(row.observedPaths), `invalid candidate evidence: ${key}/${row.id}`);
    if (row.source === SOURCE) {
      assert(row.applicability === 'exact-engine-paths' && row.labels.length > 0 &&
        row.labels.every(label => Array.isArray(label.paths) && label.paths.length > 0), `invalid source labels: ${key}/${row.id}`);
      const paths = row.labels.flatMap(label => label.paths);
      assert(paths.every(path => inventory.includes(path)) && new Set(paths).size === paths.length &&
        canonicalJson([...paths].sort()) === canonicalJson([...row.observedPaths].sort()), `identity source path mismatch: ${key}/${row.id}`);
      sourceClaims += paths.length;
    } else {
      assert(nonempty(row.source) && row.applicability === 'country-context-only' && !row.labels.length && !row.observedPaths.length &&
        canonicalJson(row.contextPaths) === canonicalJson([shard.country]), `invalid calculated evidence: ${key}/${row.id}`);
      calculatedClaims++;
    }
    assert(row.legacyPublishedIds.every(id => migration.get(id)?.candidateIds.includes(row.id)), `broken candidate link: ${key}/${row.id}`);
  }
  assert(shard.sourceClaims === sourceClaims && shard.calculatedClaims === calculatedClaims, `identity claim count mismatch: ${key}`);
  for (const row of shard.migration) {
    const published = publicRows.get(row.publishedId);
    // Shard rows omit countryCode; the public shard key supplies it for the
    // existing ICS UID contract (not the candidate's proposed identity).
    assert(published && row.date === published.date && row.name === published.name &&
      row.publishedUid === eventUid({ ...published, countryCode: shard.country }), `identity published tuple mismatch: ${key}/${row.publishedId}`);
    assert(row.candidateIds.length > 0 && row.candidateIds.every(id => records.get(id)?.legacyPublishedIds.includes(row.publishedId)), `broken published link: ${key}/${row.publishedId}`);
  }
  addIdentityShard(summary, shard);
  if (country === shard.country && (year === null || year === shard.year)) selected.push(shard);
}
assert(seen.size === snapshot.shards.size, 'identity coverage mismatch');
assert(canonicalJson({ ...summary, sha256: digest }) === canonicalJson(report.identityAudit), 'identity summary mismatch');
assert(country === undefined || selected.length > 0, 'requested country-year not covered');
console.log(JSON.stringify({ identityAudit: report.identityAudit, ...(country ? { selected } : {}) }, null, 2));
