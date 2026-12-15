// Dependency-free integration suite; run with node --test (not Vitest).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture, downloadJson, publicIPv4, sha256, MAX_BYTES } from './collector.mjs';
import { parseInput, reconcile } from './pipeline.mjs';
import { assertPartitionDrift, verifyLive } from './verification.mjs';
import { validateCandidate, validateParser } from './registry.mjs';

const makeContext = () => ({
  profile:{id:'test-eng',sourceRef:'candidate:example',mode:'live-json',format:'json',parser:{kind:'json-rows-v1',rowsPath:['calendar','events'],nameField:'title',dateField:'date',notesField:'notes'}},
  scope:{ref:'official-evidence:example-scope',path:'GB/ENG',country:'GB',year:2026,basis:'regional-bank'},
  source:{url:'https://example.com/calendar.json',status:'approved-for-acquisition',format:'json',review:{decision:'test only'}},
  expected:{id:'example-scope',path:'GB/ENG',year:2026,basis:'regional-bank',events:[{key:'new-year',name:"New Year's Day",date:'2026-01-01',aliases:["New Year's Day"],role:'nominal'}]}
});
const row = {title:'New Year’s Day',date:'2026-01-01',notes:''};
const bytes = (rows=[row]) => Buffer.from(JSON.stringify({calendar:{events:rows}}));
const ok = (body=bytes(),etag='"v1"') => ({status:200,body,etag,lastModified:'Mon, 01 Dec 2025 00:00:00 GMT'});
const at = value => () => value;
async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'holiday-intelligence-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const context=makeContext();
  const dir=join(root,'live-http',context.profile.id);
  const run=(requestJson,now=at('2026-12-14T12:00:00.000Z'))=>capture(context,root,{kind:'live-http',requestJson,now});
  const last=()=>readFile(join(dir,'last.json'),'utf8');
  return {root,context,dir,run,last};
}

test('capture stores byte-exact body and deterministic report; 304 reuses previous snapshot',async t=>{
  const {dir,run}=await setup(t);
  const first=await run(async(_,previous)=>{assert.equal(previous,null);return ok();});
  assert.equal(first.meta.changed,null);
  assert.equal(first.meta.sha256,sha256(bytes()));
  assert.deepEqual(await readFile(join(dir,'raw',first.meta.sha256+'.bin')),bytes());
  assert.equal(sha256(await readFile(join(dir,'reports',first.meta.reportSha256+'.json'))),first.meta.reportSha256);
  assert.equal(first.report.counts.matched,1);
  assert.equal(first.report.disposition,'diagnostic-only');
  const second=await run(async(_,previous)=>{assert.equal(previous.etag,'"v1"');assert.deepEqual(previous.body,bytes());return {status:304};},at('2026-12-14T12:01:00.000Z'));
  assert.equal(second.meta.changed,false);assert.equal(second.meta.notModified,true);
  assert.equal(second.meta.lastContentChangeAt,first.meta.checkedAt);
  assert.equal(second.meta.reportSha256,first.meta.reportSha256);
  assert.deepEqual(second.report,first.report);
  assert.equal((await readdir(join(dir,'raw'))).length,1);
});

test('changed body creates a new archive; both-direction differences are retained',async t=>{
  const {dir,run}=await setup(t);
  const first=await run(async()=>ok());
  const second=await run(async()=>ok(bytes([{...row,title:'Different holiday'}]),'"v2"'),at('2026-12-14T12:02:00.000Z'));
  assert.equal(second.meta.changed,true);assert.equal(second.meta.lastContentChangeAt,second.meta.checkedAt);
  assert.notEqual(second.meta.sha256,first.meta.sha256);
  assert.equal(second.report.counts.missing,1);assert.equal(second.report.counts.extra,1);
  assert.equal(second.report.counts.matched,0);assert.equal((await readdir(join(dir,'raw'))).length,2);
});

test('network, 429, malformed JSON, invalid UTF-8 and oversized responses preserve last successful pointer',async t=>{
  const {dir,run,last}=await setup(t);await run(async()=>ok());const before=await last();
  for(const request of [async()=>{throw Error('DNS failed');},async()=>({status:429}),async()=>ok(Buffer.from('{broken')),async()=>ok(Buffer.from([0xff,0xfe])),async()=>ok(Buffer.alloc(MAX_BYTES+1))]){
    await assert.rejects(run(request));assert.equal(await last(),before);
  }
  assert.equal((await readdir(dir)).includes('lock'),false);
  await run(async()=>ok());assert.equal(JSON.parse(await last()).verification,'diagnostic-only');
});

test('unsolicited 304 and unapproved live acquisition fail closed',async t=>{
  const {root,context,run}=await setup(t);
  await assert.rejects(run(async()=>({status:304})),/unexpected 304/);
  let called=false;
  context.source.status='pending';
  await assert.rejects(capture(context,root,{kind:'live-http',requestJson:async()=>{called=true;return ok();}}),/not approved/);
  assert.equal(called,false);
});

