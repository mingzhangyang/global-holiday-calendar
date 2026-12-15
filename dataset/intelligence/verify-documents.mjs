// Binary-document and evidence storage acceptance. Synthetic documents only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, readdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture, sha256, httpResponseError } from './collector.mjs';
import { parseBody, reconcile } from './pipeline.mjs';
import { readXlsx, readPdf } from './documents.mjs';
import { validateParser, validateCandidate } from './registry.mjs';
import { verifyLive } from './verification.mjs';
import { archiveDirectory, archiveCapture, verifyArchive, pilotArtifactMode } from './evidence-archive.mjs';
import { retryTransient, detectDrift } from './acquisition-policy.mjs';

const xlsx={kind:'xlsx-rows-v1',sheet:'Holidays',dateSystem:'1900',dateEncoding:'iso-date',header:['Name','Date','Note','Region'],nameColumn:0,dateColumn:1,notesColumn:2,scopeColumn:3,scopeValue:'GB/ENG'};
const exception='* Optional noon closing Thursday, December 24, 2026.';
const pdf={kind:'pdf-layout-v1',pageCount:1,page:1,requiredTokens:['Example Banking Schedule 2026','Authorized bank dates:'],startAfter:'Authorized bank dates:',endBefore:'* Optional',exceptionEndBefore:'Example Official',exceptionBlockSha256:sha256(Buffer.from(exception)),rowCount:1,maxContinuationLines:0,exceptions:[{id:'noon',name:'Noon closing',printedDate:'Thursday, December 24, 2026',anchor:'Thursday, December 24, 2026',kind:'part-day-conditional',note:'Optional noon closure only.'}]};
const fixture=(format,variant='valid')=>{
  const result=spawnSync('python3',['-I','-B',fileURLToPath(new URL('./document-fixtures.py',import.meta.url)),format,variant],{timeout:5000,maxBuffer:2_000_000});
  assert.equal(result.status,0,result.stderr?.toString());return result.stdout;
};
function context(format,retention='raw-permitted'){
  const parser=structuredClone(format==='xlsx'?xlsx:pdf);
  const scope={ref:'official-evidence:example-b3',path:'GB/ENG',country:'GB',year:2026,basis:'regional-bank'};
  const source={id:'example-'+format,url:'https://example.com/calendar.'+(format==='xlsx'?'xlsx':'pdf'),authority:'Example Office',document:'Synthetic test',format,path:scope.path,basis:scope.basis,years:[scope.year],status:'approved-for-acquisition',discovery:'Synthetic fixture',limitations:'Synthetic fixture only',review:{checkedOn:'2026-12-15',authorityEvidence:'https://example.com/authority',accessEvidence:'https://example.com/terms',robotsEvidence:'https://example.com/robots.txt',license:'Synthetic test',attribution:'Example Office',decision:'Test only',retention:{mode:retention,reason:'Synthetic test policy'}}};
  const profile={id:'example-'+format,sourceRef:'candidate:'+source.id,scopeRef:scope.ref,mode:'live-'+format,format,parser,limitations:'Synthetic fixture only'};
  validateCandidate(source);validateParser(parser,parser.kind);
  return {profile,source,scope,expected:{id:'example-b3',path:scope.path,year:scope.year,basis:scope.basis,events:[{key:'new-year',name:'New Year',date:'2026-01-01',aliases:['New Year'],role:'nominal'}]}};
}
async function setup(t){
  const root=await mkdtemp(join(tmpdir(),'holiday-b3-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const repo=join(root,'repo'),cache=join(repo,'cache'),store=join(root,'archive');
  await mkdir(repo);return {root,repo,cache,store};
}
test('XLSX text and both Excel serial systems produce civil dates',()=>{
  const a=readXlsx(fixture('xlsx'),xlsx,2026);
  assert.deepEqual(a,[{name:'New Year',date:'2026-01-01',note:'',locator:'xlsx:sheet:Holidays:row:2'}]);
  assert.equal(readXlsx(fixture('xlsx','serial'),{...xlsx,dateEncoding:'excel-serial'},2026)[0].date,'2026-01-01');
  assert.equal(readXlsx(fixture('xlsx','1904'),{...xlsx,dateEncoding:'excel-serial',dateSystem:'1904'},2026)[0].date,'2026-01-01');
});
test('XLSX follows the unique typed shared-string relationship rather than a stale conventional part',()=>{
  for(const v of ['shared-linked','shared-conflict'])assert.equal(readXlsx(fixture('xlsx',v),xlsx,2026)[0].date,'2026-01-02',v);
  for(const v of ['shared-unlinked','shared-duplicate','shared-traversal','shared-wrong-type'])assert.throws(()=>readXlsx(fixture('xlsx',v),xlsx,2026),v);
});
test('XLSX rejects formulas, hidden sheets, external links, XML entities, macro and ZIP abuse, invalid date and scope',()=>{
  for(const v of ['formula','hidden','external','entity','traversal','bomb','macro','scope','1904'])assert.throws(()=>readXlsx(fixture('xlsx',v),xlsx,2026),v);
  assert.throws(()=>readXlsx(fixture('xlsx','leap'),{...xlsx,dateEncoding:'excel-serial'},2026),/invalid Excel serial/);
  assert.throws(()=>readXlsx(Buffer.from('not ZIP'),xlsx,2026));
});
test('PDF actual byte extraction preserves page locator and isolates conditional exception',()=>{
  const c=context('pdf-text'),rows=parseBody(fixture('pdf'),c);
  assert.equal(rows.length,2);assert.equal(rows[0].date,'2026-01-01');assert.match(rows[0].locator,/^pdf:page:1:line:/);
  assert.equal(rows[1].kind,'part-day-conditional');assert.equal(rows[1].date,'2026-12-24');
  const report=reconcile(rows,c);assert.equal(report.counts.matched,1);assert.equal(report.counts.exceptions,1);
});
test('PDF rejects changed exception paragraph, weekday drift, image-only or malformed input',()=>{
  for(const v of ['changed','date','scanned'])assert.throws(()=>readPdf(fixture('pdf',v),pdf,2026),v);
  assert.throws(()=>readPdf(Buffer.from('%PDF-1.4\nbad'),pdf,2026));
});
for(const [format,ext] of [['xlsx','xlsx'],['pdf-text','pdf']]){
  test(format+' capture, raw archive receipt, deduplication, replay after cache removal and tamper detection',async t=>{
    const {repo,cache,store}=await setup(t),c=context(format),body=fixture(ext);
    await capture(c,cache,{kind:'live-http',requestJson:async()=>({status:200,body,etag:'"one"'})});
    const live=await verifyLive(c,cache);assert.equal(live.counts.matched,1);
    const directory=await archiveDirectory(store,repo);
    const first=await archiveCapture(c,cache,directory),second=await archiveCapture(c,cache,directory);
    assert.equal(first.receiptId,second.receiptId);assert.equal(first.rawStored,true);
    const verified=await verifyArchive(c,store,first.receiptId);
    assert.equal(pilotArtifactMode(first,verified,'raw'),'raw');
    assert.throws(()=>pilotArtifactMode(first,verified,'metadata-only'),/expectation/);
    assert.equal((await readdir(join(store,'objects'))).length,3);
    await rm(cache,{recursive:true,force:true});
    assert.equal((await verifyArchive(c,store,first.receiptId,{replay:true})).replayed,true);
    const restricted=structuredClone(c);restricted.source.review.retention.mode='metadata-only';
    await assert.rejects(verifyArchive(restricted,store,first.receiptId,{replay:true}),/retention/);
    const other=structuredClone(c);other.scope.path='GB/SCT';other.source.path='GB/SCT';
    await assert.rejects(verifyArchive(other,store,first.receiptId),/scope mismatch/);
    await writeFile(join(store,'objects',first.receipt.snapshotSha256),'tampered');
    await assert.rejects(verifyArchive(c,store,first.receiptId),/hash mismatch/);
  });
}
test('metadata-only archive retains no original body, report or configuration and cannot claim replay',async t=>{
  const {repo,cache,store}=await setup(t),c=context('pdf-text','metadata-only');
  await capture(c,cache,{kind:'live-http',requestJson:async()=>({status:200,body:fixture('pdf')})});
  await archiveDirectory(store,repo);
  const a=await archiveCapture(c,cache,store);assert.equal(a.rawStored,false);assert.equal(a.receipt.objects,null);
  assert.deepEqual(await readdir(join(store,'objects')),[]);
  const v=await verifyArchive(c,store,a.receiptId);assert.equal(v.rawIntegrity,false);assert.equal(v.replayed,false);
  assert.equal(pilotArtifactMode(a,v,'metadata-only'),'metadata-only');
  assert.throws(()=>pilotArtifactMode(a,v,'raw'),/expectation/);
  assert.throws(()=>pilotArtifactMode(a,{...v,rawIntegrity:true},'raw'),/retention/);
  assert.throws(()=>pilotArtifactMode(a,{...v,metadataIntegrity:false},'metadata-only'),/unverified/);
  await assert.rejects(verifyArchive(c,store,a.receiptId,{replay:true}),/not retained/);
});
test('archive root is private, outside repository and rejects symlink alias',async t=>{
  const {root,repo,store}=await setup(t);
  await assert.rejects(archiveDirectory(join(repo,'archive'),repo),/outside repository/);
  await mkdir(store,{mode:0o700});await symlink(store,join(root,'alias'));
  await assert.rejects(archiveDirectory(join(root,'alias'),repo),/aliased/);
  const publicDir=join(root,'public');await mkdir(publicDir,{mode:0o755});
  await assert.rejects(archiveDirectory(publicDir,repo),/private/);
});
test('retry only on explicitly allowed transient HTTP 5xx, never access denial or Retry-After',async()=>{
  let calls=0;const waits=[];
  const result=await retryTransient(async()=>{if(++calls<3)throw Object.assign(Error('temporary'),{httpStatus:503});return 'ok';},{maxRetries:2,delayMs:1000},{sleep:async ms=>waits.push(ms)});
  assert.deepEqual(result,{response:'ok',attempts:3});assert.deepEqual(waits,[1000,2000]);
  for(const error of [{httpStatus:429},{httpStatus:403},{httpStatus:302},{httpStatus:503,retryAfter:'60'},{code:'ENOTFOUND'}]){
    calls=0;await assert.rejects(retryTransient(async()=>{calls++;throw Object.assign(Error('blocked'),error);},{maxRetries:2,delayMs:1000},{sleep:async()=>{throw Error('must not wait');}}),/blocked/);assert.equal(calls,1);
  }
});
test('Retry-After presence vetoes retry even when its value cannot be retained',async()=>{
  for(const value of ['', 'malformed', 'x'.repeat(1025)]){
    const error=httpResponseError(503,{'retry-after':value});
    assert.equal(error.retryAfterPresent,true);
    if(value.length>1024)assert.equal(error.retryAfter,null);
    let calls=0;
    await assert.rejects(retryTransient(async()=>{calls++;throw error;},{maxRetries:2,delayMs:1000},{sleep:async()=>{throw Error('must not wait');}}),e=>e===error);
    assert.equal(calls,1);
  }
  const missing=httpResponseError(503,{});
  assert.equal(missing.retryAfterPresent,false);
  let calls=0;
  assert.equal((await retryTransient(async()=>{if(++calls===1)throw missing;return 'ok';},{maxRetries:1,delayMs:1000},{sleep:async()=>{}})).attempts,2);
});
test('drift thresholds apply only to comparable successful captures and exceptions remain review-required',()=>{
  const prior={sourceRows:20},base={sourceChanged:false,configChanged:false};
  assert.deepEqual(detectDrift(prior,{sourceRows:15,missing:1},base).flags,['row-count-drop','missing']);
  assert.deepEqual(detectDrift(prior,{sourceRows:26},base).flags,['row-count-growth']);
  assert.deepEqual(detectDrift(prior,{sourceRows:1},{sourceChanged:true,configChanged:false}).flags,['source-changed']);
  assert.equal(detectDrift(prior,{sourceRows:20,exceptions:1},base).status,'review-required');
});
