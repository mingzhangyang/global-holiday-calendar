// A reviewed candidate may authorize structural inspection, not calendar capture.
// Original bytes stay in memory; neither the archive nor last.json is written.
import { validateCandidate } from './registry.mjs';
import { downloadJson, sha256, MAX_BYTES } from './collector.mjs';
import { inspectXlsx } from './documents.mjs';
import { boundedResponseFailure } from './response-diagnostics.mjs';
const robotsFailureReasons=new Set(['path-denied','unsupported-policy','rate-restricted','invalid-encoding','policy-too-large','policy-unavailable']);
export async function probeWorkbookCandidate(source,{acquire=downloadJson,inspect=inspectXlsx,now=()=>new Date().toISOString()}={}){
  validateCandidate(source);
  if(source.status!=='approved-for-acquisition'||source.format!=='xlsx'||source.review.inspectionOnly!==true||source.review.retention?.mode!=='metadata-only')throw Error('candidate lacks structural inspection approval');
  const result={schema:'holiday-intelligence-xlsx-probe-v1',candidateId:source.id,sourceUrl:source.url,checkedAt:now(),status:'held',disposition:'structure-only',retention:'metadata-only',attribution:source.review.attribution,bytes:null,snapshotSha256:null,robotsPolicy:null,httpStatus:null,structure:null,reason:null};
  let response;
  try{
    response=await acquire({profile:{id:source.id,format:'xlsx',mode:'live-xlsx'},source},null);
  }catch(error){
    result.reason=error?.acquisitionStage==='robots'?'access-policy-not-approved':'acquisition-failed';
    result.httpStatus=Number.isInteger(error?.httpStatus)&&error.httpStatus>=100&&error.httpStatus<=599?error.httpStatus:null;
    if(error?.acquisitionStage==='robots'){
      const p=error.robotsPolicy;
      const reason=error.robotsTransportFailed===true&&p?.reason==='policy-unavailable'?'transport-or-response-failed':robotsFailureReasons.has(p?.reason)?p.reason:'policy-unavailable';
      result.robotsPolicy={status:result.httpStatus,sha256:typeof p?.sha256==='string'&&/^[a-f0-9]{64}$/.test(p.sha256)?p.sha256:null,decision:p?.decision==='denied'?'denied':'unverifiable',reason};
      const responseFailure=boundedResponseFailure(error.responseFailure);
      if(error.robotsTransportFailed===true&&responseFailure)result.robotsPolicy.responseFailure=responseFailure;
    }
    return result;
  }
  result.httpStatus=response.status;
  result.robotsPolicy=response.robotsPolicy??null;
  if(response.status!==200||!Buffer.isBuffer(response.body)||response.body.length===0||response.body.length>MAX_BYTES){
    result.reason='invalid-response-body';return result;
  }
  result.bytes=response.body.length;result.snapshotSha256=sha256(response.body);
  try{result.structure=inspect(response.body);}
  catch{result.reason='unsupported-or-invalid-workbook';return result;}
  result.status='inspected';return result;
}