test('parser configuration change forces unconditional acquisition and a new report fingerprint',async t=>{
  const {run,context}=await setup(t);const first=await run(async()=>ok());
  context.expected.events[0].aliases.push('Another reviewed alias');
  const second=await run(async(_,previous)=>{assert.equal(previous,null);return ok();});
  assert.equal(second.meta.sha256,first.meta.sha256);assert.equal(second.meta.changed,false);
  assert.notEqual(second.meta.configSha256,first.meta.configSha256);assert.notEqual(second.meta.reportSha256,first.meta.reportSha256);
});

test('projection and live caches are distinct; projection can never satisfy live conditional request',async t=>{
  const {root,context,run}=await setup(t);
  const projection=await capture(context,root,{kind:'source-projection',body:bytes()});
  const live=await run(async(_,previous)=>{assert.equal(previous,null);return ok();});
  assert.equal(projection.meta.sha256,live.meta.sha256);assert.notEqual(projection.meta.reportSha256,live.meta.reportSha256);
  assert.equal(projection.report.inputKind,'source-projection');assert.equal(live.report.inputKind,'live-http');
});

test('corrupt cached snapshot is detected before a network request',async t=>{
  const {dir,run,last}=await setup(t);const first=await run(async()=>ok());const before=await last();
  await writeFile(join(dir,'raw',first.meta.sha256+'.bin'),'tampered');let called=false;
  await assert.rejects(run(async()=>{called=true;return ok();}),/integrity failure/);assert.equal(called,false);assert.equal(await last(),before);
});

test('parallel writers for the same profile cannot both update the pointer',async t=>{
  const {run}=await setup(t);let release,entered;
  const gate=new Promise(r=>{release=r;});const started=new Promise(r=>{entered=r;});
  const first=run(async()=>{entered();await gate;return ok();});await started;
  try{await assert.rejects(run(async()=>ok()),{code:'EEXIST'});}finally{release();await first;}
});

test('invalid URL and nonpublic IPs are rejected before connecting',async()=>{
  for(const ip of ['127.0.0.1','10.0.0.1','172.16.1.1','192.168.1.1','169.254.169.254','100.64.0.1','192.0.2.1','198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255','::1','::ffff:127.0.0.1'])assert.equal(publicIPv4(ip),false,ip);
  assert.equal(publicIPv4('8.8.8.8'),true);
  for(const url of ['http://example.com/','https://127.0.0.1/','https://user@example.com/','https://example.com:8443/','https://example.com/#fragment']){
    const c=makeContext();c.source.url=url;await assert.rejects(downloadJson(c),/unsafe acquisition URL/);
  }
});

test('invalid dates, source shape, injected tags and cross-scope rows fail closed; duplicates stay ambiguous',()=>{
  const c=makeContext();
  for(const input of [bytes([{...row,date:'2026-02-30'}]),bytes([{...row,title:'<script>'}]),bytes([{...row,date:'2027-01-01'}]),Buffer.from('{"calendar":{}}')])assert.throws(()=>parseInput(input.toString(),c));
  const rows=parseInput(bytes([row,row]).toString(),c);const report=reconcile(rows,c);
  assert.equal(report.counts.ambiguous,2);assert.equal(report.counts.matched,0);
  assert.throws(()=>reconcile(rows.map(r=>({...r,path:'GB/SCT'})),c),/mixed-scope/);
});

// Reviewed, non-GOV.UK synthetic source: the full registry contract is exercised.
function reviewed(c){
  Object.assign(c.source,{id:'example',authority:'Example Public Calendar Office',document:'Example holiday feed',path:c.scope.path,basis:c.scope.basis,years:[c.scope.year],discovery:'Synthetic test source',limitations:'Test only',review:{checkedOn:'2026-12-14',authorityEvidence:'https://example.com/authority',accessEvidence:'https://example.com/terms',robotsEvidence:'https://example.com/robots.txt',license:'CC BY 4.0',attribution:'Example Public Calendar Office (CC BY 4.0)',decision:'Synthetic approval for tests only'}});
  validateCandidate(c.source);
}

