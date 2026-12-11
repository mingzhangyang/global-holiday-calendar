import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {canonicalJson, sha256, SCHEMA, SOURCE, SOURCE_VERSION, LICENSE, MIN_YEAR, MAX_YEAR, legacyUid, diffUids} from '../lib/contract.mjs';
import {checkOfficial} from '../lib/generator.mjs';
import {stageCorrection} from '../lib/correction-evidence.mjs';

const config = JSON.parse(await readFile(new URL('../config/countries.json', import.meta.url), 'utf8'));
const checks = JSON.parse(await readFile(new URL('../config/official-checks.json', import.meta.url), 'utf8'));
const script = fileURLToPath(new URL('../scripts/release.mjs', import.meta.url));
const packageLicense = '(ISC AND CC-BY-3.0)';
const repoHead = 'a'.repeat(40);
const writeJson = (file, value) => writeFile(file, canonicalJson(value));
const names = ['Children substitute', 'Equinox', 'New Year', 'St Patrick', 'Summer', 'Juneteenth', 'Independence', 'Christmas'];
const holiday = (country, date, name, state, substitute = false) => ({countryCode:country, date, name, localName:name, scope:'public', type:'public', global:!state, substitute, jurisdictions:[state?`${country}/${state}`:country], subdivisionCodes:state?[`${country}-${state}`]:[], source:SOURCE, sourceVersion:SOURCE_VERSION, providerType:'public', rules:[date.slice(5)], localNameVariants:{[state?`${country}/${state}`:country]:name}});
const scopeReview = (before, after) => ({previousUidReference:'synthetic snapshot only',previousSnapshotAuthorized:true,previousSnapshotComplete:true,previousUids:before.map(legacyUid),additionsReviewed:true,approvedAddedUids:diffUids(before.map(legacyUid),after).added});

// This is intentionally fictional data and approval, kept inside temporary
// test directories. All advertised fixture country-years have real shards;
// remaining catalog rows are explicit unavailable entries, never approvals.
export async function createReleaseFixture(dir, {corrected = false, reviews = false} = {}) {
  const directory = join(dir,'cand'), reviewDir = join(dir,'reviews');
  await mkdir(join(directory,'candidates'),{recursive:true});
  await mkdir(reviewDir);
  const lock = canonicalJson({packages:{'':{dependencies:{'date-holidays':SOURCE_VERSION}},'node_modules/date-holidays':{version:SOURCE_VERSION,integrity:'sha512-syntheticFixtureOnly',license:packageLicense}}});
  const license = 'synthetic upstream license, not real authorization';
  await writeFile(join(directory,'UPSTREAM-LICENSE.txt'),license);
  await writeFile(join(directory,'dependency-lock.json'),lock);
  const pinned = config.ruleCountries.split(' '), popular = config.h1Popular.split(' ');
  const results = [], officialChecks = [], pending = [];
  for(const country of pinned){
    await mkdir(join(directory,'candidates',country));
    if(reviews&&popular.includes(country)) await mkdir(join(reviewDir,country));
    for(let year=MIN_YEAR;year<=MAX_YEAR;year++){
      const samples = checks.filter(c=>c.country===country&&c.year===year);
      if(!popular.includes(country)){
        results.push({country,year,status:'unavailable',reason:'synthetic fixture outside advertised inventory'});
        officialChecks.push(...samples.map(c=>({...c,passed:false})));
        continue;
      }
      const rows = [holiday(country,`${year}-01-01`,'Fixture holiday')];
      const sampleRows = samples.map(c=>holiday(country,c.date,names.find(n=>new RegExp(c.namePattern,'i').test(n)),c.state,c.substitute===true));
      const isCorrection = corrected&&country==='US'&&year===2027;
      const official = isCorrection?sampleRows.find(h=>h.name==='Juneteenth'):undefined;
      rows.push(...sampleRows.filter(h=>h!==official));
      const jurisdictionInventory = [...new Set([country,...sampleRows.flatMap(h=>h.jurisdictions)])];
      const raw = {schema:SCHEMA,country,year,status:'candidate',source:SOURCE,sourceVersion:SOURCE_VERSION,license:LICENSE,h1ObservancesIncluded:true,jurisdictionInventory,issues:[],holidays:rows};
      let candidate=raw, correction;
      if(isCorrection){
        const {sourceVersion,providerType,rules,localNameVariants,...officialRow}=official;
        const patch={country,year,baseSha256:await sha256(canonicalJson(raw)),reference:'synthetic official source',reviewer:'fixture reviewer',license:'synthetic correction license',redistributionApproved:true,holidays:[...rows,{...officialRow,source:'official-fixture'}]};
        const staged=await stageCorrection(directory,raw,Buffer.from(JSON.stringify(patch,null,2)+'\n'));
        candidate=staged.candidate;correction=staged.evidence;
      }
      const text=canonicalJson(candidate), candidateSha256=await sha256(text);
      await writeFile(join(directory,'candidates',country,`${year}.json`),text);
      results.push({country,year,status:'candidate',holidayCount:candidate.holidays.length,issues:candidate.issues,sha256:candidateSha256,...(correction?{correction}:{})});
      officialChecks.push(...checkOfficial(candidate,checks));
      if(reviews) pending.push({country,year,candidateSha256,raw,candidate});
    }
  }
  const summary=Object.fromEntries(['candidate','unsupported','unavailable'].map(s=>[s,results.filter(x=>x.status===s).length]));
  const report={sourceVersion:SOURCE_VERSION,repoHead,lockSha256:await sha256(lock),licenseSha256:await sha256(license),candidateCountryCount:pinned.length,ruleFileCount:pinned.length,engineCountryCount:pinned.length,catalogMissing:[],catalogAdded:[],popularMissing:[],oldInventoryMissing:[],results,summary,officialChecks,releaseEligible:0};
  const auditText=canonicalJson(report);
  await writeFile(join(directory,'audit.json'),auditText);
  const candidateRun={repoHead,lockSha256:report.lockSha256,licenseSha256:report.licenseSha256,auditSha256:await sha256(auditText)};
  const inventoryFile=join(dir,'inv.json'), licenseReviewFile=join(dir,'lic.json');
  await writeJson(inventoryFile,{reviewed:true,reference:'synthetic inventory',reviewer:'fixture reviewer',countries:popular.map(code=>({code,name:code,popular:true}))});
  const licenseReview={approved:true,reference:'synthetic review',reviewer:'fixture reviewer',dataLicense:LICENSE,codeLicense:'ISC',attributionVerified:true,redistributionVerified:true,packageLicense,candidateRun};
  await writeJson(licenseReviewFile,licenseReview);
  for(const {country,year,candidateSha256,raw,candidate} of pending){
    const pub=rows=>rows.filter(h=>h.scope==='public');
    await writeJson(join(reviewDir,country,`${year}.json`),{country,year,candidateSha256,candidateRun,approved:true,reviewer:'fixture reviewer',references:['synthetic review'],coverageVerified:true,localNamesVerified:true,regionsVerified:true,observedDatesVerified:true,licenseVerified:true,issuesResolved:true,dateAuthority:candidate.correction?'mixed':'rule-calculated',uidScopes:{public:scopeReview(pub(raw.holidays),pub(candidate.holidays)),all:scopeReview(raw.holidays,candidate.holidays)}});
  }
  return {directory,config,checks,report,licenseReviewFile,licenseReview,reviewDir,runRelease:(name='out')=>spawnSync(process.execPath,[script,'v1',directory,inventoryFile,reviewDir,licenseReviewFile,join(dir,name)],{encoding:'utf8'})};
}
