// Independent offline H2.3-A audit and scoped correction projection.
// CI must run identity-audit.mjs first, then this command against the same
// generated public snapshot. --evidence-only is explicit local replay mode,
// never a replacement for the published-snapshot comparison.
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { validateEvidence, engineScopeRows, publishedScopeRows, compareScope, reconcileScope,
  expandWorkSchedule, digest, AUDIT_SCHEMA } from './lib/official-evidence.mjs';
import { validateRegionalExpansion, regionalSpecialHints, summarizeRegionalExpansion } from './lib/regional-official-evidence.mjs';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const { values } = parseArgs({ options: {
  cache: { type:'string', default:'.cache/dataset' },
  'public-data': { type:'string', default:'public/data' },
  'evidence-only': { type:'boolean', default:false },
  output: { type:'string' }
} });
const readJson = async path => JSON.parse(await readFile(path,'utf8'));
const evidence = await readJson(new URL('./config/official-evidence.json', import.meta.url));
const corrections = await readJson(new URL('./config/official-corrections.json', import.meta.url));
validateEvidence(evidence, corrections);
const expansion = await readJson(new URL('./config/regional-official-evidence.json', import.meta.url));
validateRegionalExpansion(expansion, evidence.scopes);
const european = await readJson(new URL('./config/european-regional-evidence.json', import.meta.url));
validateRegionalExpansion(european, [...evidence.scopes,...expansion.scopes], 'europe');
const report = await readJson(join(values.cache,'report.json'));
assert(Array.isArray(report.failures) && !report.failures.length && report.sourceVersion === corrections.engineVersion &&
  report.identityAudit?.sha256 === corrections.evidenceSha256 && report.manifest?.shardCount > 0,
  'audit report does not match pinned successful identity evidence');
