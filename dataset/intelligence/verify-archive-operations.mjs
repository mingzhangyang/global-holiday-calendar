import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm, symlink, chmod, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { capture, sha256 } from './collector.mjs';
import { archiveDirectory, archiveCapture, archiveFailure, verifyArchive, verifyFailure } from './evidence-archive.mjs';
import { archiveQuota, auditArchive, copyArchive, newArchiveTarget, withArchiveLock } from './archive-operations.mjs';
import { inspectXlsx, readXlsx } from './documents.mjs';
import { probeWorkbookCandidate } from './xlsx-probe.mjs';
import { validateCandidate, validateRegistry } from './registry.mjs';

function context(id='example',retention='raw-permitted'){
  const scope={ref:'official-evidence:example',path:'GB/ENG',country:'GB',year:2026,basis:'regional-bank',status:'reviewed',sourceRefs:[]};
  const source={id,url:'https://example.com/'+id+'.json',authority:'Example Office',document:'Synthetic test',format:'json',path:scope.path,basis:scope.basis,years:[2026],status:'approved-for-acquisition',discovery:'Synthetic test',limitations:'Test only',review:{checkedOn:'2026-12-15',authorityEvidence:'https://example.com/authority',accessEvidence:'https://example.com/terms',robotsEvidence:'https://example.com/robots.txt',license:'Synthetic data',attribution:'Example',decision:'Test only',retention:{mode:retention,reason:'Test only'}}};
  return {source,scope,profile:{id,sourceRef:'candidate:'+id,scopeRef:scope.ref,mode:'live-json',format:'json',parser:{kind:'json-rows-v1',rowsPath:['events'],nameField:'name',dateField:'date',notesField:'notes'},limitations:'Test only'},expected:{id:'example',path:scope.path,year:2026,basis:scope.basis,events:[{key:'new-year',name:'New Year',date:'2026-01-01',aliases:['New Year'],role:'nominal'}]}};
}
const body=Buffer.from(JSON.stringify({events:[{name:'New Year',date:'2026-01-01',notes:''}]}));
async function setup(t){
  const root=await mkdtemp(join(tmpdir(),'holiday-ops-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const repo=join(root,'repo'),cache=join(repo,'cache'),store=join(root,'store');
  await mkdir(repo);await archiveDirectory(store,repo);
  const raw=context(),restricted=context('restricted','metadata-only');
  const contexts=new Map([[raw.profile.id,raw],[restricted.profile.id,restricted]]);
  const options={contextFor:id=>contexts.get(id),verifySuccess:verifyArchive,verifyFailure};
  return {root,repo,cache,store,raw,restricted,options};
}
async function acquire(c,cache,now='2026-12-15T00:00:00.000Z'){
  return capture(c,cache,{kind:'live-http',now:()=>now,requestJson:async()=>({status:200,body,etag:'"x"'})});
}
async function populate(t){
  const s=await setup(t);
  await acquire(s.raw,s.cache);const rawReceipt=await archiveCapture(s.raw,s.cache,s.store);
  await acquire(s.restricted,s.cache);const restrictedReceipt=await archiveCapture(s.restricted,s.cache,s.store);
  let failureId;
  await assert.rejects(capture(s.restricted,s.cache,{kind:'live-http',requestJson:async()=>{throw Object.assign(Error('private text'),{httpStatus:503});}}),e=>{failureId=e.failureReceiptId;return /^[a-f0-9]{64}$/.test(failureId);});
  await archiveFailure(s.restricted,s.cache,s.store,failureId);
  return {...s,rawReceipt,restrictedReceipt,failureId};
}
test('capacity preflight is deduplicated and rejects entire addition before writing evidence',async t=>{
  const {raw,cache,store,options}=await setup(t);
  await acquire(raw,cache);
  await assert.rejects(archiveCapture(raw,cache,store,{quota:{maxBytes:1,maxFiles:50}}),/capacity/);
  assert.deepEqual(await readdir(join(store,'objects')),[]);
  assert.deepEqual(await readdir(join(store,'receipts')),[]);
  const first=await archiveCapture(raw,cache,store);
  const size=await auditArchive(store,options);
  assert.ok(size.ok);assert.equal(size.totalFiles,4);
  const second=await archiveCapture(raw,cache,store,{quota:{maxBytes:size.totalBytes,maxFiles:4}});
  assert.equal(first.receiptId,second.receiptId);
  await acquire(raw,cache,'2026-12-15T00:01:00.000Z');
  await assert.rejects(archiveCapture(raw,cache,store,{quota:{maxBytes:size.totalBytes,maxFiles:4}}),/capacity/);
  assert.equal((await auditArchive(store,options)).manifestSha256,size.manifestSha256);
  assert.throws(()=>archiveQuota('NaN'),/quota/);
});
test('archive audit counts each evidence class; verified backup and restore replay without original cache',async t=>{
  const s=await populate(t),before=await auditArchive(s.store,s.options);
  assert.ok(before.ok);assert.equal(before.rawReceipts,1);assert.equal(before.metadataReceipts,1);assert.equal(before.failureReceipts,1);assert.equal(before.rawObjects,3);assert.equal(before.totalFiles,6);
  const backup=await newArchiveTarget(join(s.root,'backup'),s.repo);
  const result=await copyArchive(s.store,backup,s.options);
  assert.equal(result.manifestSha256,before.manifestSha256);
  const restored=await newArchiveTarget(join(s.root,'restored'),s.repo);
  await assert.rejects(copyArchive(backup,restored,s.options,{expectedManifest:'0'.repeat(64)}),/manifest mismatch/);
  await assert.rejects(lstat(restored),{code:'ENOENT'});
  await copyArchive(backup,restored,s.options,{expectedManifest:result.manifestSha256});
  await rm(s.cache,{recursive:true,force:true});
  await rm(s.store,{recursive:true,force:true});
  assert.equal((await auditArchive(restored,s.options)).manifestSha256,before.manifestSha256);
  assert.equal((await verifyArchive(s.raw,restored,s.rawReceipt.receiptId,{replay:true})).replayed,true);
  assert.equal((await verifyArchive(s.restricted,restored,s.restrictedReceipt.receiptId)).rawIntegrity,false);
  assert.equal((await verifyFailure(s.restricted,restored,s.failureId)).rawIntegrity,false);
  await assert.rejects(newArchiveTarget(backup,s.repo),/already exists/);
});
test('audit rejects corruption, orphan objects, missing current permission and unsafe paths',async t=>{
  const s=await populate(t),entry=join(s.store,'objects',s.rawReceipt.receipt.snapshotSha256);
  const original=await readFile(entry);
  await writeFile(entry,Buffer.from('tampered'));
  let a=await auditArchive(s.store,s.options);assert.equal(a.ok,false);assert.ok(a.issues.some(i=>i.code==='object-integrity-failed'));
  await assert.rejects(copyArchive(s.store,join(s.root,'bad-backup'),s.options),/audit failed/);
  await writeFile(entry,original);
  const orphan=Buffer.from('orphan');
  await writeFile(join(s.store,'objects',sha256(orphan)),orphan,{mode:0o600});
  a=await auditArchive(s.store,s.options);assert.ok(a.issues.some(i=>i.code==='unreferenced-or-unverifiable-object'));
  await rm(join(s.store,'objects',sha256(orphan)));
  s.raw.source.review.retention.mode='metadata-only';
  assert.equal((await auditArchive(s.store,s.options)).ok,false);
  s.raw.source.review.retention.mode='raw-permitted';
  const alias=join(s.root,'alias');await symlink(s.root,alias);
  await assert.rejects(newArchiveTarget(join(alias,'copy'),s.repo),/noncanonical/);
  await assert.rejects(newArchiveTarget(join(s.repo,'copy'),s.repo),/outside repository/);
  await chmod(entry,0o644);await assert.rejects(auditArchive(s.store,s.options),/invalid private archive file/);
});
test('one maintenance lock serializes writers and operators and is released on failure',async t=>{
  const s=await setup(t);await acquire(s.raw,s.cache);
  await withArchiveLock(s.store,async()=>{
    await assert.rejects(archiveCapture(s.raw,s.cache,s.store),{code:'EEXIST'});
    await assert.rejects(auditArchive(s.store,s.options),{code:'EEXIST'});
  });
  await assert.rejects(withArchiveLock(s.store,async()=>{throw Error('test failure');}),/test failure/);
  assert.ok((await archiveCapture(s.raw,s.cache,s.store)).receiptId);
});
const fixture=variant=>{
  const result=spawnSync('python3',['-I','-B',fileURLToPath(new URL('./document-fixtures.py',import.meta.url)),'xlsx',variant],{timeout:5000,maxBuffer:2_000_000});
  assert.equal(result.status,0);return result.stdout;
};
function candidate(){
  const c=context().source;
  Object.assign(c,{id:'xlsx-probe',url:'https://example.com/workbook.xlsx',format:'xlsx',review:{...c.review,inspectionOnly:true,retention:{mode:'metadata-only',reason:'Structure only'}}});
  return c;
}
test('XLSX inspection reads real binary structure without exposing cell contents or executing formulas',()=>{
  const clean=inspectXlsx(fixture('serial'));
  assert.equal(clean.dateSystem,'1900');assert.equal(clean.sheets.length,1);assert.equal(clean.sheets[0].rows,2);assert.equal(clean.sheets[0].formulaCells,0);
  assert.equal(inspectXlsx(fixture('formula')).sheets[0].formulaCells,1);
  assert.equal(inspectXlsx(fixture('hidden')).sheets[0].state,'hidden');
  assert.throws(()=>inspectXlsx(fixture('external')));
  assert.ok(!JSON.stringify(clean).includes('New Year'));assert.ok(!JSON.stringify(clean).includes('Holidays'));
  assert.throws(()=>readXlsx(fixture('formula'),{sheet:'Holidays',dateSystem:'1900',dateEncoding:'excel-serial',header:['Name','Date','Note','Region'],nameColumn:0,dateColumn:1,notesColumn:2,scopeColumn:3,scopeValue:'GB/ENG'},2026));
});
test('candidate probe is metadata-only; blocked/malformed response stays held and profile cannot be created',async t=>{
  const c=candidate(),bytes=fixture('serial');
  validateCandidate(c);
  const success=await probeWorkbookCandidate(c,{acquire:async()=>({status:200,body:bytes})});
  assert.equal(success.status,'inspected');assert.equal(success.snapshotSha256,sha256(bytes));assert.equal(success.disposition,'structure-only');
  const bad=await probeWorkbookCandidate(c,{acquire:async()=>({status:200,body:Buffer.from('not ZIP')})});
  assert.equal(bad.status,'held');assert.equal(bad.reason,'unsupported-or-invalid-workbook');
  const denied=await probeWorkbookCandidate(c,{acquire:async()=>{throw Object.assign(Error('private'),{acquisitionStage:'robots',httpStatus:200,robotsPolicy:{decision:'denied',sha256:'a'.repeat(64)}});}});
  assert.equal(denied.status,'held');assert.equal(denied.robotsPolicy.decision,'denied');assert.equal(denied.bytes,null);
  const wrong=structuredClone(c);delete wrong.review.inspectionOnly;await assert.rejects(probeWorkbookCandidate(wrong),/inspection approval/);
  const cx=context();cx.source=c;cx.profile={...cx.profile,sourceRef:'candidate:'+c.id,mode:'live-xlsx',format:'xlsx'};
  assert.throws(()=>validateRegistry({schema:'holiday-intelligence-sources-v1',candidates:[c],profiles:[cx.profile]},{sources:[],scopes:[cx.scope]}),/inspection-only/);
  const s=await setup(t);await assert.rejects(capture(cx,s.cache,{kind:'live-http',requestJson:async()=>{throw Error('must not acquire');}}),/inspection-only/);
});
