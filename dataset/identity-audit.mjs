// Verify the offline evidence against its bound report, then optionally inspect
// one country's records or one country-year. No network or public API needed.
// node dataset/identity-audit.mjs [.cache/dataset] [CC] [YYYY]
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { assert, canonicalJson, isCountry, isYear } from './lib/contract.mjs';
import { IDENTITY_SCHEMA, newIdentitySummary, addIdentityShard, hashIdentityEvidence, validIdentitySummary } from './lib/identity-candidates.mjs';

const [cache = '.cache/dataset', country, yearText, ...rest] = process.argv.slice(2);
const year = yearText === undefined ? null : Number(yearText);
assert(rest.length === 0 && (country === undefined || isCountry(country)) &&
  (year === null || (country && isYear(year))), 'usage: node dataset/identity-audit.mjs [cache] [CC] [YYYY]');
const report = JSON.parse(await readFile(join(cache, 'report.json'), 'utf8'));
const path = join(cache, 'identity-candidates.jsonl');
const digest = await hashIdentityEvidence(path);
assert(Array.isArray(report.failures) && report.failures.length === 0 &&
  validIdentitySummary(report.identityAudit, report.manifest, digest), 'incomplete or mismatched identity evidence');
const summary = newIdentitySummary(), seen = new Set(), countries = new Set(), selected = [];
const [min, max] = report.manifest.years;
assert(isYear(min) && isYear(max) && min <= max, 'invalid report year range');
for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
  const shard = JSON.parse(line);
  const key = `${shard.country}/${shard.year}`;
  assert(shard.schema === IDENTITY_SCHEMA && isCountry(shard.country) && Number.isInteger(shard.year) &&
    shard.year >= min && shard.year <= max && !seen.has(key) && Array.isArray(shard.records) && Array.isArray(shard.migration), `invalid evidence shard: ${key}`);
  seen.add(key); countries.add(shard.country);
  const records = new Map(shard.records.map(row => [row.id, row]));
  const migration = new Map(shard.migration.map(row => [row.publishedId, row]));
  assert(records.size === shard.records.length && migration.size === shard.migration.length, `duplicate identity evidence: ${key}`);
  for (const row of shard.records) {
    assert(row.legacyPublishedIds.every(id => migration.get(id)?.candidateIds.includes(row.id)), `broken candidate link: ${key}/${row.id}`);
  }
  for (const row of shard.migration) {
    assert(row.candidateIds.length > 0 && row.candidateIds.every(id => records.get(id)?.legacyPublishedIds.includes(row.publishedId)), `broken published link: ${key}/${row.publishedId}`);
  }
  addIdentityShard(summary, shard);
  if (country === shard.country && (year === null || year === shard.year)) selected.push(shard);
}
assert(countries.size === report.manifest.countryCount && seen.size === countries.size * (max - min + 1), 'identity coverage mismatch');
assert(canonicalJson({ ...summary, sha256: digest }) === canonicalJson(report.identityAudit), 'identity summary mismatch');
assert(country === undefined || selected.length > 0, 'requested country-year not covered');
console.log(JSON.stringify({ identityAudit: report.identityAudit, ...(country ? { selected } : {}) }, null, 2));