const path = join(values.cache,'identity-candidates.jsonl');
const hash = createHash('sha256');
for await (const chunk of createReadStream(path)) hash.update(chunk);
const evidenceSha256 = hash.digest('hex');
assert(evidenceSha256 === corrections.evidenceSha256, 'identity evidence drift; review registry revision required');
const selected = new Map(), seen = new Set();
const required = new Set([...evidence.scopes,...expansion.scopes,...european.scopes].map(s => `${s.country}/${s.year}`));
for await (const line of createInterface({input:createReadStream(path),crlfDelay:Infinity})) {
  const shard = JSON.parse(line), k = `${shard.country}/${shard.year}`;
  assert(shard.schema === 'global-holiday-identity-candidates-v1' && !seen.has(k), `bad or duplicate evidence shard ${k}`);
  seen.add(k);
  if (required.has(k)) selected.set(k,shard);
}
assert(seen.size === report.manifest.shardCount && selected.size === required.size, 'incomplete identity evidence coverage');
const manifest = values['evidence-only'] ? null : await readJson(join(values['public-data'],'manifest.json'));
if (manifest) assert(manifest.schema === 'global-holiday-dataset-v3' && digest(manifest) === digest(report.manifest), 'public v3 manifest/report mismatch');
const published = new Map(), scopes = [];
for (const scope of evidence.scopes) {
  const k = `${scope.country}/${scope.year}`;
  const result = reconcileScope(scope,engineScopeRows(selected.get(k),scope),corrections.decisions.filter(d=>d.scopeId===scope.id));
  let publishedComparison = null;
  if (manifest) {
    if (!published.has(k)) published.set(k,await readJson(join(values['public-data'],'holidays',scope.country,`${scope.year}.json`)));
    const shard = published.get(k);
    assert(shard.schema === manifest.schema && shard.identityRegistry === manifest.identityRegistry && shard.sourceVersion === manifest.sourceVersion, `public shard contract mismatch ${k}`);
    publishedComparison = { layer:scope.path===scope.country?'country-default':'regional-ledger-not-endpoint',
      comparison:compareScope(scope,publishedScopeRows(shard,scope)) };
  }
  scopes.push({ id:scope.id,country:scope.country,year:scope.year,path:scope.path,basis:scope.basis,
    verification:scope.verification,scopeNote:scope.scopeNote,sourceIds:scope.sourceIds,
    officialEvents:scope.events, ...result, publishedComparison });
}
// Keep the original A/B1 audit envelope and counts intact: the separate
// diagnostic extension is not an input to the pinned publication registry.
async function auditExpansion(expansion) {
  const regionalScopes = [];
  for (const scope of expansion.scopes) {
    const k = `${scope.country}/${scope.year}`;
    const engineRows = engineScopeRows(selected.get(k),scope);
    let ledgerRows = null;
    if (manifest) {
      if (!published.has(k)) published.set(k,await readJson(join(values['public-data'],'holidays',scope.country,`${scope.year}.json`)));
      const shard = published.get(k);
      assert(shard.schema === manifest.schema && shard.identityRegistry === manifest.identityRegistry && shard.sourceVersion === manifest.sourceVersion, `public shard contract mismatch ${k}`);
      ledgerRows = publishedScopeRows(shard,scope);
    }
    regionalScopes.push({id:scope.id,country:scope.country,year:scope.year,path:scope.path,basis:scope.basis,
      scopeNote:scope.scopeNote,sourceIds:scope.sourceIds,state:'diagnostic-only',
      officialEvents:scope.events,engineComparison:compareScope(scope,engineRows),
      publishedComparison:ledgerRows === null ? null : {layer:'regional-ledger-not-endpoint',comparison:compareScope(scope,ledgerRows)},
      specialClaims:regionalSpecialHints(scope,engineRows,ledgerRows)});
  }
  return {schema:expansion.schema,version:expansion.version,evidenceSha256:digest(expansion),
    publication:'diagnostic-only; no corrections or UID allocations',sources:expansion.sources,
    summary:summarizeRegionalExpansion(regionalScopes),scopes:regionalScopes};
}
const regionalExpansion = await auditExpansion(expansion);
const europeanRegionalExpansion = await auditExpansion(european);
const workSchedules = evidence.workSchedules.map(s=>expandWorkSchedule(s,evidence.scopes.find(v=>v.country===s.country&&v.year===s.year&&v.basis==='national-statutory')));
const summary = {
  countries:new Set(scopes.map(s=>s.country)).size, scopes:scopes.length, officialEvents:scopes.reduce((n,s)=>n+s.officialEvents.length,0),
  reconciled:scopes.filter(s=>s.state==='scope-reconciled').length, diagnosticOnly:scopes.filter(s=>s.state==='diagnostic-only').length,
  unresolved:scopes.filter(s=>s.state==='review-required').length,
  additions:scopes.reduce((n,s)=>n+s.applied.filter(d=>d.action==='add-to-scope').length,0),
  exclusions:scopes.reduce((n,s)=>n+s.applied.filter(d=>d.action==='exclude-from-scope').length,0),
  projectedEvents:scopes.reduce((n,s)=>n+(s.projection?.length??0),0), sourceShards:seen.size,
  publishedComparisons:scopes.filter(s=>s.publishedComparison!==null).length
};
assert(summary.additions+summary.exclusions===corrections.decisions.length,'unconsumed correction decision');
const output = {schema:AUDIT_SCHEMA,evidenceVersion:evidence.version,officialEvidenceSha256:digest(evidence),
  correctionsSha256:digest(corrections),evidenceSha256,engineVersion:corrections.engineVersion,
  mode:manifest?'verified-public-snapshot-comparison':'evidence-only-replay',
  publication:'offline-only; no changes to public v3 data or subscription UIDs',
  sources:evidence.sources,summary,scopes,workSchedules,regionalExpansion,europeanRegionalExpansion};
await writeFile(values.output??join(values.cache,'official-evidence-audit.json'),JSON.stringify(output,null,2)+'\n');
console.log(`Official evidence: ${summary.countries} countries, ${summary.scopes} scopes, ${summary.officialEvents} official events; ${summary.reconciled} reconciled, ${summary.diagnosticOnly} diagnostic, ${summary.unresolved} unresolved; ${summary.additions} scope additions, ${summary.exclusions} scope exclusions; ${summary.publishedComparisons} public comparisons.`);
console.log(`Regional diagnostic expansion: ${regionalExpansion.summary.scopes} scopes, ${regionalExpansion.summary.fullDayClaims} full-day claims, ${regionalExpansion.summary.specialClaims} special claims; ${regionalExpansion.summary.publishedComparisons} ledger comparisons. No publication changes.`);
console.log(`European diagnostic expansion: ${europeanRegionalExpansion.summary.scopes} scopes, ${europeanRegionalExpansion.summary.fullDayClaims} full-day claims, ${europeanRegionalExpansion.summary.specialClaims} special claims; ${europeanRegionalExpansion.summary.publishedComparisons} ledger comparisons. No publication changes.`);
assert(summary.unresolved===0,'unreviewed official-scope discrepancy; inspect audit before publication');
