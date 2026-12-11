import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateCountryYear,appendH1Observances,applyCorrections,checkOfficial} from '../lib/generator.mjs';
import {makeRelease,reviewCandidate,validateManifest} from '../lib/release.mjs';
import {loadDatasetCountryYear,loadDatasetCountries,datasetCacheKey,previewCandidate,loadDatasetAttribution} from '../lib/worker-dataset.mjs';
import {canonicalJson,sha256,legacyUid,validateRows,MIN_YEAR,MAX_YEAR} from '../lib/contract.mjs';
// Synthetic engine. Dates below are fixed official cross-check samples, not
// claims of having executed date-holidays. Exercise the actual engine adapter.
const row=(date,name,rule=name,extra={})=>({date:`${date} 00:00:00`,name,rule,type:'public',...extra});
class FixtureEngine {
  constructor(country,state,region,opts){this.country=country;this.state=state;this.region=region;this.english=!!opts?.languages?.includes('en');}
  getCountries(){return {US:'United States',JP:'Japan',GB:'United Kingdom'};}
  getStates(c){return c==='GB'?{ENG:'England',SCT:'Scotland',NIR:'Northern Ireland',WLS:'Wales'}:c==='US'?{NC:'North Carolina',CA:'California'}:undefined;}
  getRegions(c,s){return c==='US'&&s==='CA'?{LA:'Los Angeles'}:undefined;}
  getHolidays(y){
    const l=[row(`${y}-01-01`,'New Year\'s Day','01-01')];
    if(this.country==='US'){
      if(y===2027)l.push(row('2027-06-18','Juneteenth','06-19',{substitute:true}),row('2027-07-05','Independence Day','07-04',{substitute:true}),row('2027-12-24','Christmas Day','12-25',{substitute:true}));
      if(y===2022)l.push(row('2021-12-31',"New Year's Day (substitute day)",'01-01',{substitute:true}));
      if(this.state==='CA'&&this.region==='LA')l.push(row(`${y}-10-10`,'Example local day','10-10'));
    }
    if(this.country==='JP'){
      if(y===2019)l.push(row('2019-05-06',this.english?'Children\'s Day (substitute day)':'振替休日','05-05',{substitute:true}));
      if(y===2027)l.push(row('2027-03-22',this.english?'Spring Equinox Day (substitute day)':'振替休日','equinox',{substitute:true}));
    }
    if(this.country==='GB'&&y===2027){
      if(this.state==='SCT')l.push(row('2027-01-04','New Year (substitute day)','01-02',{substitute:true}),row('2027-08-02','Summer Bank Holiday','aug1'));
      if(this.state==='ENG'||this.state==='WLS'||this.state==='NIR')l.push(row('2027-08-30','Summer Bank Holiday','aug-last'));
      if(this.state==='NIR')l.push(row('2027-03-17',"St Patrick's Day",'03-17'));
    }
    return l;
  }
}
const candidate=(c,y)=>appendH1Observances(generateCountryYear(FixtureEngine,c,y),[]);
const scopeReview=(rows,oldUids)=>({previousUidReference:'fixture old snapshot',previousSnapshotAuthorized:true,previousSnapshotComplete:true,previousUids:oldUids,additionsReviewed:true,approvedAddedUids:rows.map(legacyUid).filter(uid=>!oldUids.includes(uid))});
const review=async(c,oldUids=c.holidays.map(legacyUid))=>{
  const publicRows=c.holidays.filter(h=>h.scope==='public');
  return {country:c.country,year:c.year,candidateSha256:await sha256(canonicalJson(c)),approved:true,reviewer:'TEST FIXTURE',references:['fixture only'],coverageVerified:true,localNamesVerified:true,regionsVerified:true,observedDatesVerified:true,licenseVerified:true,issuesResolved:true,dateAuthority:'rule-calculated',uidScopes:{public:scopeReview(publicRows,oldUids.filter(uid=>publicRows.some(h=>legacyUid(h)===uid))),all:scopeReview(c.holidays,oldUids)}};
};
const checks=JSON.parse(await readFile(new URL('../config/official-checks.json',import.meta.url),'utf8'));
const inventory={reviewed:true,reference:'TEST inventory',reviewer:'TEST',countries:['US','GB','JP'].map(code=>({code,name:code,popular:true}))};
const licenseReview={approved:true,reference:'TEST license review',reviewer:'TEST',dataLicense:'CC-BY-SA-3.0',codeLicense:'ISC',attributionVerified:true,redistributionVerified:true};
async function fixtureRelease(version='fixture-1',overrides={}){
  const objects=new Map();
  const licenseText='TEST license text only',packageLicense='(ISC AND CC-BY-3.0)';
  const dependencyLock=canonicalJson({packages:{'':{dependencies:{'date-holidays':'3.26.0'}},'node_modules/date-holidays':{version:'3.26.0',integrity:'sha512-fixture',license:packageLicense}}});
  const candidateRun={repoHead:'a'.repeat(40),lockSha256:await sha256(dependencyLock),licenseSha256:await sha256(licenseText),auditSha256:'b'.repeat(64)};
  const entries=[];
  for(const {code} of inventory.countries)for(let year=MIN_YEAR;year<=MAX_YEAR;year++)entries.push({country:code,year,status:'candidate',sha256:await sha256(canonicalJson(candidate(code,year)))});
  const candidateAudit={...candidateRun,schema:'ghc-candidate-audit-v1',scope:'candidate-only',sourceVersion:'3.26.0',releaseEligible:0,expectedCountryYears:entries.length,entries};
  const readReview=overrides.readReview??((c,y)=>review(candidate(c,y)));
  const r=await makeRelease({version,inventory,popularCodes:['US','GB','JP'],licenseText,dependencyLock,licenseReview:{...licenseReview,packageLicense,candidateRun},candidateAudit,readCandidate:(c,y)=>candidate(c,y),readOfficialChecks:c=>checkOfficial(c,checks),writeShard:async(p,t)=>objects.set(p,t),...overrides,readReview:async(c,y)=>{const value=await readReview(c,y);return value?{candidateRun,...value}:value;}});
  if(r.manifest){objects.set(`datasets/${version}/manifest.json`,r.text);objects.set(`datasets/${version}/attribution.txt`,r.attributionText);}
  return {...r,objects,version};
}
const makeBucket=(r,fn)=>({get:async p=>{if(fn)return fn(p);const t=r.objects.get(p);return t===undefined?null:{size:Buffer.byteLength(t),text:async()=>t};}});
const env=(r,bucket=makeBucket(r))=>({HOLIDAY_DATASET:bucket,HOLIDAY_DATASET_VERSION:r.version,HOLIDAY_DATASET_MANIFEST_SHA256:r.digest});
const makeCache=()=>{const m=new Map();return {m,match:async r=>m.get(r.url)?.clone(),put:async(r,v)=>m.set(r.url,v.clone())};};
test('pinned country inventory contains all 56 H1 curated codes',async()=>{const c=JSON.parse(await readFile(new URL('../config/countries.json',import.meta.url),'utf8'));assert.equal(c.ruleCountries.split(' ').length,199);assert.equal(c.h1Popular.split(' ').length,56);assert(c.h1Popular.split(' ').every(x=>c.ruleCountries.split(' ').includes(x)));});
test('all nine fixed official samples cross-check against synthetic engine',()=>{let result=[];for(const key of new Set(checks.map(c=>`${c.country}/${c.year}`))){const [c,y]=key.split('/');result.push(...checkOfficial(candidate(c,+y),checks));}assert.equal(result.length,9);assert(result.every(c=>c.passed));});
test('local names retained separately, Japanese substitute flag true',()=>{const h=candidate('JP',2027).holidays.find(h=>h.date==='2027-03-22');assert.equal(h.localName,'振替休日');assert.equal(h.substitute,true);assert.equal(h.global,true);});
test('GB regional holiday never promoted to nationwide',()=>{const h=candidate('GB',2027).holidays.find(h=>h.date==='2027-08-02');assert.equal(h.global,false);assert.deepEqual(h.subdivisionCodes,['GB-SCT']);assert.deepEqual(h.jurisdictions,['GB/SCT']);});
test('GB shared regional event covers England, Wales and NI, not Scotland',()=>{const h=candidate('GB',2027).holidays.find(h=>h.date==='2027-08-30');assert.deepEqual(h.subdivisionCodes,['GB-ENG','GB-NIR','GB-WLS']);});
test('nested regional rule preserved without falsely labeling entire state',()=>{const h=candidate('US',2027).holidays.find(h=>h.date==='2027-10-10');assert.deepEqual(h.jurisdictions,['US/CA/LA']);assert.deepEqual(h.subdivisionCodes,[]);});
test('adjacent year observed date stored in actual date year',()=>{assert(candidate('US',2021).holidays.some(h=>h.date==='2021-12-31'&&h.substitute));assert(!candidate('US',2022).holidays.some(h=>h.date==='2021-12-31'));});
test('2015 and 2035 remain in generator range',()=>{for(const year of [2015,2035])assert(candidate('JP',year).holidays.every(h=>h.date.startsWith(String(year))));});
test('missing engine country is unsupported candidate, not complete',()=>assert.equal(generateCountryYear(FixtureEngine,'ZZ',2027).status,'unsupported'));
test('unexpected engine type fails closed',()=>{class Bad extends FixtureEngine{getHolidays(y){return [row(`${y}-01-01`,'Test','01-01',{type:'unknown'})];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/unknown/);});
test('invalid engine date fails closed',()=>{class Bad extends FixtureEngine{getHolidays(y){return [row(`${y}-02-30`,'Bad')];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/invalid engine date/);});
test('empty dataset fails closed',()=>{class Bad extends FixtureEngine{getHolidays(){return [];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/empty/);});
test('local language record mismatch is not silently joined',()=>{class Bad extends FixtureEngine{getHolidays(y){return this.english?[row(`${y}-01-01`,'Test','a')]:[row(`${y}-01-01`,'Test','b')];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/unmatched/);});
test('H1 calculated observances preserved and collisions flagged',()=>{const c=generateCountryYear(FixtureEngine,'JP',2027),ext={date:'2027-06-21',name:'Summer Solstice',localName:'夏至',countryCode:'JP',type:'seasonal',scope:'extended',source:'astronomical-calculation'};const x=appendH1Observances(c,[ext]);assert(x.h1ObservancesIncluded);assert(x.holidays.some(h=>h.source==='astronomical-calculation'&&h.localName==='夏至'));});
test('official correction must bind original digest and redistribution review',async()=>{const c=candidate('JP',2027),x={country:'JP',year:2027,baseSha256:await sha256(canonicalJson(c)),reference:'fixture source',reviewer:'fixture',license:'fixture',redistributionApproved:true,holidays:c.holidays};assert((await applyCorrections(c,x)).correction);await assert.rejects(()=>applyCorrections(c,{...x,baseSha256:'bad'}),/base mismatch/);await assert.rejects(()=>applyCorrections(c,{...x,redistributionApproved:false}),/unapproved/);});
test('candidate preview is always partial',()=>assert.equal(previewCandidate(candidate('US',2027)).quality.status,'partial'));
test('invalid candidate preview unavailable',()=>assert.equal(previewCandidate({country:'US',year:2027,holidays:[]}).quality.status,'unavailable'));
test('duplicate legacy UID rejected',()=>{const c=candidate('JP',2027);assert.throws(()=>validateRows([...c.holidays,c.holidays[0]],'JP',2027),/duplicate UID/);});
test('legacy UID exact H1 format and country separation',()=>{assert.equal(legacyUid({date:'2027-07-05',name:'Independence Day',countryCode:'US'}),'20270705-Independence%20Day-US@global-holiday-calendar');});
test('unreviewed candidate cannot release',async()=>{const c=candidate('US',2027);await assert.rejects(()=>reviewCandidate(c,null,'US',2027),/review/);});
test('H1 observance provenance required',async()=>{const c=generateCountryYear(FixtureEngine,'US',2027);await assert.rejects(()=>reviewCandidate(c,{},'US',2027),/observances/);});
test('digest binds coverage to exact data fields',async()=>{const c=candidate('US',2027),r=await review(c);c.holidays[0].localName='changed';await assert.rejects(()=>reviewCandidate(c,r,'US',2027),/mismatched/);});
test('old UID deletion blocks release',async()=>{const c=candidate('JP',2027),r=await review(c);for(const scope of ['public','all'])r.uidScopes[scope].previousUids.push('20270101-Old%20Name-JP@global-holiday-calendar');await assert.rejects(()=>reviewCandidate(c,r,'JP',2027),/legacy UID loss/);});
test('new UID additions explicitly reviewed and exact',async()=>{const c=candidate('US',2027),r=await review(c,[legacyUid(c.holidays[0])]);r.uidScopes.all.approvedAddedUids=[];await assert.rejects(()=>reviewCandidate(c,r,'US',2027),/additions mismatch/);});
test('no prior UID data requires explicit justification',async()=>{const c=candidate('US',2027),r=await review(c,[]);await assert.rejects(()=>reviewCandidate(c,r,'US',2027),/missing prior/);for(const scope of ['public','all'])r.uidScopes[scope].noPreviousUidsReason='fixture only, no prior subscription';assert.equal((await reviewCandidate(c,r,'US',2027)).status,'complete');});
test('missing legal source permission blocks release',async()=>{const c=candidate('US',2027),r=await review(c);r.uidScopes.public.previousSnapshotAuthorized=false;await assert.rejects(()=>reviewCandidate(c,r,'US',2027),/lawful/);});
test('public to extended transition loses public UID even when all feed is unchanged',async()=>{
  const c=candidate('US',2027),r=await review(c);
  const holiday=c.holidays.find(h=>h.scope==='public');
  holiday.type='observance';holiday.scope='extended';
  r.candidateSha256=await sha256(canonicalJson(c));
  await assert.rejects(()=>reviewCandidate(c,r,'US',2027),/legacy UID loss \(public\)/);
});
test('public additions need separate approval even when all UIDs are reviewed',async()=>{
  const c=candidate('US',2027),r=await review(c);
  r.uidScopes.public.previousUids.pop();
  await assert.rejects(()=>reviewCandidate(c,r,'US',2027),/UID additions mismatch \(public\)/);
});
test('release rejects substituted lock, license, and unaudited candidate run',async()=>{
  await assert.rejects(()=>fixtureRelease('x',{dependencyLock:'{}'}),/dependency lock/);
  await assert.rejects(()=>fixtureRelease('x',{licenseText:'different license'}),/lock\/license mismatch/);
  await assert.rejects(()=>fixtureRelease('x',{candidateAudit:null}),/inspected candidate run/);
  const r=await fixtureRelease('x',{readReview:async(c,y)=>({...await review(candidate(c,y)),candidateRun:{repoHead:'c'.repeat(40)}})});
  assert.equal(r.manifest,null);assert(r.gaps.every(g=>g.reason.includes('coverage review not bound')));
  const mix=await fixtureRelease('x',{readCandidate:(c,y)=>{const x=candidate(c,y);x.holidays[0].localName+=' altered';return x;}});
  assert.equal(mix.manifest,null);assert(mix.gaps.every(g=>g.reason.includes('candidate not part of audited run')));
});
test('full fixture release spans all inventory countries and years',async()=>{const r=await fixtureRelease();assert.equal(r.gaps.length,0);assert.equal(Object.keys(r.manifest.entries).length,3*21);assert.equal(r.objects.size,65);assert(validateManifest(r.manifest,r.version));});
test('inventory narrowing, date range narrowing, license gate fail',async()=>{await assert.rejects(()=>fixtureRelease('a',{popularCodes:['US','ZZ']}),/omitted/);await assert.rejects(()=>fixtureRelease('a',{years:[2027,2035]}),/full year/);await assert.rejects(()=>fixtureRelease('a',{licenseReview:{}}),/license/);});
test('one missing year blocks manifest publication',async()=>{const r=await fixtureRelease('x',{readReview:async(c,y)=>y===2035&&c==='JP'?undefined:review(candidate(c,y))});assert.equal(r.manifest,null);assert.equal(r.gaps.length,1);assert.equal(r.gaps[0].year,2035);});
test('sample check failure blocks release',async()=>{const r=await fixtureRelease('x',{readOfficialChecks:c=>c.country==='US'&&c.year===2027?[{passed:false}]:[]});assert.equal(r.manifest,null);assert.equal(r.gaps.length,1);});
test('R2 manifest loads complete pinned country list',async()=>{const r=await fixtureRelease(),x=await loadDatasetCountries(env(r));assert.equal(x.source,'dataset');assert.deepEqual(x.countries.map(c=>c.code),['GB','JP','US']);});
test('R2 returns normalized verified complete data with no vendor fetch',async()=>{const r=await fixtureRelease(),e=env(r),x=await loadDatasetCountryYear(e,'JP',2027);assert.equal(x.quality.status,'complete');assert(x.holidays.some(h=>h.date==='2027-03-22'));});
test('missing pin or manifest yields unavailable, not valid empty',async()=>{assert.equal((await loadDatasetCountryYear({},'US',2027)).quality.status,'unavailable');const r=await fixtureRelease();r.objects.delete(`datasets/${r.version}/manifest.json`);assert.equal((await loadDatasetCountries(env(r))).source,'unavailable');});
test('missing shard or invalid JSON does not populate cache',async()=>{const r=await fixtureRelease(),p=`datasets/${r.version}/holidays/US/2027.json`,c=makeCache();r.objects.delete(p);assert.equal((await loadDatasetCountryYear(env(r),'US',2027,{cache:c})).quality.status,'unavailable');r.objects.set(p,'{}');assert.equal((await loadDatasetCountryYear(env(r),'US',2027,{cache:c})).quality.status,'unavailable');assert.equal(c.m.size,0);});
test('digest mismatch in manifest rejected',async()=>{const r=await fixtureRelease(),e=env(r);e.HOLIDAY_DATASET_MANIFEST_SHA256='a'.repeat(64);assert.equal((await loadDatasetCountryYear(e,'US',2027)).quality.status,'unavailable');});
test('unreleased country is unsupported, not falsely complete',async()=>{const r=await fixtureRelease();assert.equal((await loadDatasetCountryYear(env(r),'ZZ',2027)).quality.status,'unsupported');});
test('version change cannot read previous complete cache key',async()=>{const a=await fixtureRelease('a'),b=await fixtureRelease('b'),cache=makeCache();assert.equal((await loadDatasetCountryYear(env(a),'US',2027,{cache})).quality.status,'complete');b.objects.delete('datasets/b/holidays/US/2027.json');assert.equal((await loadDatasetCountryYear(env(b),'US',2027,{cache})).quality.status,'unavailable');assert.equal(cache.m.size,1);});
test('corrupt cache recovered from immutable R2 shard',async()=>{const r=await fixtureRelease(),e=env(r),c=makeCache(),key=datasetCacheKey({version:r.version,digest:r.digest},'US',2027);c.m.set(key,new Response('broken'));assert.equal((await loadDatasetCountryYear(e,'US',2027,{cache:c})).quality.status,'complete');assert.notEqual(await c.m.get(key).text(),'broken');});
test('verified cache survives transient R2 shard failure without cross-version fallback',async()=>{const r=await fixtureRelease(),e=env(r),c=makeCache();await loadDatasetCountryYear(e,'US',2027,{cache:c});r.objects.delete(`datasets/${r.version}/holidays/US/2027.json`);assert.equal((await loadDatasetCountryYear(e,'US',2027,{cache:c})).quality.status,'complete');});
test('R2 timeout returns unavailable and late response never populates cache',async()=>{const r=await fixtureRelease(),normal=makeBucket(r),bucket={get:async p=>p.endsWith('manifest.json')?normal.get(p):new Promise(resolve=>setTimeout(()=>resolve(normal.get(p)),50))},c=makeCache();const x=await loadDatasetCountryYear(env(r,bucket),'US',2027,{cache:c,timeoutMs:10});assert.equal(x.quality.status,'unavailable');await new Promise(resolve=>setTimeout(resolve,60));assert.equal(c.m.size,0);});
test('R2 outage rejects instead of producing empty successful list',async()=>{const r=await fixtureRelease(),e=env(r,{get:async()=>{throw new Error('outage');}});assert.equal((await loadDatasetCountryYear(e,'US',2027)).quality.status,'unavailable');assert.equal((await loadDatasetCountries(e)).source,'unavailable');});
test('manifest must contain every declared country-year',async()=>{const r=await fixtureRelease();delete r.manifest.entries['US/2035'];assert.throws(()=>validateManifest(r.manifest,r.version),/incomplete manifest/);});

test('attribution is tied to immutable manifest and contains license and source',async()=>{const r=await fixtureRelease(),e=env(r),text=await loadDatasetAttribution(e);assert(text.includes('date-holidays 3.26.0'));assert(text.includes('https://creativecommons.org/licenses/by-sa/3.0/'));r.objects.set(`datasets/${r.version}/attribution.txt`,'tampered');assert.equal(await loadDatasetAttribution(e),null);});
test('unreviewed candidate must never produce a full release manifest',async()=>{const r=await fixtureRelease('unreviewed',{readReview:()=>undefined});assert.equal(r.manifest,null);assert.equal(r.gaps.length,63);});
