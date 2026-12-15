// Manual, offline-from-product acquisition. No redirects, proxy or arbitrary URL inputs.
import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIPv4 } from 'node:net';
import { request } from 'node:https';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseBody, reconcile } from './pipeline.mjs';
import { retryTransient, detectDrift } from './acquisition-policy.mjs';
import { liveFormat } from './registry.mjs';
import { robotsDecision } from './robots.mjs';
import { makeFailureReceipt } from './failure-receipt.mjs';
import { responseHeaderFailure } from './response-diagnostics.mjs';

export const MAX_BYTES = 2_000_000;
export const PARSER_VERSION = '6';
const MEDIA=Object.freeze({json:'application/json',html:'text/html',csv:'text/csv',ics:'text/calendar',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','pdf-text':'application/pdf'});
const USER_AGENT='GlobalHolidayCalendar-Intelligence/0.2 (manual diagnostic acquisition)';
const TIMEOUT_MS = 15_000;
const check = (v,m) => { if (!v) throw new Error(m); };
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hashPattern = /^[a-f0-9]{64}$/;
const idPattern = /^[a-z0-9][a-z0-9-]{0,100}$/;
const jsonBytes = v => Buffer.from(JSON.stringify(v,null,2)+'\n');
const safeHeader = v => typeof v==='string' && v.length<=1024 && !/[\r\n\x00]/.test(v) ? v : null;

// Header presence is distinct from the bounded value retained for diagnostics.
export function httpResponseError(status,headers){
  return Object.assign(new Error('HTTP '+status+' (redirects not followed)'),{
    httpStatus:status,retryAfterPresent:Object.hasOwn(headers,'retry-after'),retryAfter:safeHeader(headers['retry-after'])
  });
}

// Conservative IPv4-only pilot; reject every special-use / local / reserved block.
export function publicIPv4(ip) {
  if (!isIPv4(ip)) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return !(a===0 || a===10 || a===127 || a>=224 || a===100&&b>=64&&b<=127 ||
    a===169&&b===254 || a===172&&b>=16&&b<=31 || a===192&&[0,168].includes(b) ||
    a===192&&b===88&&c===99 || a===198&&[18,19].includes(b) ||
    a===198&&b===51&&c===100 || a===203&&b===0&&c===113);
}

function liveUrl(context) {
  const {profile,source}=context;
  const format=liveFormat(profile);
  check(format&&source.status==='approved-for-acquisition'&&source.format===format&&source.review,'acquisition not approved');
  const url=new URL(source.url);
  check(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.hash&&
    /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(url.hostname),'unsafe acquisition URL');
  return url;
}

async function download(url,mediaType,previous=null,{robots=false}={}){
  const signal=AbortSignal.timeout(TIMEOUT_MS);
  // DNS resolution and connection share a deadline. Pin the checked address
  // in the TLS connection; do not allow a second resolver lookup or redirects.
  let abort;
  const aborted=new Promise((_,reject)=>{abort=()=>reject(new Error('acquisition timeout'));signal.addEventListener('abort',abort,{once:true});});
  let addresses;
  try { addresses=await Promise.race([lookup(url.hostname,{family:4,all:true}),aborted]); }
  finally { signal.removeEventListener('abort',abort); }
  check(addresses.length>0&&addresses.every(a=>a.family===4&&publicIPv4(a.address)),'nonpublic DNS result');
  signal.throwIfAborted();
  const ip=addresses[0].address;
  const headers={'accept':mediaType,'accept-encoding':'identity','user-agent':USER_AGENT};
  if (safeHeader(previous?.etag)) headers['if-none-match']=previous.etag;
  if (safeHeader(previous?.lastModified)) headers['if-modified-since']=previous.lastModified;
  return new Promise((resolve,reject)=>{
    const req=request(url,{method:'GET',headers,agent:false,family:4,signal,maxHeaderSize:16_384,
      lookup:(_host,opts,cb)=>opts.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4)},res=>{
      const result={status:res.statusCode,etag:safeHeader(res.headers.etag),lastModified:safeHeader(res.headers['last-modified'])};
      const responseError=(message,responseFailure)=>Object.assign(new Error(message),robots?{httpStatus:res.statusCode,responseFailure}:{});
      res.on('error',error=>reject(robots?responseError('response stream error','response-stream-error'):error));
      if(robots&&[404,410].includes(res.statusCode)){res.destroy();resolve({...result,body:null});return;}
      if (res.statusCode===304&&!robots) { res.destroy(); resolve({...result,body:null}); return; }
      if (res.statusCode!==200) { res.destroy(); reject(httpResponseError(res.statusCode,res.headers)); return; }
      const headerFailure=responseHeaderFailure(res.headers,mediaType,MAX_BYTES);
      if (headerFailure) {
        res.destroy(); reject(responseError('unsupported or oversized response',headerFailure)); return;
      }
      const chunks=[];let size=0;
      res.on('data',chunk=>{size+=chunk.length;if(size>MAX_BYTES){res.destroy();reject(responseError('response byte limit','response-stream-size'));}else chunks.push(chunk);});
      res.on('end',()=>{if(!res.complete)reject(responseError('incomplete response','response-incomplete'));else resolve({...result,body:Buffer.concat(chunks)});});
      res.on('aborted',()=>reject(responseError('incomplete response','response-incomplete')));
    });
    req.on('error',reject);req.end();
  });
}

// Keep the previous exported name for callers of the B1 transport. New
// formats require a fresh same-origin robots preflight; no redirect bypass.
export async function downloadJson(context,previous=null,transport=download){
  const url=liveUrl(context),format=liveFormat(context.profile);
  let robotsPolicy=null;
  if(format!=='json'){
    let status=null,digest=null,reason='policy-unavailable',transportFailed=false;
    try{
      const robotsUrl=new URL('/robots.txt',url);
      check(context.source.review.robotsEvidence===robotsUrl.href,'robots evidence must match source origin');
      transportFailed=true;
      const policy=await transport(robotsUrl,'text/plain',null,{robots:true});
      transportFailed=false;
      status=policy.status;
      if(policy.status===200){
        reason='unsupported-policy';
        check(Buffer.isBuffer(policy.body),'invalid robots response body');
        if(policy.body.length<=MAX_BYTES)digest=sha256(policy.body);
        reason='policy-too-large';
        check(policy.body.length<=128_000,'robots policy limit');
        reason='invalid-encoding';
        const text=new TextDecoder('utf-8',{fatal:true}).decode(policy.body);
        reason=robotsDecision(text,url.pathname+url.search);
        check(reason==='allowed','robots policy disallows or cannot validate source path');
      }else check([404,410].includes(policy.status),'robots policy unavailable');
      robotsPolicy={url:robotsUrl.href,status:policy.status,sha256:digest,checkedAt:new Date().toISOString(),decision:'allowed'};
    }catch(error){
      if(error&&typeof error==='object'){
        error.acquisitionStage='robots';
        // Extra bounded diagnostic for structure probes; the failure receipt
        // reason vocabulary and access decision remain unchanged.
        error.robotsTransportFailed=transportFailed;
        if(Number.isInteger(status)&&status>=100&&status<=599)error.httpStatus=status;
        error.robotsPolicy={sha256:digest,decision:reason==='path-denied'?'denied':'unverifiable',reason};
      }
      throw error;
    }
  }
  const {response,attempts}=await retryTransient(()=>transport(url,MEDIA[format],previous),context.source.review.retryPolicy);
  return {...response,robotsPolicy,attempts};
}

async function atomicWrite(path,bytes) {
  const tmp=path+'.'+randomUUID()+'.tmp';
  try {await writeFile(tmp,bytes,{flag:'wx',mode:0o600});await rename(tmp,path);}
  finally {await rm(tmp,{force:true});}
}
async function readMaybe(path) {try{return await readFile(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function archive(path,bytes) {
  const old=await readMaybe(path);
  if(old){check(old.equals(bytes),'content-addressed archive integrity failure');return;}
  await atomicWrite(path,bytes);
}
export function fingerprint(context) {
  // Include the exact reviewed comparison, source, and parser configuration.
  return sha256(jsonBytes({parserVersion:PARSER_VERSION,profile:context.profile,scope:context.scope,source:context.source,expected:context.expected}));
}
async function previousAt(dir,context,kind) {
  const data=await readMaybe(join(dir,'last.json'));
  if(!data)return null;
  const p=JSON.parse(data.toString('utf8'));
  check(p.schema==='holiday-intelligence-capture-v1'&&p.profileId===context.profile.id&&typeof p.sourceUrl==='string'&&p.sourceUrl.length>0&&p.inputKind===kind&&hashPattern.test(p.sha256)&&hashPattern.test(p.reportSha256)&&hashPattern.test(p.configSha256),'invalid cached capture');
  const body=await readFile(join(dir,'raw',p.sha256+'.bin'));
  const report=await readFile(join(dir,'reports',p.reportSha256+'.json'));
  check(body.length>0&&body.length<=MAX_BYTES&&body.length===p.bytes&&sha256(body)===p.sha256&&sha256(report)===p.reportSha256,'cached capture integrity failure');
  const stored=JSON.parse(report.toString('utf8'));
  check(stored.profileId===p.profileId&&stored.sourceUrl===p.sourceUrl&&stored.inputKind===kind&&stored.snapshotSha256===p.sha256&&stored.configSha256===p.configSha256,'cached capture provenance mismatch');
  return {...p,body,priorCounts:stored.counts};
}

// A successful parse is not verified or publishable data. A failed fetch or
// parse may leave an immutable raw snapshot, but cannot replace last.json.
export async function capture(context,cacheRoot,{kind,body,requestJson=downloadJson,now=()=>new Date().toISOString()}={}) {
  check(idPattern.test(context.profile.id),'invalid profile ID');
  check(kind==='live-http'||kind==='source-projection','invalid capture kind');
  check(context.source.review?.inspectionOnly!==true,'inspection-only source cannot enter capture');
  if(kind==='live-http'){liveUrl(context);check(body===undefined,'live bytes must come from request');}
  else check(Buffer.isBuffer(body),'replay bytes required');
  const dir=join(cacheRoot,kind,context.profile.id);
  await mkdir(join(dir,'raw'),{recursive:true});await mkdir(join(dir,'reports'),{recursive:true});
  const lock=join(dir,'lock');await mkdir(lock);
  let stage='cache-read',previous=null,rawSnapshot=null,attempts=0;
  const configSha256=fingerprint(context);
  try {
    previous=await previousAt(dir,context,kind);
    const sourceChanged=previous?previous.sourceUrl!==context.source.url:null;
    const configChanged=previous?previous.configSha256!==configSha256:null;
    let etag=null,lastModified=null,notModified=false,robotsPolicy=null;
    if(kind==='live-http'){
      stage='acquisition';
      const conditional=previous&&sourceChanged===false&&configChanged===false?previous:null;
      const response=await requestJson(context,conditional);
      robotsPolicy=response.robotsPolicy??null;attempts=response.attempts??1;
      if(response.status!==200&&response.status!==304)throw httpResponseError(response.status,{});
      stage='body-validation';
      if(response.status===304){check(conditional&&(safeHeader(conditional.etag)||safeHeader(conditional.lastModified)),'unexpected 304 without conditional capture');body=conditional.body;notModified=true;}
      else {check(response.status===200&&Buffer.isBuffer(response.body),'invalid download result');body=response.body;}
      etag=safeHeader(response.etag)??(notModified?conditional.etag:null);
      lastModified=safeHeader(response.lastModified)??(notModified?conditional.lastModified:null);
    }
    stage='body-validation';
    check(body.length>0&&body.length<=MAX_BYTES,'invalid snapshot byte size');
    const hash=sha256(body);
    stage='raw-archive';
    await archive(join(dir,'raw',hash+'.bin'),body);
    rawSnapshot={sha256:hash,bytes:body.length,origin:notModified?'conditional-reuse':'http-body'};
    stage='parse-compare';
    const report=reconcile(parseBody(body,context),context);
    const output={...report,inputKind:kind,sourceUrl:context.source.url,snapshotSha256:hash,configSha256,parserVersion:PARSER_VERSION};
    const reportBytes=jsonBytes(output),reportSha256=sha256(reportBytes);
    stage='report-archive';
    await archive(join(dir,'reports',reportSha256+'.json'),reportBytes);
    const checkedAt=now();
    // A new endpoint has no same-source content baseline; never inherit its validators or change clock.
    const changed=previous&&sourceChanged===false?previous.sha256!==hash:null;
    const meta={schema:'holiday-intelligence-capture-v1',profileId:context.profile.id,sourceUrl:context.source.url,inputKind:kind,sha256:hash,reportSha256,configSha256,bytes:body.length,etag,lastModified,checkedAt,lastContentChangeAt:changed===false?previous.lastContentChangeAt:checkedAt,changed,sourceChanged,configChanged,notModified,robotsPolicy,attempts,drift:detectDrift(previous?.priorCounts,report.counts,{sourceChanged,configChanged}),verification:'diagnostic-only'};
    stage='pointer-write';
    await atomicWrite(join(dir,'last.json'),jsonBytes(meta));
    return {meta,report:output};
  }catch(error){
    if(kind==='live-http'){
      try{
        const lastSuccessful=previous?.configSha256===configSha256&&previous.sourceUrl===context.source.url?
          {sha256:previous.sha256,reportSha256:previous.reportSha256,configSha256}:null;
        const receipt=makeFailureReceipt(context,{stage,error,failedAt:now(),configSha256,parserVersion:PARSER_VERSION,attempts,rawSnapshot,lastSuccessful});
        const bytes=jsonBytes(receipt),id=sha256(bytes);
        await mkdir(join(dir,'failures'),{recursive:true,mode:0o700});
        await archive(join(dir,'failures',id+'.json'),bytes);
        if(error&&typeof error==='object')error.failureReceiptId=id;
      }catch{
        // An audit write failure must not become a false success or hide the
        // original acquisition failure.
        if(error&&typeof error==='object')error.failureAuditUnavailable=true;
      }
    }
    throw error;
  }finally{await rm(lock,{recursive:true,force:true});}
}
