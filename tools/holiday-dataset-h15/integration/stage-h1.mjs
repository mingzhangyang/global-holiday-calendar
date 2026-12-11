// Builds an isolated overlay from the exact reviewed H1 files. Does not
// modify the checkout, create a branch, push, deploy, or activate a dataset.
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {assert} from '../lib/contract.mjs';
const expected={
 'worker/holidays.js':'285424bc901f458aa2771f58a040b5f463530074',
 'worker/country-list.js':'e029c5c3fb997ee4fc7fba78e85fa7181c6e8709',
 'worker/countries.js':'5f0f42349efcb7bf5db989d227942b588cbe93e8',
 'worker/observances.js':'4d62577734c822014c6cc64fc43e39bca5ab92de',
 'worker/index.js':'59710f480ad9834d113b159ffcb4d5d6f2801bd2',
 'worker/ics.js':'25f7c1bfe59ca170f6be43b2043061774a62268a',
 'worker/search.js':'f0d1bfa5c43dd20dc2935565f2f623182a73938f',
 'src/services/countryService.ts':'aec25e9ef62c139a280524079ba85f976c46b644',
 'src/services/holidayApi.ts':'6e9144fcddda258d64d44a9f1cc6e2afc5f46bbc',
 'src/types.ts':'1de2ff0de9314c88877bbfc27fd0ef69cff7c526'
};
function replaceOne(s,a,b){const i=s.indexOf(a);assert(i>=0&&s.indexOf(a,i+a.length)<0,`missing/ambiguous anchor: ${a.slice(0,80)}`);return s.slice(0,i)+b+s.slice(i+a.length);}
function replaceSpan(s,a,b,replacement){const start=s.indexOf(a),end=s.indexOf(b,start+a.length);assert(start>=0&&end>start,`missing span: ${a}`);return s.slice(0,start)+replacement+s.slice(end);}
export function transform(path,s){
 if(path==='worker/holidays.js'){
   s=replaceOne(s,', isValidCountryCode,',',');
   s=replaceOne(s,"import { getCulturalObservances } from './observances.js';","import { loadDatasetCountryYear } from './dataset/worker-dataset.mjs';");
   for(const name of ['getScopeForType','hasRecognizedHolidayType','normalizeHolidayType','normalizeNagerType'])s=replaceOne(s,`  ${name},\n`,'');
   s=replaceOne(s,"const CACHE_VERSION = '6';\n",'');
   s=replaceSpan(s,'export async function getCountryHolidayData(','export async function getCountryHolidays(',`export async function getCountryHolidayData(year, countryCode, env) {
  const code = getCountryCode(countryCode);
  const result = await loadDatasetCountryYear(env, code, year, { cache: globalThis.caches?.default });
  return { ...result, holidays: result.holidays.map(h => withCulturalInfo(h, getCountryName(code))) };
}

`);
   s=replaceSpan(s,'async function fetchHolidays(','// \'complete\' means','');
   s=replaceSpan(s,'async function fetchFromNager(','function normalizeName(', '');
   assert(!s.includes('date.nager.at')&&!s.includes('calendarific.com/api'),'old holiday upstream still present');
   return s;
 }
 if(path==='worker/search.js'){
   s=replaceOne(s,"import { normalizeScopeParam } from '../shared/holiday-taxonomy.js';","import { normalizeScopeParam } from '../shared/holiday-taxonomy.js';\nimport { datasetPin } from './dataset/worker-dataset.mjs';");
   s=replaceOne(s,'  const cache = caches.default;',`  let pin;
  try { pin = datasetPin(env); }
  catch { return jsonResponse({ error: 'Dataset pin unavailable' }, 'no-store', 503); }
  const identity = { datasetVersion: pin.version, datasetManifestSha256: pin.digest };
  const cache = caches.default;`);
   s=replaceOne(s,'search?v=4&secondary=${Boolean(env?.CALENDARIFIC_API_KEY)}','search?v=5&dataset=${encodeURIComponent(pin.version)}&manifest=${pin.digest}');
   s=replaceSpan(s,'  const cached = await cache.match(cacheKey);','  const perCountry =',`  try {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const data = await cached.clone().json();
      if (data.datasetVersion === pin.version && data.datasetManifestSha256 === pin.digest &&
          data.query === query && data.year === year && data.scope === scope &&
          JSON.stringify(data.searchedCountries) === JSON.stringify(requested) &&
          Array.isArray(data.results) && requested.every(code => data.qualityByCountry?.[code]?.status === 'complete' && data.qualityByCountry[code].datasetVersion === pin.version)) {
        const response = new Response(cached.body, cached);
        Object.entries(CORS_HEADERS).forEach(([key, value]) => response.headers.set(key, value));
        return response;
      }
    }
  } catch { /* A stale, corrupt or unavailable cache must not block search. */ }

`);
   s=replaceOne(s,'      return { code, ...await getCountryHolidayData(year, code, env, ctx) };',`      const data = await getCountryHolidayData(year, code, env, ctx);
      if (data.quality.status === 'complete' && data.quality.datasetVersion !== pin.version) {
        return { code, holidays: [], quality: { status: 'unavailable' } };
      }
      return { code, ...data };`);
   return replaceOne(s,'  const response = jsonResponse({\n    query,','  const response = jsonResponse({\n    ...identity,\n    query,');
 }
 if(path==='worker/country-list.js'){
   return `import { CORS_HEADERS } from './holidays.js';
import { loadDatasetCountries } from './dataset/worker-dataset.mjs';
export async function handleCountries(request, env) {
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:CORS_HEADERS});
  if (request.method !== 'GET') return new Response(JSON.stringify({error:'Method not allowed'}),{status:405,headers:{...CORS_HEADERS,'Content-Type':'application/json','Cache-Control':'no-store'}});
  const data = await loadDatasetCountries(env);
  const ok = data.source === 'dataset';
  return new Response(JSON.stringify({...data,total:data.countries.length}),{status:ok?200:503,headers:{...CORS_HEADERS,'Content-Type':'application/json','Cache-Control':ok?'public, max-age=86400':'no-store'}});
}
`;
 }
 // Leave the old helper exported for the H1 baseline's direct unit tests.
 // It has no runtime callers after replacing handleCountries; remove it
 // and rewrite the legacy-provider tests during the formal integration.
 if(path==='worker/countries.js'||path==='worker/observances.js')return s;
 if(path==='src/services/countryService.ts'){
   s=replaceOne(s,"const STORAGE_KEY = 'country-list-v2';", "const STORAGE_KEY = `country-list-dataset-v1:${import.meta.env.VITE_HOLIDAY_DATASET_VERSION || 'unconfigured'}`;");
   return replaceOne(s,"data.source === 'nager'","data.source === 'dataset' && data.datasetVersion === import.meta.env.VITE_HOLIDAY_DATASET_VERSION");
 }
 if(path==='src/services/holidayApi.ts'){
   s=replaceOne(s,"const CACHE_STORAGE_PREFIX = 'holiday-cache-v4';", "const CACHE_STORAGE_PREFIX = `holiday-cache-dataset-v1:${import.meta.env.VITE_HOLIDAY_DATASET_VERSION || 'unconfigured'}`;");
   s=replaceOne(s,'const quality = readQuality(data.qualityByCountry?.[code]);',`const quality = readQuality(data.qualityByCountry?.[code]);
    if (quality.status === 'complete' && (!import.meta.env.VITE_HOLIDAY_DATASET_VERSION || quality.datasetVersion !== import.meta.env.VITE_HOLIDAY_DATASET_VERSION)) {
      return { ...result, [code]: { quality: { status: 'unavailable' } } };
    }`);
   s=replaceOne(s,"if (!Array.isArray(data.results) || !data.qualityByCountry) throw new Error('Invalid search response');",`if (!Array.isArray(data.results) || !data.qualityByCountry) throw new Error('Invalid search response');
  const version = import.meta.env.VITE_HOLIDAY_DATASET_VERSION;
  const digest = import.meta.env.VITE_HOLIDAY_DATASET_MANIFEST_SHA256;
  if (!version || !digest || data.datasetVersion !== version || data.datasetManifestSha256 !== digest ||
      Object.values(data.qualityByCountry).some(value => {
        const quality = readQuality(value);
        return quality.status === 'complete' && quality.datasetVersion !== version;
      })) throw new Error('Search dataset identity mismatch');`);
   return s;
 }
 if(path==='worker/index.js'){
   s=replaceOne(s,"import { handleHolidays } from './holidays.js';","import { handleHolidays, CORS_HEADERS } from './holidays.js';\nimport { loadDatasetAttribution } from './dataset/worker-dataset.mjs';");
   return replaceOne(s,"    if (pathname === '/api/countries') {",`    if (pathname === '/api/holiday-dataset/attribution') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } });
      const text = await loadDatasetAttribution(env);
      return new Response(text ?? 'Attribution unavailable', { status: text ? 200 : 503, headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': text ? 'public, max-age=86400' : 'no-store' } });
    }

    if (pathname === '/api/countries') {`);
 }

 if(path==='src/types.ts'){
   s=replaceOne(s,'  global?: boolean;','  global?: boolean;\n  subdivisionCodes?: string[];\n  jurisdictions?: string[];\n  substitute?: boolean;\n  sourceVersion?: string;');
   return replaceOne(s,'export interface HolidayDataQuality {','export interface HolidayDataQuality {\n  datasetVersion?: string;\n  dateAuthority?: \'official\' | \'rule-calculated\' | \'mixed\';');
 }
 if(path==='worker/ics.js'){
   s=replaceOne(s,"import { compactDate, escapeIcsText, foldLine, nextDayCompact } from '../shared/ics-format.js';","import { compactDate, escapeIcsText, foldLine, nextDayCompact } from '../shared/ics-format.js';\nimport { legacyUid } from './dataset/contract.mjs';");
   s=replaceOne(s,'  const calendarName =',`  if (!holidays.length || new Set(holidays.map(legacyUid)).size !== holidays.length) {
    return new Response('Holiday data is incomplete. Please retry later.', { status: 503,
      headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600' } });
  }

  const calendarName =`);
   s=replaceOne(s,"    'X-PUBLISHED-TTL:PT24H',","    'X-WR-CALDESC:Derived holiday data from date-holidays (CC BY-SA 3.0). Attribution: https://holidays.orangely.xyz/api/holiday-dataset/attribution',\n    'X-PUBLISHED-TTL:PT24H',");
   return s;
 }
 throw new Error(`unknown path ${path}`);
}
async function main(){
 const [repoArg,outputArg]=process.argv.slice(2);
 assert(repoArg&&outputArg,'usage: node integration/stage-h1.mjs H1_CHECKOUT NEW_OVERLAY_DIRECTORY');
 const repo=resolve(repoArg),out=resolve(outputArg),inputs={};
 // Read and verify everything before producing an overlay. Git blob hashes
 // are checked against the actual connector-retrieved H1 head, not guessed.
 for(const [p,sha] of Object.entries(expected)){
   const bytes=await readFile(resolve(repo,p));const blob=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
   assert(blob===sha,`baseline changed: ${p}; rebase and inspect before staging`);inputs[p]=bytes.toString('utf8');
 }
 const outputs={};for(const [p,text] of Object.entries(inputs)){const next=transform(p,text);if(next!==text)outputs[p]=next;}
 await mkdir(out,{recursive:false});
 for(const [p,text] of Object.entries(outputs)){const f=resolve(out,p);await mkdir(dirname(f),{recursive:true});await writeFile(f,text,{flag:'wx'});}
 const lib=resolve(out,'worker/dataset');await mkdir(lib,{recursive:true});
 for(const name of ['contract.mjs','release.mjs','worker-dataset.mjs'])await copyFile(new URL(`../lib/${name}`,import.meta.url),resolve(lib,name));
 console.log('Isolated integration overlay created. No repository files modified. Full H1 test adaptation required.');
}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname)await main();