test('reviewed URL migration is unconditional, fails closed, preserves archives and resets same-source change baseline',async t=>{
  const {root,context,dir,run,last}=await setup(t);reviewed(context);
  const first=await run(async()=>ok());const before=await last();
  const projection=await capture(context,root,{kind:'source-projection',body:bytes()});
  context.source.url='https://example.org/calendar.json';validateCandidate(context.source);
  await assert.rejects(run(async(_,previous)=>{assert.equal(previous,null);throw Error('network failed');}),/network failed/);
  assert.equal(await last(),before);
  await assert.rejects(run(async(_,previous)=>{assert.equal(previous,null);return {status:304};}),/unexpected 304/);
  assert.equal(await last(),before);
  const second=await run(async(_,previous)=>{assert.equal(previous,null);return ok(bytes(),'"v2"');},at('2026-12-14T12:03:00.000Z'));
  assert.equal(second.meta.sourceChanged,true);assert.equal(second.meta.configChanged,true);assert.equal(second.meta.changed,null);
  assert.equal(second.meta.lastContentChangeAt,second.meta.checkedAt);assert.equal(second.meta.sha256,first.meta.sha256);
  assert.notEqual(second.meta.reportSha256,first.meta.reportSha256);
  assert.equal(sha256(await readFile(join(dir,'reports',first.meta.reportSha256+'.json'))),first.meta.reportSha256);
  assert.deepEqual(await readFile(join(dir,'raw',first.meta.sha256+'.bin')),bytes());
  const replay=await capture(context,root,{kind:'source-projection',body:bytes()});
  assert.equal(replay.meta.sourceChanged,true);assert.equal(replay.meta.changed,null);assert.notEqual(replay.meta.reportSha256,projection.meta.reportSha256);
  const third=await run(async(_,previous)=>{assert.equal(previous.etag,'"v2"');assert.equal(previous.sourceUrl,context.source.url);return {status:304};});
  assert.equal(third.meta.sourceChanged,false);assert.equal(third.meta.changed,false);
});

test('endpoint migration still validates the old archive before requesting new bytes',async t=>{
  const {context,dir,run}=await setup(t);reviewed(context);const first=await run(async()=>ok());
  context.source.url='https://example.org/calendar.json';
  await writeFile(join(dir,'reports',first.meta.reportSha256+'.json'),'tampered');let called=false;
  await assert.rejects(run(async()=>{called=true;return ok();}),/integrity failure/);assert.equal(called,false);
});

test('live verification accepts every supported JSON path depth, including root arrays; nested partition drift is rejected',async t=>{
  const {root,context,run}=await setup(t);reviewed(context);
  for(let depth=0;depth<=8;depth++){
    const p=context.profile.parser;
    p.rowsPath=Array.from({length:depth},(_,i)=>'level'+i);
    if(depth>=2){p.partitionField='division';p.partitionValue='incorrect-partition';}
    else{delete p.partitionField;delete p.partitionValue;}
    validateParser(p,'json-rows-v1');
    let data=[{...row,notes:'  two   spaces  '},{...row,date:'2027-01-01'}];
    for(let i=depth-1;i>=0;i--)data={...(i===depth-1&&p.partitionField?{[p.partitionField]:p.partitionValue}:{}),[p.rowsPath[i]]:data};
    const body=Buffer.from(JSON.stringify(data));
    await run(async(_,previous)=>{assert.equal(previous,null);return ok(body);});
    const result=await verifyLive(context,root);
    assert.equal(result.partitionRows,2);assert.equal(result.selectedRows,1);assert.equal(result.counts.matched,1);
    assertPartitionDrift(body.toString('utf8'),context);
  }
});

test('verification rejects obsolete review and profile limitations until recaptured; source attribution is exact',async t=>{
  const {root,context,dir,run,last}=await setup(t);reviewed(context);
  const first=await run(async()=>ok());const before=await last();
  const acceptance=await verifyLive(context,root);
  assert.equal(acceptance.authority,context.source.authority);assert.equal(acceptance.document,context.source.document);
  assert.equal(acceptance.sourceUrl,context.source.url);assert.equal(acceptance.license,context.source.review.license);
  assert.equal(acceptance.attribution,context.source.review.attribution);assert.equal(acceptance.configSha256,first.meta.configSha256);
  const originalAcceptance=await readFile(join(dir,'verification.json'),'utf8');
  for(const change of [()=>{context.source.review.license='CC0 1.0';context.source.review.attribution='No attribution required under reviewed terms';},()=>{context.source.review.decision='Revised review decision';},()=>{context.profile.limitations='Revised profile limitations';}]){
    change();const previous=await last();
    await assert.rejects(verifyLive(context,root),/reviewed configuration changed; recapture required/);
    assert.equal(await last(),previous);
    const second=await run(async(_,prior)=>{assert.equal(prior,null);return ok();});
    assert.equal((await verifyLive(context,root)).configSha256,second.meta.configSha256);
  }
  assert.notEqual(await last(),before);assert.notEqual(await readFile(join(dir,'verification.json'),'utf8'),originalAcceptance);
  assert.equal(sha256(await readFile(join(dir,'reports',first.meta.reportSha256+'.json'))),first.meta.reportSha256);
  const missing=structuredClone(context.source);delete missing.review.attribution;assert.throws(()=>validateCandidate(missing),/missing explicit acquisition review/);
});
