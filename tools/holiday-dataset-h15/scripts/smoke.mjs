// Read-only GET smoke check. Run only against an explicitly approved preview
// or production URL after it is deployed. No remote configuration mutations.
import {readFile} from 'node:fs/promises';
import {assert,isVersion,legacyUid} from '../lib/contract.mjs';
import {validateInventory,reviewScopeUids} from '../lib/release.mjs';
import {checkOfficial} from '../lib/generator.mjs';
const [base,version,inventoryPath,reviewDir]=process.argv.slice(2);
assert(base&&isVersion(version)&&inventoryPath&&reviewDir,'usage: node scripts/smoke.mjs BASE_URL VERSION REVIEWED_INVENTORY REVIEWS_DIR');
const origin=new URL(base);assert(['https:','http:'].includes(origin.protocol)&&!origin.username&&!origin.password&&origin.pathname==='/'&&!origin.search&&!origin.hash,'explicit origin required');
const inventory=validateInventory(JSON.parse(await readFile(inventoryPath,'utf8'))),checks=JSON.parse(await readFile(new URL('../config/official-checks.json',import.meta.url),'utf8'));
async function get(path){return fetch(new URL(path,origin),{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});}
async function json(path){const r=await get(path);assert(r.ok,`${path}: HTTP ${r.status}`);return r.json();}
const countries=await json('/api/countries');assert(countries.source==='dataset'&&countries.datasetVersion===version,'country-list version mismatch');assert(inventory.every(c=>countries.countries.some(x=>x.code===c.code)),'country list shrunk');
const attr=await get('/api/holiday-dataset/attribution');assert(attr.ok,'attribution unavailable');const attribution=await attr.text();assert(attribution.includes('Attribution-ShareAlike 3.0')&&attribution.includes(version),'attribution version/license mismatch');
for(const code of ['US','GB','JP']) for(const year of [2015,2019,2027,2035]){
 const review=JSON.parse(await readFile(`${reviewDir}/${code}/${year}.json`,'utf8'));
 for(const scope of ['public','all']){
  const data=await json(`/api/holidays?country=${code}&year=${year}&scope=${scope}`);
  assert(data.qualityByCountry?.[code]?.status==='complete'&&data.qualityByCountry[code].datasetVersion===version&&data.holidays?.length,`${code}/${year}/${scope}: incomplete/version mismatch`);
  if(scope==='all')assert(checkOfficial({country:code,year,holidays:data.holidays},checks).every(c=>c.passed),`${code}/${year}: official sample mismatch`);
  else assert(data.holidays.every(h=>h.scope==='public'),'public API returned extended holiday');
  const feed=await get(`/api/holidays.ics?country=${code}&year=${year}&years=1&scope=${scope}`);
  assert(feed.ok&&feed.headers.get('content-type')?.includes('text/calendar'),`${code}/${year}/${scope}: ICS not complete`);
  const text=(await feed.text()).replace(/\r?\n[ \t]/g,'');assert(text.includes('BEGIN:VCALENDAR')&&text.includes('END:VCALENDAR'),'bad ICS framing');
  const uids=[...text.matchAll(/^UID:(.*)\r?$/gm)].map(m=>m[1].trim());assert(uids.length>0&&new Set(uids).size===uids.length,'empty/duplicate ICS UID');
  assert(data.holidays.every(h=>uids.includes(legacyUid(h)))&&uids.length===data.holidays.length,'API vs ICS identity mismatch');
  reviewScopeUids(review,data.holidays,scope);
  console.log(`PASS ${code}/${year}/${scope} (${uids.length} UIDs)`);
 }
}
console.log(`PASS ${origin.origin} release ${version} (read-only sample; not whole-world audit)`);
