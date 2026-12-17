// Explicit governance CLI. No writes to public/data or any release registry.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildCatalog, validateRegistry, resolveProfile, registerCandidate, discoverForScope, liveFormat } from './registry.mjs';
import { capture } from './collector.mjs';
import { verifyLive } from './verification.mjs';
import { replayFixtures } from './replay.mjs';
import { archiveDirectory, archiveCapture, verifyArchive, pilotSourceRetention, archiveFailure, verifyFailure } from './evidence-archive.mjs';
import { auditArchive, copyArchive, newArchiveTarget } from './archive-operations.mjs';
import { probeWorkbookCandidate } from './xlsx-probe.mjs';
import { acceptRuleRegistry, validateRuleRegistry, evaluateRuleSet, ruleSetDigest } from './semantics.mjs';
import { compareAll, readCaptureDirectory } from './comparison.mjs';
import { candidateCommand } from './candidate-cli.mjs';
import { cohortCommand } from './cohort-cli.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const cache=join(root,'.cache','intelligence');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const names=['official-evidence','regional-official-evidence','us-legal-review','us-state-governance'];
const regs=Object.fromEntries(await Promise.all(names.map(async n=>[n,await json(join(root,'dataset','config',n+'.json'))])));
const catalog=buildCatalog(regs);
const config=await json(join(root,'dataset','config','intelligence-sources.json'));
validateRegistry(config,catalog);
const context=id=>resolveProfile(config,catalog,regs,id);
const summary={sourceReferences:catalog.sources.length,distinctUrls:new Set(catalog.sources.map(s=>s.url)).size,scopeReferences:catalog.scopes.length,locatorOnly:catalog.sources.filter(s=>s.retrievalStatus==='locator-only').length,thirdPartyOrHosted:catalog.sources.filter(s=>s.authorityStatus==='third-party-or-hosted-reproduction').length,profiles:config.profiles.length,candidates:config.candidates.length};

