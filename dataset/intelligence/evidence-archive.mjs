// Explicit operator-managed filesystem archive. No cloud provisioning,
// public assets, network calls, or default retention of restricted bytes.
import assert from 'node:assert/strict';
import { mkdir, lstat, realpath, readFile, writeFile, link, unlink } from 'node:fs/promises';
import { isAbsolute, join, resolve, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fingerprint, sha256, PARSER_VERSION, MAX_BYTES } from './collector.mjs';
import { parseBody, reconcile } from './pipeline.mjs';
import { verifyLive } from './verification.mjs';
import { validateCandidate, validateParser, liveFormat } from './registry.mjs';
import { validateFailureReceipt } from './failure-receipt.mjs';
import { withArchiveLock, reserveArchive, archiveQuota } from './archive-operations.mjs';

const hashPattern=/^[a-f0-9]{64}$/;
const idPattern=/^[a-z0-9][a-z0-9-]{0,100}$/;
const jsonBytes=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const MAX_OBJECT=16_000_000;
const check=(v,m)=>{if(!v)throw Error(m);};
const mode=c=>c.source.review?.retention?.mode??'metadata-only';
const hash=value=>{check(typeof value==='string'&&hashPattern.test(value),'invalid evidence hash');return value;};
const privateDir=async(path,create)=>{
  if(create)await mkdir(path,{recursive:true,mode:0o700});
  const s=await lstat(path);
  check(s.isDirectory()&&!s.isSymbolicLink()&&(s.mode&0o077)===0&&s.uid===process.getuid(),'archive directory must be private and operator-owned');
};
export async function archiveDirectory(path,repositoryRoot,{create=true}={}){
  check(typeof path==='string'&&isAbsolute(path)&&resolve(path)!=='/','absolute private archive directory required');
  // Reject repository paths before creating any directory there, then repeat
  // against real paths (including an alias in an ancestor directory).
  const repo=await realpath(repositoryRoot),candidate=resolve(path);
  const outside=value=>{const rel=relative(repo,value);return rel==='..'||rel.startsWith('../')||isAbsolute(rel);};
  check(outside(candidate),'archive must be outside repository');
  if(create)await mkdir(candidate,{recursive:true,mode:0o700});
  const actual=await realpath(candidate);
  check(outside(actual)&&actual===candidate,'archive must be outside repository and not aliased');
  await privateDir(actual,false);
  return actual;
}
async function layout(root,create){
  await privateDir(root,create);
  for(const name of ['objects','receipts'])await privateDir(join(root,name),create);
}
async function readChecked(path,limit,expected){
  const s=await lstat(path);
  check(s.isFile()&&!s.isSymbolicLink()&&s.size>0&&s.size<=limit,'invalid evidence object');
  const body=await readFile(path);
  check(body.length===s.size&&sha256(body)===hash(expected),'evidence hash mismatch');
  return body;
}
async function put(dir,bytes,suffix=''){
  check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=MAX_OBJECT,'evidence object size limit');
  const id=sha256(bytes),target=join(dir,id+suffix),tmp=join(dir,'.'+randomUUID()+'.tmp');
  await writeFile(tmp,bytes,{flag:'wx',mode:0o600});
  try{
    try{await link(tmp,target);}
    catch(e){if(e.code!=='EEXIST')throw e;}
    const stored=await readChecked(target,MAX_OBJECT,id);
    check(stored.equals(bytes),'archive collision');
  }finally{await unlink(tmp);}
  return id;
}
function checkContext(c){
  check(idPattern.test(c.profile.id)&&liveFormat(c.profile)===c.source.format,'approved live profile required');
  validateCandidate(c.source);check(c.source.status==='approved-for-acquisition'&&c.source.review.inspectionOnly!==true,'source not approved for calendar capture');
  check(c.source.path===c.scope.path&&c.source.basis===c.scope.basis&&c.source.years.includes(c.scope.year),'source scope mismatch');
  validateParser(c.profile.parser,c.profile.parser.kind);
}
export async function archiveCapture(c,cacheRoot,root,{quota=archiveQuota()}={}){
  checkContext(c);
  const verification=await verifyLive(c,cacheRoot);
  const dir=join(cacheRoot,'live-http',c.profile.id);
  const meta=JSON.parse(await readFile(join(dir,'last.json'),'utf8'));
  // Never archive a different acquisition if the pointer advanced concurrently.
  assert.equal(meta.sha256,verification.snapshotSha256);
  assert.equal(meta.reportSha256,verification.reportSha256);
  assert.equal(meta.configSha256,verification.configSha256);
  assert.equal(meta.checkedAt,verification.checkedAt);
  assert.equal(meta.sourceUrl,c.source.url);
  assert.equal(meta.profileId,c.profile.id);
  const raw=await readChecked(join(dir,'raw',hash(meta.sha256)+'.bin'),MAX_BYTES,meta.sha256);
  const report=await readChecked(join(dir,'reports',hash(meta.reportSha256)+'.json'),MAX_OBJECT,meta.reportSha256);
  assert.equal(raw.length,meta.bytes);
  const context=jsonBytes({parserVersion:PARSER_VERSION,profile:c.profile,scope:c.scope,source:c.source,expected:c.expected});
  assert.equal(sha256(context),fingerprint(c));assert.equal(sha256(context),meta.configSha256);
  const rawPermitted=mode(c)==='raw-permitted';
  const refs=rawPermitted?{raw:sha256(raw),report:sha256(report),context:sha256(context)}:null;
  const receipt={schema:'holiday-intelligence-evidence-receipt-v1',profileId:c.profile.id,sourceRef:c.profile.sourceRef,sourceUrl:c.source.url,scopeRef:c.scope.ref,path:c.scope.path,year:c.scope.year,basis:c.scope.basis,format:c.profile.format,parserVersion:PARSER_VERSION,checkedAt:meta.checkedAt,bytes:meta.bytes,snapshotSha256:meta.sha256,reportSha256:meta.reportSha256,configSha256:meta.configSha256,retention:rawPermitted?'raw-permitted':'metadata-only',retentionReason:c.source.review.retention?.reason??'No explicit raw retention approval',license:c.source.review.license,attribution:c.source.review.attribution,counts:verification.counts,robotsPolicy:meta.robotsPolicy??null,attempts:meta.attempts??null,drift:meta.drift??null,objects:refs,disposition:'diagnostic-only'};
  const receiptBytes=jsonBytes(receipt);
  return withArchiveLock(root,async()=>{
    await layout(root,true);
    const objects=rawPermitted?[raw,report,context]:[];
    const additions=[...objects.map(bytes=>({dir:'objects',name:sha256(bytes),bytes})),{dir:'receipts',name:sha256(receiptBytes)+'.json',bytes:receiptBytes}];
    await reserveArchive(root,additions,quota);
    for(const bytes of objects)await put(join(root,'objects'),bytes);
    const receiptId=await put(join(root,'receipts'),receiptBytes,'.json');
    return {receiptId,retention:receipt.retention,rawStored:!!refs,receipt};
  });
}
// Preflight permission is independent of successful parsing. This declaration
// authorizes only the current reviewed source's unverified failure bytes.
export function pilotSourceRetention(c,requested){
  checkContext(c);
  const archiveMode=mode(c)==='raw-permitted'?'raw':'metadata-only';
  check(requested===archiveMode,'pilot archive expectation conflicts with source retention');
  return {schema:'holiday-intelligence-pilot-retention-v1',archiveMode,profileId:c.profile.id,
    sourceRef:c.profile.sourceRef,scopeRef:c.scope.ref,sourceUrl:c.source.url,
    license:c.source.review.license,attribution:c.source.review.attribution,
    retentionReason:c.source.review.retention?.reason??'No explicit raw retention approval',
    disposition:'unverified-failure-evidence',configSha256:fingerprint(c)};
}
// CI expectations are assertions, never authorization to upload raw bytes.
export function pilotArtifactMode(archived,verified,requested){
  check(archived?.receiptId===verified?.receiptId&&verified?.metadataIntegrity===true
    &&hashPattern.test(verified.receiptId)&&archived.retention===verified.retention,'unverified pilot receipt');
  const raw=verified.retention==='raw-permitted'&&verified.rawIntegrity===true&&archived.rawStored===true;
  const metadata=verified.retention==='metadata-only'&&verified.rawIntegrity===false&&archived.rawStored===false;
  check(raw||metadata,'invalid pilot retention decision');
  const selected=raw?'raw':'metadata-only';
  check(requested===selected,'pilot archive expectation conflicts with verified retention');
  return selected;
}
export async function verifyArchive(c,root,id,{replay=false}={}){
  checkContext(c);await layout(root,false);
  const receipt=JSON.parse((await readChecked(join(root,'receipts',hash(id)+'.json'),MAX_OBJECT,id)).toString('utf8'));
  check(receipt.schema==='holiday-intelligence-evidence-receipt-v1'&&receipt.disposition==='diagnostic-only'&&receipt.profileId===c.profile.id&&receipt.sourceRef===c.profile.sourceRef&&receipt.scopeRef===c.scope.ref&&receipt.path===c.scope.path&&receipt.year===c.scope.year&&receipt.basis===c.scope.basis&&receipt.sourceUrl===c.source.url,'archive receipt scope mismatch');
  for(const key of ['snapshotSha256','reportSha256','configSha256'])hash(receipt[key]);
  if(receipt.retention==='metadata-only'){
    check(receipt.objects===null,'restricted receipt cannot reference stored body');
    check(!replay,'raw evidence not retained; cannot replay');
    return {receiptId:id,metadataIntegrity:true,rawIntegrity:false,replayed:false,retention:'metadata-only'};
  }
  check(receipt.retention==='raw-permitted'&&mode(c)==='raw-permitted','current source retention does not permit raw access');
  const refs=receipt.objects;check(refs&&refs.raw===receipt.snapshotSha256&&refs.report===receipt.reportSha256&&refs.context===receipt.configSha256,'archive reference mismatch');
  // Only authorized, receipt-bound reads may report an object integrity failure.
  const readObject=async(objectHash,limit)=>{
    try{return await readChecked(join(root,'objects',hash(objectHash)),limit,objectHash);}
    catch(error){throw Object.assign(error,{archiveObjectSha256:objectHash});}
  };
  const raw=await readObject(refs.raw,MAX_BYTES);
  const reportBytes=await readObject(refs.report,MAX_OBJECT);
  const contextBytes=await readObject(refs.context,MAX_OBJECT);
  const historical=JSON.parse(contextBytes.toString('utf8'));
  const stored=JSON.parse(reportBytes.toString('utf8'));
  checkContext(historical);
  check(raw.length===receipt.bytes&&historical.profile.id===receipt.profileId&&historical.profile.sourceRef===receipt.sourceRef&&historical.source.url===receipt.sourceUrl&&historical.scope.ref===receipt.scopeRef&&historical.scope.path===receipt.path&&historical.scope.year===receipt.year&&historical.scope.basis===receipt.basis&&historical.profile.format===receipt.format&&historical.parserVersion===receipt.parserVersion&&stored.profileId===receipt.profileId&&stored.inputKind==='live-http'&&stored.sourceUrl===receipt.sourceUrl&&stored.snapshotSha256===refs.raw&&stored.configSha256===refs.context&&stored.parserVersion===receipt.parserVersion&&mode(historical)==='raw-permitted','archive provenance mismatch');
  assert.deepEqual(stored.counts,receipt.counts);
  if(replay){
    check(historical.parserVersion===PARSER_VERSION,'historical parser version unavailable; use matching repository revision');
    assert.equal(fingerprint(historical),refs.context);
    const rebuilt={...reconcile(parseBody(raw,historical),historical),inputKind:'live-http',sourceUrl:receipt.sourceUrl,snapshotSha256:refs.raw,configSha256:refs.context,parserVersion:receipt.parserVersion};
    assert.deepEqual(rebuilt,stored);
    assert.equal(sha256(jsonBytes(rebuilt)),refs.report);
  }
  return {receiptId:id,metadataIntegrity:true,rawIntegrity:true,replayed:replay,retention:'raw-permitted'};
}

