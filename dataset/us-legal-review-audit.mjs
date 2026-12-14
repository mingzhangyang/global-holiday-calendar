// H2.6B2: read-only comparison against the pinned identity evidence and raw ledger.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { compareScope, engineScopeRows, publishedScopeRows, digest } from './lib/official-evidence.mjs';
import { validateUsLegalEvidence, rankUsReviewQueue, exactReviewCandidates, legalReviewComparison } from './lib/us-legal-review.mjs';
import { validRegionalLedger } from '../shared/regional-ledger.js';
import { validPublicIdentityRows } from '../shared/public-identity.js';

const {values}=parseArgs({options:{cache:{type:'string',default:'.cache/dataset'},'public-data':{type:'string',default:'public/data'},'evidence-only':{type:'boolean',default:false},output:{type:'string'}}});
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const registry=await json(new URL('./config/identity-registry.json',import.meta.url));
const evidence=await json(new URL('./config/us-legal-review.json',import.meta.url));
validateUsLegalEvidence(evidence);
const report=await json(join(values.cache,'report.json'));
assert(Array.isArray(report.failures)&&!report.failures.length&&report.sourceVersion===registry.sourceVersion&&
  report.identityAudit?.sha256===registry.evidenceSha256&&report.manifest?.shardCount===registry.shards&&
  report.manifest?.identityRegistry===registry.version,'report does not match pinned identity evidence');
const priority=rankUsReviewQueue(report);
const path=join(values.cache,'identity-candidates.jsonl'),hash=createHash('sha256');
for await(const chunk of createReadStream(path))hash.update(chunk);
assert.equal(hash.digest('hex'),registry.evidenceSha256,'identity evidence drift');
const needed=new Set(evidence.scopes.map(scope=>scope.country+'/'+scope.year)),seen=new Set(),selected=new Map();
for await(const line of createInterface({input:createReadStream(path),crlfDelay:Infinity})){
  const shard=JSON.parse(line),key=shard.country+'/'+shard.year;
  assert(shard.schema==='global-holiday-identity-candidates-v1'&&!seen.has(key),'bad or duplicate identity shard '+key);
  seen.add(key);
  if(needed.has(key))selected.set(key,shard);
}
assert(seen.size===registry.shards&&selected.size===needed.size,'incomplete identity evidence');
const manifest=values['evidence-only']?null:await json(join(values['public-data'],'manifest.json'));
if(manifest)assert.deepEqual(manifest,report.manifest,'public manifest/report mismatch');
const scopes=[];
for(const scope of evidence.scopes){
  const engine=selected.get(scope.country+'/'+scope.year);
  const engineRows=engineScopeRows(engine,scope),engineHints=exactReviewCandidates(engine,scope.path,'engine');
  let ledgerRows=null,ledgerHints=null;
  if(manifest){
    const shard=await json(join(values['public-data'],'holidays',scope.country,scope.year+'.json'));
    assert(shard.schema===manifest.schema&&shard.identityRegistry===manifest.identityRegistry&&shard.sourceVersion===manifest.sourceVersion&&
      shard.country===scope.country&&shard.year===scope.year&&validPublicIdentityRows(shard.holidays,scope.country)&&
      validRegionalLedger(shard.regionalLedger,scope.country,scope.year,shard.jurisdictionInventory,shard.holidays),'invalid raw regional ledger');
    ledgerRows=publishedScopeRows(shard,scope);
    ledgerHints=exactReviewCandidates(shard,scope.path,'ledger');
  }
  scopes.push(legalReviewComparison(scope,engineRows,ledgerRows,engineHints,ledgerHints,compareScope));
}
const output={schema:'global-holiday-us-legal-review-audit-v1',revision:evidence.revision,checkedOn:evidence.checkedOn,
  evidenceSha256:registry.evidenceSha256,legalEvidenceSha256:digest(evidence),reportInputHash:report.inputHash,
  mode:manifest?'verified-raw-ledger-comparison':'evidence-only-replay',
  publication:'diagnostic-only; no change to public calendars, completeness or UIDs',
  sources:evidence.sources,priority,scopes};
await writeFile(values.output??join(values.cache,'us-legal-review-audit.json'),JSON.stringify(output,null,2)+'\n');
for(const scope of scopes)console.log(scope.id,JSON.stringify(Object.fromEntries(Object.entries(scope.projections).map(([key,p])=>[key,p.engine.counts]))),'manual/statute discrepancies:',scope.dateDisagreements.length);
console.log('US raw review queue:',priority.blockedPaths,'paths;',priority.focusPublicBlocked,'public and',priority.focusAllBlocked,'all scope holds in 2026/2027.');
