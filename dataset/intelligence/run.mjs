// Explicit governance CLI. No writes to public/data or any release registry.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildCatalog, validateRegistry, resolveProfile, registerCandidate, discoverForScope } from './registry.mjs';
import { capture, sha256 } from './collector.mjs';
import { parseInput, reconcile } from './pipeline.mjs';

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
  pending.candidates[0].status='pending';delete pending.candidates[0].review;
  assert.throws(()=>validateRegistry(pending,catalog));
  const wrong=structuredClone(config);
  wrong.profiles.find(p=>p.id==='md-2026-employee').scopeRef='official-evidence:us-2026-de-state-employee';
  assert.throws(()=>validateRegistry(wrong,catalog));
  const {status,review,...lead}=config.candidates[0];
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
  assert.equal(manifest.schema,'holiday-intelligence-replay-v1');
  assert.equal(new Set(manifest.fixtures.map(f=>f.profile)).size,manifest.fixtures.length);
  assert.equal(manifest.fixtures.length,config.profiles.length);
  const expected={'md-2026-employee':[13,12,1,1,0,0],'de-2026-employee':[13,12,0,0,0,1],'gb-2026-eng-bank':[8,8,0,0,0,0]};
  const results=[];
  for(const f of manifest.fixtures){
    assert.match(f.file,/^[a-z0-9-]+\.(tsv|json)$/);
    const c=context(f.profile);assert.equal(c.source.url,f.url);
    const body=await readFile(join(root,'dataset','intelligence','fixtures',f.file));
    const first=await capture(c,cache,{kind:'source-projection',body});
    const second=await capture(c,cache,{kind:'source-projection',body});
    const {sourceRows,matched,missing,extra,ambiguous,exceptions}=first.report.counts;
    assert.deepEqual([sourceRows,matched,missing,extra,ambiguous,exceptions],expected[f.profile]);
    assert.equal(second.meta.changed,false);assert.equal(first.meta.reportSha256,second.meta.reportSha256);
    assert.equal(first.meta.sha256,sha256(body));assert.deepEqual(first.report,second.report);
    assert.equal(first.report.disposition,'diagnostic-only');
    if(c.profile.parser.partitionField){
      const broken=JSON.parse(body.toString('utf8'));
      broken[c.profile.parser.rowsPath[0]][c.profile.parser.partitionField]='incorrect-partition';
      assert.throws(()=>parseInput(JSON.stringify(broken),c),/partition identity drift/);
    }
    results.push({id:f.profile,counts:first.report.counts,snapshotSha256:first.meta.sha256,reportSha256:first.meta.reportSha256,replayIdentical:true});
  }
  const result={schema:'holiday-intelligence-replay-acceptance-v1',inputKind:'source-projection',catalog:summary,registryChecks:'passed',results};
  await mkdir(cache,{recursive:true});
  await writeFile(join(cache,'replay-acceptance.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}
async function verifyLive(id){
  const c=context(id);assert.equal(c.profile.mode,'live-json');
  const dir=join(cache,'live-http',id);
  const meta=await json(join(dir,'last.json'));
  assert.equal(meta.inputKind,'live-http');assert.equal(meta.profileId,id);assert.equal(meta.sourceUrl,c.source.url);
  assert.match(meta.sha256,/^[a-f0-9]{64}$/);assert.match(meta.reportSha256,/^[a-f0-9]{64}$/);
  const body=await readFile(join(dir,'raw',meta.sha256+'.bin'));
  const reportBytes=await readFile(join(dir,'reports',meta.reportSha256+'.json'));
  assert.equal(body.length,meta.bytes);assert.equal(sha256(body),meta.sha256);assert.equal(sha256(reportBytes),meta.reportSha256);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(body);
  const stored=JSON.parse(reportBytes.toString('utf8'));
  const {inputKind,sourceUrl,snapshotSha256,configSha256,parserVersion,...storedReport}=stored;
  assert.equal(inputKind,'live-http');assert.equal(sourceUrl,c.source.url);assert.equal(snapshotSha256,meta.sha256);
  assert.equal(configSha256,meta.configSha256);assert.equal(parserVersion,'1');
  assert.deepEqual(storedReport,reconcile(parseInput(text,c),c));
  // Independently traverse the selected partition and compare original fields.
  const p=c.profile.parser;
  let partition=JSON.parse(text);
  for(const k of p.rowsPath.slice(0,-1)){assert.ok(Object.hasOwn(partition,k));partition=partition[k];}
  if(p.partitionField)assert.equal(partition[p.partitionField],p.partitionValue);
  const items=partition[p.rowsPath.at(-1)];assert.ok(Array.isArray(items));
  const selected=items.filter(e=>e[p.dateField].startsWith(String(c.scope.year)+'-'));
  const normalized=parseInput(text,c);
  assert.deepEqual(normalized.map(e=>[e.date,e.sourceName,e.note]),selected.map(e=>[e[p.dateField],e[p.nameField].trim(),e[p.notesField].trim()]));
  const result={schema:'holiday-intelligence-live-acceptance-v1',profileId:id,sourceUrl:c.source.url,inputKind:'live-http',checkedAt:meta.checkedAt,bytes:body.length,snapshotSha256:meta.sha256,reportSha256:meta.reportSha256,etag:meta.etag,lastModified:meta.lastModified,notModified:meta.notModified,partitionRows:items.length,selectedRows:selected.length,counts:stored.counts,independentBodyHash:true,independentPartitionCheck:true,offlineReplayIdentical:true,disposition:'diagnostic-only',attribution:'Contains public sector information licensed under the Open Government Licence v3.0 (GOV.UK Bank Holidays API).'};
  await writeFile(join(dir,'verification.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='catalog'){registryChecks();console.log(JSON.stringify(summary,null,2));}
else if(args.length===1&&args[0]==='replay')await replay();
else if(args.length===2&&args[0]==='live'){
  const c=context(args[1]);assert.equal(c.profile.mode,'live-json');
  const result=await capture(c,cache,{kind:'live-http'});
  console.log(JSON.stringify(result.meta,null,2));
  await verifyLive(args[1]);
}else if(args.length===2&&args[0]==='verify-live')await verifyLive(args[1]);
else throw Error('usage: node dataset/intelligence/run.mjs catalog | replay | live PROFILE | verify-live PROFILE');
