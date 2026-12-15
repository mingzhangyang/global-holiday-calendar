// Metadata-only attempt receipts; no remote content or arbitrary error messages.
const hashPattern=/^[a-f0-9]{64}$/;
const stages=new Set(['cache-read','robots','acquisition','body-validation','raw-archive','parse-compare','report-archive','pointer-write']);
const validStatus=x=>Number.isInteger(x)&&x>=100&&x<=599;
const validAttempts=x=>Number.isInteger(x)&&x>=1&&x<=3;
const iso=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const hash=x=>typeof x==='string'&&hashPattern.test(x);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const check=(v,m)=>{if(!v)throw Error(m);};
const robotsReasons=new Set(['path-denied','unsupported-policy','rate-restricted','invalid-encoding','policy-too-large','policy-unavailable']);
const validRobots=(p,status)=>exact(p,['sha256','decision','reason'])&&robotsReasons.has(p.reason)&&
  p.decision===(p.reason==='path-denied'?'denied':'unverifiable')&&(p.sha256===null||hash(p.sha256))&&
  (p.sha256===null||status===200)&&
  (p.reason!=='policy-unavailable'||p.sha256===null)&&
  (!['path-denied','rate-restricted','invalid-encoding'].includes(p.reason)||status===200&&hash(p.sha256))&&
  (p.reason==='policy-unavailable'||status===200);
export function failureReason(stage,status,robotsPolicy=null){
  if(stage==='robots')return robotsPolicy?'robots-'+robotsPolicy.reason:'access-policy-unavailable-or-denied';
  if(stage==='acquisition'){
    if(status===429)return 'rate-limited';
    if(status===401||status===403)return 'access-denied';
    if(status===404||status===410)return 'source-unavailable';
    if(status>=300&&status<400)return 'redirect-or-unexpected-status';
    if(status>=500)return 'upstream-error';
    if(status!==null)return 'unexpected-http-status';
    return 'transport-or-response-failed';
  }
  return {'cache-read':'cache-integrity-failed','body-validation':'invalid-response-body','raw-archive':'snapshot-write-failed','parse-compare':'parse-or-structure-failed','report-archive':'report-write-failed','pointer-write':'success-pointer-write-failed'}[stage];
}
export function makeFailureReceipt(c,{stage,error,failedAt,configSha256,parserVersion,attempts=null,rawSnapshot=null,lastSuccessful=null}){
  const actual=stage==='acquisition'&&error?.acquisitionStage==='robots'?'robots':stage;
  const status=actual==='acquisition'||actual==='robots'?validStatus(error?.httpStatus)?error.httpStatus:null:null;
  const fallback={sha256:null,decision:'unverifiable',reason:'policy-unavailable'};
  const evidence=error?.robotsPolicy;
  const robotsPolicy=actual==='robots'?(validRobots(evidence,status)?{sha256:evidence.sha256,decision:evidence.decision,reason:evidence.reason}:fallback):null;
  const receipt={schema:'holiday-intelligence-failure-receipt-v2',profileId:c.profile.id,sourceRef:c.profile.sourceRef,scopeRef:c.scope.ref,path:c.scope.path,year:c.scope.year,basis:c.scope.basis,sourceUrl:c.source.url,format:c.profile.format,configSha256,parserVersion,failedAt,stage:actual,reason:failureReason(actual,status,robotsPolicy),httpStatus:status,robotsPolicy,attempts:validAttempts(error?.attempts)?error.attempts:validAttempts(attempts)?attempts:null,rawSnapshot,lastSuccessful,retention:'metadata-only',disposition:'unverified-failure'};
  validateFailureReceipt(receipt,c);return receipt;
}
export function validateFailureReceipt(v,c){
  const keys=['schema','profileId','sourceRef','scopeRef','path','year','basis','sourceUrl','format','configSha256','parserVersion','failedAt','stage','reason','httpStatus','attempts','rawSnapshot','lastSuccessful','retention','disposition'];
  const legacy=v?.schema==='holiday-intelligence-failure-receipt-v1';
  check((legacy?exact(v,keys):v?.schema==='holiday-intelligence-failure-receipt-v2'&&exact(v,[...keys,'robotsPolicy']))&&v.retention==='metadata-only'&&v.disposition==='unverified-failure','invalid failure receipt schema');
  check(legacy||(v.stage==='robots'?validRobots(v.robotsPolicy,v.httpStatus):v.robotsPolicy===null),'invalid robots failure evidence');
  check(v.profileId===c.profile.id&&v.sourceRef===c.profile.sourceRef&&v.scopeRef===c.scope.ref&&v.path===c.scope.path&&v.year===c.scope.year&&v.basis===c.scope.basis&&v.sourceUrl===c.source.url&&v.format===c.profile.format,'failure receipt scope mismatch');
  check(hash(v.configSha256)&&typeof v.parserVersion==='string'&&/^[1-9]\d{0,5}$/.test(v.parserVersion)&&iso(v.failedAt)&&stages.has(v.stage)&&(v.httpStatus===null||validStatus(v.httpStatus))&&(v.attempts===null||validAttempts(v.attempts))&&v.reason===failureReason(v.stage,v.httpStatus,legacy?null:v.robotsPolicy),'invalid failure receipt metadata');
  check((v.stage==='acquisition'||v.stage==='robots')||v.httpStatus===null,'HTTP status outside acquisition');
  check(v.rawSnapshot===null||exact(v.rawSnapshot,['sha256','bytes','origin'])&&hash(v.rawSnapshot.sha256)&&Number.isInteger(v.rawSnapshot.bytes)&&v.rawSnapshot.bytes>0&&v.rawSnapshot.bytes<=2_000_000&&['http-body','conditional-reuse'].includes(v.rawSnapshot.origin)&&['parse-compare','report-archive','pointer-write'].includes(v.stage),'invalid failed snapshot reference');
  check(v.lastSuccessful===null||exact(v.lastSuccessful,['sha256','reportSha256','configSha256'])&&hash(v.lastSuccessful.sha256)&&hash(v.lastSuccessful.reportSha256)&&v.lastSuccessful.configSha256===v.configSha256,'invalid prior success reference');
  return v;
}