// Failure receipts never share the successful evidence namespace and never
// copy raw bytes, even if the source's successful retention permits them.
export async function archiveFailure(c,cacheRoot,root,id,{quota=archiveQuota()}={}){
  checkContext(c);hash(id);
  const bytes=await readChecked(join(cacheRoot,'live-http',c.profile.id,'failures',id+'.json'),64_000,id);
  const receipt=validateFailureReceipt(JSON.parse(bytes.toString('utf8')),c);
  check(receipt.configSha256===fingerprint(c),'failure receipt configuration changed');
  return withArchiveLock(root,async()=>{
    await layout(root,true);
    const directory=join(root,'failure-receipts');await privateDir(directory,true);
    await reserveArchive(root,[{dir:'failure-receipts',name:id+'.json',bytes}],quota);
    assert.equal(await put(directory,bytes,'.json'),id);
    return {receiptId:id,metadataIntegrity:true,rawStored:false,disposition:'unverified-failure',receipt};
  });
}
export async function verifyFailure(c,root,id){
  checkContext(c);await layout(root,false);
  const directory=join(root,'failure-receipts');await privateDir(directory,false);
  const bytes=await readChecked(join(directory,hash(id)+'.json'),64_000,id);
  const receipt=validateFailureReceipt(JSON.parse(bytes.toString('utf8')),c);
  return {receiptId:id,metadataIntegrity:true,rawIntegrity:false,replayed:false,disposition:'unverified-failure',receipt};
}
