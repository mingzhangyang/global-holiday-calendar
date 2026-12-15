import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture, downloadJson, sha256 } from './collector.mjs';
import { parseBody, reconcile } from './pipeline.mjs';
import { validateParser, validateCandidate, validateRegistry } from './registry.mjs';
import { archiveDirectory, archiveFailure, verifyFailure, verifyArchive } from './evidence-archive.mjs';
import { retryTransient } from './acquisition-policy.mjs';
import { validateFailureReceipt } from './failure-receipt.mjs';

const csvParser={kind:'csv-rows-v1',scopeMode:'reviewed-endpoint',endpoint:'https://example.com/holidays.csv',scopeValue:'JP',header:['国民の祝日・休日月日','国民の祝日・休日名称'],nameColumn:1,dateColumn:0,encoding:'shift_jis',dateEncoding:'yyyy/M/d'};
const icsParser={kind:'ics-events-v1',identityMode:'uid-namespace',endpoint:'https://example.com/calendar.ics',prodId:'-//Example//Calendar//EN',uidPrefix:'ca6af7456b0088abad9a69f9f620f5ac-',uidSuffix:'@example.com'};
const csv=Buffer.from('8d9196af82cc8f6a93fa81458b7893fa8c8e93fa2c8d9196af82cc8f6a93fa81458b7893fa96bc8fcc0d0a323032362f312f312c8cb393fa0d0a323032362f352f362c8b7893fa0d0a323032372f312f312c8cb393fa0d0a','hex');
const ics=['BEGIN:VCALENDAR','VERSION:2.0','METHOD:PUBLISH','PRODID:'+icsParser.prodId,'CALSCALE:GREGORIAN','BEGIN:VEVENT','DTEND;VALUE=DATE:20260102','DTSTART;VALUE=DATE:20260101','SUMMARY:New Year','UID:'+icsParser.uidPrefix+'2026-01-01-NewYear'+icsParser.uidSuffix,'SEQUENCE:0','DTSTAMP:20261215T000000Z','END:VEVENT','END:VCALENDAR',''].join('\r\n');
function context(format='csv'){
  const parser=structuredClone(format==='csv'?csvParser:icsParser);
  const path=format==='csv'?'JP':'GB/ENG',basis=format==='csv'?'national-statutory':'regional-bank';
  const scope={ref:'official-evidence:example',path,country:path.split('/')[0],year:2026,basis,status:'reviewed',sourceRefs:[]};
  const source={id:'example-'+format,url:parser.endpoint,authority:'Example Office',document:'Synthetic test',format,path,basis,years:[2026],status:'approved-for-acquisition',discovery:'Synthetic fixture',limitations:'Synthetic only',review:{checkedOn:'2026-12-15',authorityEvidence:'https://example.com/authority',accessEvidence:'https://example.com/terms',robotsEvidence:'https://example.com/robots.txt',license:'Synthetic data',attribution:'Example',decision:'Test only',retention:{mode:'raw-permitted',reason:'Synthetic data'}}};
  const profile={id:'example-'+format,sourceRef:'candidate:'+source.id,scopeRef:scope.ref,mode:'live-'+format,format,parser,limitations:'Synthetic only'};
  validateParser(parser,parser.kind);validateCandidate(source);
  return {profile,source,scope,expected:{id:'example',path,year:2026,basis,events:[{key:'new-year',name:'New Year',date:'2026-01-01',aliases:['New Year'],role:'nominal'}]}};
}
test('Shift_JIS original bytes, nonpadded civil dates, exact header and selected year',()=>{
  const c=context(),rows=parseBody(csv,c);
  assert.deepEqual(rows.map(x=>[x.sourceName,x.date,x.locator]),[['元日','2026-01-01','csv:line:2'],['休日','2026-05-06','csv:line:3']]);
  const report=reconcile(rows,c);assert.equal(report.counts.matched,0);assert.equal(report.counts.extra,2);
  for(const text of ['2026/2/30,元日','2027/2/30,元日','2026-1-1,元日','2026/1/1,元日,extra']){
    const utf8=structuredClone(c);utf8.profile.parser.encoding='utf-8';
    assert.throws(()=>parseBody(Buffer.from(csvParser.header.join(',')+'\n'+text+'\n'),utf8));
  }
  assert.throws(()=>parseBody(Buffer.from([0x81]),c));
});
test('ICS accepts exact reviewed producer and per-event namespace without calendar name',()=>{
  const c=context('ics'),rows=parseBody(Buffer.from(ics),c);
  assert.deepEqual(rows.map(x=>[x.sourceName,x.date]),[['New Year','2026-01-01']]);
  for(const value of [ics.replace(icsParser.uidPrefix,'8a443d7e3222342742d91fa8535df82a-'),ics.replace('2026-01-01-NewYear','2026-01-02-NewYear'),ics.replace(icsParser.prodId,'Other producer'),ics.replace('SEQUENCE:0','SEQUENCE:1'),ics.replace('DTEND;VALUE=DATE:20260102','DTEND;VALUE=DATE:20260103'),ics.replace('END:VEVENT','RRULE:FREQ=YEARLY\r\nEND:VEVENT')])assert.throws(()=>parseBody(Buffer.from(value),c));
});
test('parser configuration binds the source endpoint and reviewed CSV scope',()=>{
  for(const format of ['csv','ics']){
    const c=context(format);
    const cat={sources:[],scopes:[c.scope]};
    const config={schema:'holiday-intelligence-sources-v1',candidates:[c.source],profiles:[c.profile]};
    validateRegistry(config,cat);
    const wrong=structuredClone(config);wrong.profiles[0].parser.endpoint='https://example.com/other';
    assert.throws(()=>validateRegistry(wrong,cat),/endpoint/);
    const wrongContext=structuredClone(c);wrongContext.source.url='https://example.com/other';
    assert.throws(()=>parseBody(format==='csv'?csv:Buffer.from(ics),wrongContext),/endpoint/);
  }
  const c=context();c.profile.parser.scopeValue='GB/ENG';
  assert.throws(()=>parseBody(csv,c),/scope/);
});
async function setup(t){
  const root=await mkdtemp(join(tmpdir(),'holiday-b31-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const repo=join(root,'repo'),cache=join(repo,'cache'),store=join(root,'archive');
  await mkdir(repo);
  const c=context();
  return {c,repo,cache,store,dir:join(cache,'live-http',c.profile.id)};
}
async function rejected(fn){try{await fn();assert.fail('expected failure');}catch(e){assert.match(e.failureReceiptId??'',/^[a-f0-9]{64}$/);return e;}}
test('parse failure preserves prior success, records only current raw hash and archives metadata separately',async t=>{
  const {c,repo,cache,store,dir}=await setup(t);
  await capture(c,cache,{kind:'live-http',requestJson:async()=>({status:200,body:csv})});
  const last=await readFile(join(dir,'last.json'),'utf8');
  const bad=Buffer.from('bad document containing arbitrary remote text');
  const e=await rejected(()=>capture(c,cache,{kind:'live-http',requestJson:async()=>({status:200,body:bad})}));
  const bytes=await readFile(join(dir,'failures',e.failureReceiptId+'.json'));
  assert.equal(sha256(bytes),e.failureReceiptId);
  assert.ok(!bytes.toString().includes('arbitrary remote text'));
  const receipt=JSON.parse(bytes);assert.equal(receipt.stage,'parse-compare');
  assert.equal(receipt.rawSnapshot.sha256,sha256(bad));assert.equal(receipt.lastSuccessful.sha256,sha256(csv));
  assert.equal(await readFile(join(dir,'last.json'),'utf8'),last);
  await archiveDirectory(store,repo);
  const result=await archiveFailure(c,cache,store,e.failureReceiptId);
  assert.equal(result.rawStored,false);assert.deepEqual(await readdir(join(store,'objects')),[]);
  await rm(cache,{recursive:true,force:true});
  assert.equal((await verifyFailure(c,store,e.failureReceiptId)).disposition,'unverified-failure');
  await assert.rejects(verifyArchive(c,store,e.failureReceiptId));
  const wrong=structuredClone(c);wrong.source.url='https://example.com/other';
  await assert.rejects(verifyFailure(wrong,store,e.failureReceiptId),/scope mismatch/);
  await writeFile(join(store,'failure-receipts',e.failureReceiptId+'.json'),'tampered');
  await assert.rejects(verifyFailure(c,store,e.failureReceiptId),/hash mismatch/);
});
test('network, HTTP and robots failures cannot acquire a successful receipt or raw snapshot',async t=>{
  const {c,cache,dir}=await setup(t);
  for(const [fn,stage,reason,status] of [
    [async()=>{throw Error('private diagnostic');},'acquisition','transport-or-response-failed',null],
    [async()=>({status:429}),'acquisition','rate-limited',429],
    [async()=>{throw Object.assign(Error('private diagnostic'),{acquisitionStage:'robots',httpStatus:403});},'robots','robots-policy-unavailable',403]
  ]){
    const e=await rejected(()=>capture(c,cache,{kind:'live-http',requestJson:fn}));
    const receipt=JSON.parse(await readFile(join(dir,'failures',e.failureReceiptId+'.json'),'utf8'));
    assert.equal(receipt.stage,stage);assert.equal(receipt.reason,reason);assert.equal(receipt.httpStatus,status);
    assert.equal(receipt.rawSnapshot,null);assert.equal(receipt.lastSuccessful,null);
    assert.ok(!JSON.stringify(receipt).includes('private diagnostic'));
  }
  await assert.rejects(readFile(join(dir,'last.json')),{code:'ENOENT'});
});
test('robots rejection records only status, policy hash and bounded decision without fetching source',async t=>{
  const {c,repo,cache,store,dir}=await setup(t);
  const cases=[
    [Buffer.from('User-agent: *\nDisallow: /\n# private policy text\n'),'path-denied','denied'],
    [Buffer.from('User-agent: *\nUnknown-directive: private policy text\n'),'unsupported-policy','unverifiable'],
    [Buffer.from('User-agent: *\nCrawl-delay: 1\n'),'rate-restricted','unverifiable'],
    [Buffer.from([0xff]),'invalid-encoding','unverifiable'],
    [Buffer.alloc(128001,65),'policy-too-large','unverifiable']
  ];
  for(const [body,reason,decision] of cases){
    const requests=[];
    const e=await rejected(()=>capture(c,cache,{kind:'live-http',requestJson:()=>downloadJson(c,null,async url=>{
      requests.push(url.href);return {status:200,body};
    })}));
    assert.deepEqual(requests,[c.source.review.robotsEvidence]);
    const bytes=await readFile(join(dir,'failures',e.failureReceiptId+'.json'));
    const receipt=JSON.parse(bytes);
    assert.equal(receipt.stage,'robots');assert.equal(receipt.httpStatus,200);
    assert.equal(receipt.reason,'robots-'+reason);
    assert.deepEqual(receipt.robotsPolicy,{sha256:sha256(body),decision,reason});
    assert.equal(receipt.rawSnapshot,null);assert.equal(receipt.lastSuccessful,null);
    assert.ok(!bytes.toString().includes('private policy text'));
    const wrong=structuredClone(receipt);wrong.robotsPolicy.decision='allowed';
    assert.throws(()=>validateFailureReceipt(wrong,c),/robots failure evidence/);
    const legacy=structuredClone(receipt);delete legacy.robotsPolicy;
    legacy.schema='holiday-intelligence-failure-receipt-v1';legacy.reason='access-policy-unavailable-or-denied';
    assert.equal(validateFailureReceipt(legacy,c),legacy);
    await archiveDirectory(store,repo);
    assert.equal((await archiveFailure(c,cache,store,e.failureReceiptId)).rawStored,false);
    assert.equal((await verifyFailure(c,store,e.failureReceiptId)).disposition,'unverified-failure');
  }
  assert.deepEqual(await readdir(join(dir,'raw')),[]);
  assert.deepEqual(await readdir(join(dir,'reports')),[]);
  assert.deepEqual(await readdir(join(store,'objects')),[]);
  await assert.rejects(readFile(join(dir,'last.json')),{code:'ENOENT'});
});
test('retry exhaustion records actual attempts without changing the permitted retry budget',async()=>{
  let calls=0;const waits=[];
  await assert.rejects(retryTransient(async()=>{calls++;throw Object.assign(Error('upstream'),{httpStatus:503});},{maxRetries:2,delayMs:1000},{sleep:async ms=>waits.push(ms)}),e=>e.attempts===3);
  assert.equal(calls,3);assert.deepEqual(waits,[1000,2000]);
});
