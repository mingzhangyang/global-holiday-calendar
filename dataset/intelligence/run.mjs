// Explicit governance CLI. No writes to public/data or any release registry.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildCatalog, validateRegistry, resolveProfile, registerCandidate, discoverForScope, liveFormat } from './registry.mjs';
import { capture, sha256 } from './collector.mjs';
import { assertPartitionDrift, verifyLive } from './verification.mjs';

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
  assert.equal(manifest.schema,'holiday-intelligence-replay-v1');
  assert.equal(new Set(manifest.fixtures.map(f=>f.profile)).size,manifest.fixtures.length);
  assert.ok(config.profiles.filter(p=>p.mode==='replay-only').every(p=>manifest.fixtures.some(f=>f.profile===p.id)));
  assert.ok(manifest.fixtures.some(f=>f.profile==='gb-2026-eng-bank'));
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
    assertPartitionDrift(body.toString('utf8'),c);
    results.push({id:f.profile,counts:first.report.counts,snapshotSha256:first.meta.sha256,reportSha256:first.meta.reportSha256,replayIdentical:true});
  }
  const result={schema:'holiday-intelligence-replay-acceptance-v1',inputKind:'source-projection',catalog:summary,registryChecks:'passed',results};
  await mkdir(cache,{recursive:true});
  await writeFile(join(cache,'replay-acceptance.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='catalog'){registryChecks();console.log(JSON.stringify(summary,null,2));}
else if(args.length===1&&args[0]==='replay')await replay();
else if(args.length===2&&args[0]==='live'){
  const c=context(args[1]);assert.ok(liveFormat(c.profile),'live profile required');
  const result=await capture(c,cache,{kind:'live-http'});
  console.log(JSON.stringify(result.meta,null,2));
  console.log(JSON.stringify(await verifyLive(c,cache),null,2));
}else if(args.length===2&&args[0]==='verify-live')console.log(JSON.stringify(await verifyLive(context(args[1]),cache),null,2));
else throw Error('usage: node dataset/intelligence/run.mjs catalog | replay | live PROFILE | verify-live PROFILE');
