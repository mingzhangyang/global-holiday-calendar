import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectCandidateRun, compareCandidateAudits, countNominalObservedPairs} from '../lib/candidate-audit.mjs';
import {canonicalJson, sha256, SCHEMA, SOURCE, SOURCE_VERSION, LICENSE, MIN_YEAR, MAX_YEAR} from '../lib/contract.mjs';

const config = JSON.parse(await readFile(new URL('../config/countries.json', import.meta.url), 'utf8'));
const checks = [{country:'US', year:2027, date:'2027-07-05', substitute:true, namePattern:'independence', reference:'fixture only'}];
const commit = 'a'.repeat(40);
const rows = [
  {countryCode:'US',date:'2027-07-04',name:'Independence Day',localName:'Independence Day',scope:'public',type:'public',global:true,substitute:false,jurisdictions:['US'],subdivisionCodes:[],rules:['07-04 observed'],source:SOURCE,sourceVersion:SOURCE_VERSION,providerType:'public',localNameVariants:{US:'Independence Day'}},
  {countryCode:'US',date:'2027-07-05',name:'Independence Day (substitute day)',localName:'Independence Day (substitute day)',scope:'public',type:'public',global:true,substitute:true,jurisdictions:['US'],subdivisionCodes:[],rules:['07-04 observed'],source:SOURCE,sourceVersion:SOURCE_VERSION,providerType:'public',localNameVariants:{US:'Independence Day (substitute day)'}}
];
const candidate = {schema:SCHEMA,country:'US',year:2027,status:'candidate',source:SOURCE,sourceVersion:SOURCE_VERSION,license:LICENSE,h1ObservancesIncluded:true,jurisdictionInventory:['US'],issues:['test review signal'],holidays:rows};
const pinned=config.ruleCountries.split(' ');
let directory, report, candidateText;
const inspect = () => inspectCandidateRun({directory, config, officialChecks:checks, expectedCommit:commit});
const reportPath = () => join(directory,'audit.json');
const shardPath = () => join(directory,'candidates','US','2027.json');
const setReport = data => writeFile(reportPath(),canonicalJson(data));
async function withReport(change, operation) {
  const altered = structuredClone(report); change(altered);
  await setReport(altered);
  try {await operation();} finally {await setReport(report);}
}
before(async()=>{
  directory=await mkdtemp(join(tmpdir(),'h15-audit-test-'));
  await mkdir(join(directory,'candidates'));
  for (const country of pinned) await mkdir(join(directory,'candidates',country));
  const lock=canonicalJson({packages:{'':{dependencies:{'date-holidays':SOURCE_VERSION}},'node_modules/date-holidays':{version:SOURCE_VERSION,integrity:'sha512-syntheticFixtureOnly',license:'(ISC AND CC-BY-3.0)'}}});
  const license='fixture upstream license';
  await writeFile(join(directory,'UPSTREAM-LICENSE.txt'),license);
  await writeFile(join(directory,'dependency-lock.json'),lock);
  candidateText=canonicalJson(candidate); await writeFile(shardPath(),candidateText);
  const digest=await sha256(candidateText);
  const results=pinned.flatMap(country=>Array.from({length:MAX_YEAR-MIN_YEAR+1},(_,i)=>{
    const year=MIN_YEAR+i;
    return country==='US'&&year===2027?{country,year,status:'candidate',holidayCount:rows.length,issues:candidate.issues,sha256:digest}:{country,year,status:'unavailable',reason:'synthetic test; no engine execution'};
  }));
  report={sourceVersion:SOURCE_VERSION,repoHead:commit,lockSha256:await sha256(lock),licenseSha256:await sha256(license),candidateCountryCount:pinned.length,ruleFileCount:pinned.length,engineCountryCount:pinned.length,catalogMissing:[],catalogAdded:[],popularMissing:[],oldInventoryMissing:[],results,summary:{candidate:1,unsupported:0,unavailable:results.length-1},officialChecks:[{...checks[0],passed:true}],releaseEligible:0};
  await setReport(report);
});
after(async()=>{if(directory)await rm(directory,{recursive:true,force:true});});

