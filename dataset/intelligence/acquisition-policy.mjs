// Only reviewed temporary 5xx retries, never robots/access denial, redirect,
// Retry-After, invalid data, or 429. Default is no retry.
export async function retryTransient(request,policy,{sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  const max=policy?.maxRetries??0,delay=policy?.delayMs??1000;
  if(!Number.isInteger(max)||max<0||max>2||!Number.isInteger(delay)||delay<1000||delay>5000)throw Error('invalid retry policy');
  for(let attempt=1;;attempt++){
    try{return {response:await request(),attempts:attempt};}
    catch(error){
      if(attempt>max||![502,503,504].includes(error?.httpStatus)||error.retryAfterPresent===true||error.retryAfter!=null){
        if(error&&typeof error==='object')error.attempts=attempt;
        throw error;
      }
      await sleep(delay*2**(attempt-1));
    }
  }
}
export function detectDrift(prior,next,{sourceChanged=null,configChanged=null}={}){
  const flags=[];
  if(sourceChanged)flags.push('source-changed');
  if(configChanged)flags.push('configuration-changed');
  if(prior&&sourceChanged===false&&configChanged===false&&Number.isInteger(prior.sourceRows)&&prior.sourceRows>0){
    const delta=next.sourceRows-prior.sourceRows;
    if(Math.abs(delta)>=5||Math.abs(delta)/prior.sourceRows>=0.2)flags.push(delta<0?'row-count-drop':'row-count-growth');
  }
  for(const key of ['missing','extra','ambiguous','exceptions'])if(next[key]>0)flags.push(key);
  return {status:flags.length?'review-required':'no-detected-drift',comparablePrevious:!!prior&&sourceChanged===false&&configChanged===false,flags};
}