function registryChecks(){
  const refs=new Set(catalog.sources.map(s=>s.ref));
  assert.equal(refs.size,catalog.sources.length);
  assert.equal(new Set(catalog.scopes.map(s=>s.ref)).size,catalog.scopes.length);
  assert.ok(catalog.scopes.every(s=>s.sourceRefs.every(ref=>refs.has(ref))));
  assert.throws(()=>validateRegistry({...config,profiles:[...config.profiles,config.profiles[0]]},catalog));
  const pending=structuredClone(config);
  const approved=pending.candidates.find(c=>c.id==='gb-bank-api');approved.status='pending';delete approved.review;
  assert.throws(()=>validateRegistry(pending,catalog));
  const wrong=structuredClone(config);
  wrong.profiles.find(p=>p.id==='md-2026-employee').scopeRef='official-evidence:us-2026-de-state-employee';
  assert.throws(()=>validateRegistry(wrong,catalog));
  const {status,review,...lead}=config.candidates.find(c=>c.id==='gb-bank-api');
  assert.throws(()=>registerCandidate(config,catalog,{...lead,id:'duplicate-url'}));
  assert.throws(()=>registerCandidate(config,catalog,{...lead,id:'bad-address',url:'https://127.0.0.1/a'}));
  assert.throws(()=>registerCandidate(config,catalog,{...lead,status:'approved-for-acquisition'}));
  const next=registerCandidate(config,catalog,{...lead,id:'unreviewed-lead',url:'https://example.com/candidate.json',discovery:'synthetic test lead'});
  assert.equal(next.candidates.at(-1).status,'pending');
  assert.equal(config.candidates.length+1,next.candidates.length);
  const md=discoverForScope(catalog,'US/MD',2026);
  assert.ok(md.scopes.length>0&&md.scopes.every(s=>s.path==='US/MD'&&s.year===2026));
}
async function replay(){
  registryChecks();
  const manifest=await json(join(root,'dataset','intelligence','fixtures','manifest.json'));
  assert.equal(manifest.schema,'holiday-intelligence-replay-v2');
  assert.ok(manifest.fixtures.some(f=>f.profile==='gb-2026-eng-bank'));
  const results=await replayFixtures({manifest,config,context,cache,readFixture:file=>readFile(join(root,'dataset','intelligence','fixtures',file))});
  const result={schema:'holiday-intelligence-replay-acceptance-v1',inputKind:'source-projection',catalog:summary,registryChecks:'passed',results};
  await mkdir(cache,{recursive:true});
  await writeFile(join(cache,'replay-acceptance.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}
const operations={contextFor:context,verifySuccess:verifyArchive,verifyFailure};
const args=process.argv.slice(2);
const ruleInputs=async()=>({rules:await json(join(root,'dataset','config','holiday-rules.json')),evidence:regs['official-evidence'],publication:await json(join(root,'dataset','config','official-publication.json'))});
if(args.length===1&&args[0]==='catalog'){registryChecks();console.log(JSON.stringify(summary,null,2));}
else if(args.length===1&&args[0]==='replay')await replay();
else if(['candidates','apply-candidate','rollback-candidate','candidate-acceptance'].includes(args[0])){
  // H2.7F: candidates are written under .cache/intelligence only; applying is
  // an explicit, reviewed command that runs every independent release gate.
  process.exitCode=await candidateCommand(args,{root,cache});
}
else if(['cohort-discover','cohort-acquire','cohort-report'].includes(args[0])){
  // H2.7G fixed cohort. Only cohort-acquire uses the network (isolated pilot
  // workflow, approved live profiles only); all outputs stay in .cache/intelligence.
  process.exitCode=await cohortCommand(args,{root,cache,catalog,config,contextFor:context});
}
else if(args[0]==='compare'){
  // Two-way layer comparison (H2.7D). Reads committed configuration and any
  // local capture pointers; writes only .cache/intelligence. Exit code 0 means
  // the report was produced, not that the layers agree.
  const opts={};
  for(let i=1;i<args.length;i+=2){assert.ok(['--as-of','--previous'].includes(args[i])&&args[i+1],'usage: compare [--as-of YYYY-MM-DD] [--previous REPORT] | candidates [--finding FP]... [--sync] [--key KEY --role ROLE] | apply-candidate ID --reviewed-by NAME --confirm SHA256 [--attest-source SOURCE] | rollback-candidate ID --confirm SHA256 | candidate-acceptance');opts[args[i]]=args[i+1];}
  const asOf=opts['--as-of']??new Date().toISOString().slice(0,10);
  const {rules,evidence,publication}=await ruleInputs();
  const captures=await readCaptureDirectory(cache,evidence);
  const previous=opts['--previous']?await json(opts['--previous']):null;
  const result=compareAll({evidence,regional:regs['regional-official-evidence'],publication,rules,candidates:config.candidates,regionalReviews:await json(join(root,'dataset','config','regional-reviews.json'))},{asOf,previous,captures});
  await mkdir(cache,{recursive:true});
  await writeFile(join(cache,'layer-comparison.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({schema:result.schema,asOf,summary:result.summary,totals:result.totals,reviewedConflicts:result.reviewedConflicts,volume:result.volume,sources:result.sources,unevaluable:result.unevaluable},null,2));
}
else if(args.length===1&&args[0]==='rules'){
  const {rules,evidence,publication}=await ruleInputs();
  const result=acceptRuleRegistry(rules,evidence,publication);
  await mkdir(cache,{recursive:true});
  await writeFile(join(cache,'rule-acceptance.json'),JSON.stringify(result,null,2)+'\n');
  const {reports,...summary}=result;
  console.log(JSON.stringify({...summary,scopesNotAccepted:reports.filter(r=>!r.accepted).map(r=>({scopeRef:r.scopeRef,counts:r.counts}))},null,2));
  if(!result.accepted)process.exitCode=1;
}else if((args.length===3&&args[0]==='rule-claims')||(args.length===2&&args[0]==='rule-digest')){
  const {rules,evidence}=await ruleInputs();
  const rs=rules.ruleSets.find(r=>r.id===args[1]);assert.ok(rs,'unknown rule set');
  // A digest is printed for deliberate re-review; it is never written back.
  if(args[0]==='rule-digest')console.log(ruleSetDigest(rs));
  else{validateRuleRegistry(rules,evidence);assert.match(args[2],/^\d{4}$/);console.log(JSON.stringify(evaluateRuleSet(rs,Number(args[2])),null,2));}
}
else if(args.length===3&&args[0]==='pilot-retention')console.log(JSON.stringify(pilotSourceRetention(context(args[1]),args[2]),null,2));
else if(args.length===2&&args[0]==='probe-xlsx'){
  const source=config.candidates.find(c=>c.id===args[1]);
  assert.ok(source,'unknown candidate');
  const result=await probeWorkbookCandidate(source);
  console.log(JSON.stringify(result,null,2));
  if(result.status!=='inspected')process.exitCode=1;
}else if(args.length===2&&args[0]==='audit-archive'){
  const result=await auditArchive(await archiveDirectory(args[1],root,{create:false}),operations);
  console.log(JSON.stringify(result,null,2));
  if(!result.ok)process.exitCode=1;
}else if((args.length===3&&args[0]==='backup-archive')||(args.length===4&&args[0]==='restore-archive')){
  const source=await archiveDirectory(args[1],root,{create:false}),target=await newArchiveTarget(args[2],root);
  console.log(JSON.stringify(await copyArchive(source,target,operations,{expectedManifest:args[0]==='restore-archive'?args[3]:null}),null,2));
}else if(args.length===2&&args[0]==='live'){
  const c=context(args[1]);assert.ok(liveFormat(c.profile),'live profile required');
  try{
    const result=await capture(c,cache,{kind:'live-http'});
    console.log(JSON.stringify(result.meta,null,2));
    console.log(JSON.stringify(await verifyLive(c,cache),null,2));
  }catch(error){
    if(error?.failureReceiptId)console.error(JSON.stringify({disposition:'unverified-failure',failureReceiptId:error.failureReceiptId}));
    if(error?.failureAuditUnavailable)console.error('Failure receipt could not be persisted');
    throw error;
  }
}else if(args.length===2&&args[0]==='verify-live')console.log(JSON.stringify(await verifyLive(context(args[1]),cache),null,2));
else if(args.length===3&&args[0]==='archive'){
  const c=context(args[1]);assert.ok(liveFormat(c.profile),'live profile required');
  console.log(JSON.stringify(await archiveCapture(c,cache,await archiveDirectory(args[2],root)),null,2));
}else if(args.length===4&&['archive-failure','verify-failure'].includes(args[0])){
  const c=context(args[1]);assert.ok(liveFormat(c.profile),'live profile required');
  const directory=await archiveDirectory(args[2],root);
  console.log(JSON.stringify(args[0]==='archive-failure'?await archiveFailure(c,cache,directory,args[3]):await verifyFailure(c,directory,args[3]),null,2));
}else if(args.length===4&&['verify-archive','replay-archive'].includes(args[0])){
  const c=context(args[1]);assert.ok(liveFormat(c.profile),'live profile required');
  console.log(JSON.stringify(await verifyArchive(c,await archiveDirectory(args[2],root),args[3],{replay:args[0]==='replay-archive'}),null,2));
}else throw Error('usage: node dataset/intelligence/run.mjs catalog | replay | pilot-retention PROFILE EXPECTED_MODE | live PROFILE | verify-live PROFILE | archive PROFILE ABSOLUTE_DIRECTORY | verify-archive PROFILE ABSOLUTE_DIRECTORY RECEIPT_SHA256 | replay-archive PROFILE ABSOLUTE_DIRECTORY RECEIPT_SHA256 | archive-failure PROFILE ABSOLUTE_DIRECTORY RECEIPT_SHA256 | verify-failure PROFILE ABSOLUTE_DIRECTORY RECEIPT_SHA256 | audit-archive ABSOLUTE_DIRECTORY | backup-archive SOURCE NEW_DESTINATION | restore-archive BACKUP NEW_DESTINATION MANIFEST_SHA256 | probe-xlsx CANDIDATE | rules | rule-claims RULE_SET YEAR | rule-digest RULE_SET | compare [--as-of YYYY-MM-DD] [--previous REPORT] | candidates [--finding FP]... [--sync] [--key KEY --role ROLE] | apply-candidate ID --reviewed-by NAME --confirm SHA256 [--attest-source SOURCE] | rollback-candidate ID --confirm SHA256 | candidate-acceptance | cohort-discover | cohort-acquire | cohort-report [--ledger FILE] [--build-log FILE] [--as-of YYYY-MM-DD]');