test('candidate-only audit reads every inventory/year row, checks actual bytes, and flags all gaps',async()=>{
  const result=await inspect();
  assert.equal(result.expectedCountryYears,4179);
  assert.equal(result.totals.candidate,1);
  assert.equal(result.totals.unavailable,4178);
  assert.equal(result.byYear[2035].unavailable,199);
  assert.equal(result.byCountry.US.candidate,1);
  assert.equal(result.totals.nominalObservedPairs,1);
  assert.equal(result.totals.issueShards,1);
  assert.equal(result.gates.officialSamplesPass,true);
  assert.equal(result.gates.allCandidateShardsGenerated,false);
  assert.equal(result.reviewSignals.noUnresolvedGeneratorIssues,false);
  assert.equal(result.reviewSignals.issueShards,1);
  assert.equal('noUnresolvedGeneratorIssues' in result.gates,false);
  assert.equal(result.releaseEligible,0);
  assert.equal(result.previousInventoryVerified,false);
});
test('candidate audit rejects missing and duplicate country-year rows',async()=>{
  await withReport(x=>x.results.pop(),async()=>assert.rejects(inspect,/missing audit rows/));
  await withReport(x=>x.results.push(x.results[0]),async()=>assert.rejects(inspect,/duplicate audit row/));
});
test('candidate audit rejects falsely promoted release and fabricated catalog count',async()=>{
  await withReport(x=>x.releaseEligible=1,async()=>assert.rejects(inspect,/candidate-only/));
  await withReport(x=>x.engineCountryCount=200,async()=>assert.rejects(inspect,/catalog reconciliation/));
});
test('candidate audit independently recalculates official date checks',async()=>{
  await withReport(x=>x.officialChecks[0].passed=false,async()=>assert.rejects(inspect,/official check disagrees/));
  await withReport(x=>x.officialChecks=[],async()=>assert.rejects(inspect,/official check count/));
});
test('candidate audit rejects corrupted shard and unreported extra file',async()=>{
  await writeFile(shardPath(),candidateText+' ');
  try {await assert.rejects(inspect,/hash mismatch/);} finally {await writeFile(shardPath(),candidateText);}
  const extra=join(directory,'candidates','US','extra.json'); await writeFile(extra,'{}');
  try {await assert.rejects(inspect,/unexpected extra shard/);} finally {await rm(extra);}
});
test('candidate audit rejects rehashed but inconsistent provider and jurisdiction metadata',async()=>{
  const altered=structuredClone(candidate);altered.holidays[0].localNameVariants={US:'Different name'};
  const text=canonicalJson(altered);await writeFile(shardPath(),text);
  try {
    const digest=await sha256(text);
    await withReport(x=>{x.results.find(r=>r.country==='US'&&r.year===2027).sha256=digest;},async()=>assert.rejects(inspect,/local-name provenance/));
  } finally {await writeFile(shardPath(),candidateText);}
});
test('candidate audit refuses an unavailable row with a data file',async()=>{
  await withReport(x=>{const e=x.results.find(r=>r.country==='US'&&r.year===2027);e.status='unavailable';e.reason='bad';},async()=>assert.rejects(inspect,/unavailable row contains a shard/));
});
test('candidate audit binds to checkout and real dependency-lock bytes',async()=>{
  await assert.rejects(()=>inspectCandidateRun({directory,config,officialChecks:checks,expectedCommit:'b'.repeat(40)}),/revision mismatch/);
  await withReport(x=>x.lockSha256='a'.repeat(64),async()=>assert.rejects(inspect,/dependency lock/));
  await withReport(x=>x.licenseSha256='a'.repeat(64),async()=>assert.rejects(inspect,/upstream license/));
});
test('nominal/observed date pairing does not remove or reclassify the records',()=>{
  assert.equal(countNominalObservedPairs(rows),1);
  assert.equal(rows.length,2);
  assert.equal(countNominalObservedPairs([rows[1]]),0);
});
test('timezone comparison detects byte changes and reports identical but incomplete runs as non-release',async()=>{
  const a=await inspect(),b=structuredClone(a);
  let result=compareCandidateAudits(a,b);
  assert.equal(result.byteParity,true);assert.equal(result.identicalCandidates,1);assert.equal(result.bothCandidateAuditGatesPass,false);assert.equal(result.releaseEligible,0);
  b.entries.find(x=>x.status==='candidate').sha256='b'.repeat(64);
  result=compareCandidateAudits(a,b);assert.equal(result.byteParity,false);assert.equal(result.differences[0].key,'US/2027');
  b.lockSha256='c'.repeat(64);assert.throws(()=>compareCandidateAudits(a,b),/different source\/lock/);
});
