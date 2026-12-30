// Finish a date-holidays update (see docs/H2-engine-updates.md):
//   1. npm install -DE date-holidays@X; set SOURCE_VERSION and engine-adapter.json
//   2. node dataset/build.mjs --force     (fails on the stale registries, but writes the evidence)
//   3. node dataset/rebind.mjs            (prints what changes; --write saves it)
//   4. node dataset/build.mjs             (must pass)
// Exits 1 and writes nothing if an official calendar needs a decision.
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { SOURCE_VERSION, assert } from './lib/contract.mjs';
import { hashIdentityEvidence } from './lib/identity-candidates.mjs';
import { liveShard } from './lib/live-shard.mjs';
import { rebindOfficial, bindRegistries } from './lib/rebind.mjs';
import { buildProjections } from './lib/rule-projections.mjs';
import { patchJsonText, replaceItems, sameJson } from './intelligence/json-text.mjs';

const { values: args } = parseArgs({ options: { write: { type: 'boolean', default: false }, cache: { type: 'string', default: '.cache/dataset' } } });
const url = name => new URL(`./config/${name}.json`, import.meta.url);
const read = async name => JSON.parse(await readFile(url(name), 'utf8'));
const [evidence, corrections, publication, registry, dates, rules, intake] = await Promise.all(['official-evidence', 'official-corrections',
  'official-publication', 'identity-registry', 'calculated-date-corrections', 'holiday-rules', 'us-state-governance'].map(read));
const report = JSON.parse(await readFile(`${args.cache}/report.json`, 'utf8')), sha256 = await hashIdentityEvidence(`${args.cache}/identity-candidates.jsonl`);
assert(report.sourceVersion === SOURCE_VERSION && report.identityAudit?.sha256 === sha256 && report.regionalAudit?.shards === report.identityAudit.shards,
  'run node dataset/build.mjs --force first: the evidence does not cover this engine version');

const shards = new Map();
const shardFor = (country, year) => {
  const key = `${country}/${year}`;
  if (!shards.has(key)) shards.set(key, liveShard(country, year));
  return shards.get(key);
};
const result = rebindOfficial(evidence, corrections, publication, shardFor);
for (const line of result.changes) console.log(`  ${line}`);
if (result.problems.length) {
  console.error(`Needs a decision (${result.problems.length}); nothing was written:`);
  for (const line of result.problems) console.error(`  - ${line}`);
  process.exit(1);
}
const bound = bindRegistries({ evidence, corrections, publication }, result, SOURCE_VERSION, sha256);
const { manifest, identityAudit: identity, regionalAudit: regional } = report;
const nextRegistry = { ...registry, sourceVersion: SOURCE_VERSION, evidenceSha256: sha256, countries: manifest.countryCount, shards: identity.shards,
  rows: identity.publishedRows, adopted: identity.oneToOneCandidates, held: identity.publishedReviewRows, candidates: identity.candidates,
  sourceClaims: identity.sourceClaims, calculatedClaims: identity.calculatedClaims,
  regionalPolicy: Object.fromEntries(Object.keys(registry.regionalPolicy).map(k => [k, k === 'schema' ? registry.regionalPolicy.schema : regional[k]])) };
if (!args.write) { console.log(`${result.changes.length} bindings change. Run again with --write to save.`); process.exit(0); }
const save = (name, value, indent = 2) => writeFile(url(name), JSON.stringify(value, null, indent) + '\n');
const projections = await buildProjections({ evidence, rules, intake }, async (country, year) => shardFor(country, year));
// These two are partly hand-written: keep their layout and change only what differs.
const head = (from, to) => Object.keys(to).filter(k => typeof to[k] !== 'object' && to[k] !== from[k]).map(k => ({ op: 'replace', path: [k], value: to[k] }));
const correctionsText = replaceItems(await readFile(url('official-corrections'), 'utf8'), ['decisions'], bound.corrections.decisions);
await writeFile(url('official-corrections'), patchJsonText(correctionsText, head(corrections, bound.corrections), bound.corrections));
const publicationEdits = bound.publication.scopes.flatMap((plan, i) => [
  ...plan.events.flatMap((event, k) => sameJson(event, publication.scopes[i].events[k]) ? [] : [{ op: 'replace', path: ['scopes', i, 'events', k], value: event }]),
  ...(sameJson(plan.exclusions, publication.scopes[i].exclusions) ? [] : [{ op: 'replace', path: ['scopes', i, 'exclusions'], value: plan.exclusions }])]);
await writeFile(url('official-publication'), patchJsonText(await readFile(url('official-publication'), 'utf8'), [...head(publication, bound.publication), ...publicationEdits], bound.publication));
await save('identity-registry', nextRegistry);
await save('rule-projections', projections);
// The date corrections file keeps its compact layout: only the digest changes.
const text = await readFile(url('calculated-date-corrections'), 'utf8');
await writeFile(url('calculated-date-corrections'), text.replace(dates.baselineEvidenceSha256, sha256));
console.log(`Saved ${result.changes.length} changed bindings and ${projections.scopes.length} calculated calendars. Now run node dataset/build.mjs.`);
