// Worker-compatible R2 reader. Runtime has no outbound holiday HTTP API.
import {SCHEMA,SOURCE,SOURCE_VERSION,LICENSE,assert,isCountry,isYear,isVersion,isDigest,sha256,keyFor,quality,validateRows} from './contract.mjs';
import {validateManifest} from './release.mjs';
const MAX_MANIFEST_BYTES=4*1024*1024, MAX_SHARD_BYTES=2*1024*1024;
const manifestMemo=new WeakMap();
export function datasetPin(env) {
  assert(isVersion(env?.HOLIDAY_DATASET_VERSION)&&isDigest(env?.HOLIDAY_DATASET_MANIFEST_SHA256)&&env?.HOLIDAY_DATASET?.get,'dataset pin/binding missing');
  return {bucket:env.HOLIDAY_DATASET,version:env.HOLIDAY_DATASET_VERSION,digest:env.HOLIDAY_DATASET_MANIFEST_SHA256};
}
async function readVerified(bucket,path,digest,maxBytes) {
  const o=await bucket.get(path);
  assert(o&&typeof o.text==='function','missing dataset object');
  if(typeof o.size==='number') assert(o.size<=maxBytes,'oversized object');
  const text=await o.text();
  assert(new TextEncoder().encode(text).length<=maxBytes,'oversized dataset content');
  assert(await sha256(text)===digest,'dataset integrity mismatch');
  return JSON.parse(text);
}
async function deadline(fn,ms=5000) {
  let timer;
  try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('dataset read deadline')),ms);})]);}
  finally{clearTimeout(timer);}
}
async function readManifest(pin,timeoutMs) {
  const {bucket,version,digest}=pin;
  const cached=manifestMemo.get(bucket);
  if(cached?.version===version&&cached?.digest===digest)return cached.promise;
  const promise=deadline(async()=>validateManifest(await readVerified(bucket,`datasets/${version}/manifest.json`,digest,MAX_MANIFEST_BYTES),version),timeoutMs);
  const entry={version,digest,promise};manifestMemo.set(bucket,entry);
  try{return await promise;}catch(e){if(manifestMemo.get(bucket)===entry)manifestMemo.delete(bucket);throw e;}
}
export async function loadDatasetCountries(env,{timeoutMs=5000}={}) {
  try{const pin=datasetPin(env),m=await readManifest(pin,timeoutMs);return {countries:m.countries.map(c=>({...c,coverage:'primary'})),source:'dataset',datasetVersion:pin.version};}
  catch{return {countries:[],source:'unavailable'};}
}
export function datasetCacheKey(pin,country,year){return `https://holiday-cache.internal/dataset/${pin.version}/${pin.digest}/${country}/${year}`;}
export async function loadDatasetCountryYear(env,country,year,{cache,timeoutMs=5000}={}) {
  if(!isCountry(country)||!isYear(year))return {holidays:[],quality:quality('unsupported','invalid country/year')};
  try {
    const pin=datasetPin(env), m=await readManifest(pin,timeoutMs),e=m.entries[keyFor(country,year)];
    if(!e)return {holidays:[],quality:quality('unsupported','country outside released inventory',pin.version)};
    const key=new Request(datasetCacheKey(pin,country,year));
    // Cache only exact verified immutable shard bytes. Re-verify cache hits;
    // an old v3 key, partial response or corrupt data cannot be promoted.
    const validate=async text=>{
      assert(await sha256(text)===e.sha256,'shard digest mismatch');
      const s=JSON.parse(text);
      assert(s?.schema===SCHEMA&&s.country===country&&s.year===year&&s.status==='complete'&&s.source===SOURCE&&s.sourceVersion===SOURCE_VERSION&&s.license===LICENSE&&s.dateAuthority===e.dateAuthority&&s.holidays?.length===e.count,'shard contract mismatch');
      validateRows(s.holidays,country,year);return s;
    };
    let shard;
    try{const cached=await deadline(()=>cache?.match(key),timeoutMs);if(cached)shard=await deadline(async()=>validate(await cached.text()),timeoutMs);}catch{/* recover from cache failure */}
    if(!shard){
      shard=await deadline(async()=>{
        const o=await pin.bucket.get(e.path);assert(o&&typeof o.text==='function','missing holiday shard');
        if(typeof o.size==='number')assert(o.size<=MAX_SHARD_BYTES,'oversized holiday shard');
        const text=await o.text();assert(new TextEncoder().encode(text).length<=MAX_SHARD_BYTES,'oversized holiday shard');
        const s=await validate(text);
        return {s,text};
      },timeoutMs);
      const {s,text}=shard;shard=s;
      // Never write cache from a late read after the caller's deadline.
      try{await deadline(()=>cache?.put(key,new Response(text,{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=86400'}})),timeoutMs);}catch{/* optional cache */}
    }
    return {holidays:shard.holidays,quality:{...quality('complete',undefined,pin.version),dateAuthority:shard.dateAuthority}};
  }catch(error){return {holidays:[],quality:quality('unavailable',error.message)};}
}
// No partial candidates are accepted by the production R2 reader. In preview,
// independently assessed candidate rows can be rendered as partial only.
export function previewCandidate(candidate){
  try{validateRows(candidate.holidays,candidate.country,candidate.year);return {holidays:candidate.holidays,quality:quality('partial','unreviewed candidate')};}
  catch{return {holidays:[],quality:quality('unavailable','invalid candidate')};}
}

// Serve the exact, version-bound license and attribution to API/ICS users.
export async function loadDatasetAttribution(env,{timeoutMs=5000}={}) {
  try {
    const pin=datasetPin(env),m=await readManifest(pin,timeoutMs);
    return await deadline(async()=>{
      const o=await pin.bucket.get(`datasets/${pin.version}/attribution.txt`);
      assert(o&&typeof o.text==='function','missing attribution');
      if(typeof o.size==='number')assert(o.size<=MAX_MANIFEST_BYTES,'oversized attribution');
      const text=await o.text();
      assert(new TextEncoder().encode(text).length<=MAX_MANIFEST_BYTES&&await sha256(text)===m.attributionSha256,'attribution integrity mismatch');
      return text;
    },timeoutMs);
  }catch{return null;}
}
