import {SCHEMA,SOURCE,SOURCE_VERSION,LICENSE,assert,isCountry,isYear,isVersion,isDigest,nonempty,keyFor,sha256,canonicalJson,validateRows,diffUids,MIN_YEAR,MAX_YEAR} from './contract.mjs';
// The reviewer supplies the previous advertised inventory and every country/year
// review independently of the generator. Never derive approval from nonempty rows.
export function validateInventory(inventory) {
  assert(inventory?.reviewed===true&&nonempty(inventory.reference)&&nonempty(inventory.reviewer)&&Array.isArray(inventory.countries)&&inventory.countries.length>0,'old advertised inventory not independently reviewed');
  const codes=inventory.countries.map(x=>x.code);
  assert(codes.every(isCountry)&&new Set(codes).size===codes.length&&inventory.countries.every(x=>nonempty(x.name)&&typeof x.popular==='boolean'),'invalid country inventory');
  return inventory.countries;
}
export function candidateIdentity(candidate,country,year) {
  assert(candidate?.schema===SCHEMA&&candidate.country===country&&candidate.year===year&&candidate.source===SOURCE&&candidate.sourceVersion===SOURCE_VERSION&&candidate.license===LICENSE&&candidate.status==='candidate','invalid candidate identity');
  assert(Array.isArray(candidate.issues)&&candidate.issues.every(nonempty)&&candidate.h1ObservancesIncluded===true,'candidate lacks H1 observances or issues');
  validateRows(candidate.holidays,country,year);
  return candidate;
}
// Each existing subscription scope has its own independently reviewed UID contract.
export function reviewScopeUids(review, rows, scope) {
  assert(scope==='public'||scope==='all','invalid UID scope');
  const s=review?.uidScopes?.[scope];
  assert(nonempty(s?.previousUidReference)&&s.previousSnapshotAuthorized===true&&s.previousSnapshotComplete===true,`missing lawful complete old UID snapshot (${scope})`);
  assert(Array.isArray(s.previousUids)&&(s.previousUids.length>0||nonempty(s.noPreviousUidsReason)),`missing prior UIDs (${scope})`);
  const diff=diffUids(s.previousUids,scope==='public'?rows.filter(h=>h.scope==='public'):rows);
  assert(diff.removed.length===0,`legacy UID loss (${scope}): ${diff.removed.join(', ')}`);
  assert(s.additionsReviewed===true,`new UID additions not reviewed (${scope})`);
  assert(Array.isArray(s.approvedAddedUids)&&canonicalJson([...s.approvedAddedUids].sort())===canonicalJson(diff.added),`UID additions mismatch (${scope})`);
  return diff;
}
export function validateLockedDependency(text) {
  const lock=JSON.parse(text),pkg=lock.packages?.['node_modules/date-holidays'];
  assert(lock.packages?.['']?.dependencies?.['date-holidays']===SOURCE_VERSION&&pkg?.version===SOURCE_VERSION&&typeof pkg.integrity==='string'&&pkg.integrity.startsWith('sha512-')&&nonempty(pkg.license),'missing or mismatched dependency lock');
  return pkg;
}
function runIdentity(audit) {
  const {repoHead,lockSha256,licenseSha256,auditSha256}=audit??{};
  assert(typeof repoHead==='string'&&/^[a-f0-9]{40}$/.test(repoHead)&&[lockSha256,licenseSha256,auditSha256].every(isDigest),'invalid candidate run provenance');
  return {repoHead,lockSha256,licenseSha256,auditSha256};
}
export async function reviewCandidate(candidate,review,country,year) {
  candidateIdentity(candidate,country,year);
  const digest=await sha256(canonicalJson(candidate));
  assert(review?.country===country&&review.year===year&&review.candidateSha256===digest&&review.approved===true&&nonempty(review.reviewer)&&Array.isArray(review.references)&&review.references.length&&review.references.every(nonempty),'missing/mismatched independent coverage review');
  assert(review.coverageVerified===true&&review.localNamesVerified===true&&review.regionsVerified===true&&review.observedDatesVerified===true&&review.licenseVerified===true&&review.issuesResolved===true,'unverified data contract');
  assert(['official','rule-calculated','mixed'].includes(review.dateAuthority),'missing official vs calculated distinction');
  reviewScopeUids(review,candidate.holidays,'public');
  reviewScopeUids(review,candidate.holidays,'all');
  assert(review.uidScopes.public.previousUids.every(uid=>review.uidScopes.all.previousUids.includes(uid)),'inconsistent public/all prior snapshots');
  return {schema:SCHEMA,country,year,status:'complete',source:SOURCE,sourceVersion:SOURCE_VERSION,license:LICENSE,dateAuthority:review.dateAuthority,candidateSha256:digest,reviewReference:review.references,...(candidate.correction?{correction:candidate.correction}:{}),holidays:candidate.holidays};
}
export async function makeRelease({version,inventory,popularCodes=[],readCandidate,readReview,readOfficialChecks,licenseText,dependencyLock,licenseReview,candidateAudit,writeShard,years=[MIN_YEAR,MAX_YEAR]}) {
  assert(isVersion(version),'invalid release version');
  // No publication of a narrowed range, even if a caller uses a subset in tests.
  assert(years[0]===MIN_YEAR&&years[1]===MAX_YEAR&&years.length===2,'release must retain full year range');
  const countries=validateInventory(inventory);
  assert(popularCodes.every(code=>countries.some(c=>c.code===code)),'old curated country omitted');
  assert(nonempty(licenseText)&&nonempty(dependencyLock)&&licenseReview?.approved===true&&nonempty(licenseReview.reference)&&nonempty(licenseReview.reviewer)&&licenseReview.dataLicense===LICENSE&&licenseReview.codeLicense==='ISC'&&licenseReview.attributionVerified===true&&licenseReview.redistributionVerified===true,'license/dependency release gate not passed');
  const pkg=validateLockedDependency(dependencyLock);
  assert(candidateAudit?.schema==='ghc-candidate-audit-v1'&&candidateAudit.scope==='candidate-only'&&candidateAudit.sourceVersion===SOURCE_VERSION&&candidateAudit.releaseEligible===0&&Array.isArray(candidateAudit.entries)&&candidateAudit.entries.length===candidateAudit.expectedCountryYears,'missing independently inspected candidate run');
  const candidateRun=runIdentity(candidateAudit);
  assert(candidateRun.lockSha256===await sha256(dependencyLock)&&candidateRun.licenseSha256===await sha256(licenseText),'candidate run lock/license mismatch');
  assert(canonicalJson(licenseReview.candidateRun??null)===canonicalJson(candidateRun)&&licenseReview.packageLicense===pkg.license,'license review not bound to candidate run and package license');
  const audited=new Map(candidateAudit.entries.map(e=>[keyFor(e.country,e.year),e]));
  assert(audited.size===candidateAudit.entries.length,'duplicate candidate audit entries');
  const manifest={schema:SCHEMA,version,status:'release',source:SOURCE,sourceVersion:SOURCE_VERSION,license:LICENSE,candidateRun,packageLicense:pkg.license,licenseSha256:candidateRun.licenseSha256,lockSha256:candidateRun.lockSha256,licenseReviewReference:licenseReview.reference,inventoryReference:inventory.reference,countries:[...countries].sort((a,b)=>a.code.localeCompare(b.code)),minYear:MIN_YEAR,maxYear:MAX_YEAR,entries:{}};
  const gaps=[], correctionNotices=new Set();
  for(const {code} of manifest.countries) for(let year=MIN_YEAR;year<=MAX_YEAR;year++){
    const key=keyFor(code,year);
    try {
      const candidate=await readCandidate(code,year),review=await readReview(code,year);
      const entry=audited.get(key);
      assert(entry?.status==='candidate'&&entry.sha256===await sha256(canonicalJson(candidate)),'candidate not part of audited run');
      assert(canonicalJson(review?.candidateRun??null)===canonicalJson(candidateRun),'coverage review not bound to candidate run');
      const checks=await readOfficialChecks(candidate);
      assert(Array.isArray(checks)&&checks.every(x=>x.passed===true),'official sample mismatch');
      const shard=await reviewCandidate(candidate,review,code,year);
      if(shard.correction)correctionNotices.add(`${shard.correction.reference} | ${shard.correction.license}`);
      const text=canonicalJson(shard),digest=await sha256(text);
      const path=`datasets/${version}/holidays/${key}.json`;
      await writeShard(path,text);
      manifest.entries[key]={path,sha256:digest,status:'complete',count:shard.holidays.length,dateAuthority:shard.dateAuthority};
    } catch(error){gaps.push({country:code,year,reason:error.message});}
  }
  // Shards may exist only in a private staging directory. A manifest is never
  // emitted if any country/year fails, so the runtime cannot activate it.
  if(gaps.length)return {gaps,manifest:null};
  const attributionText = ['Global Holiday Calendar - version '+version, 'Derived from date-holidays '+SOURCE_VERSION+' by commenthol and contributors.', 'Source: https://github.com/commenthol/date-holidays/tree/v'+SOURCE_VERSION, 'Data: Creative Commons Attribution-ShareAlike 3.0: https://creativecommons.org/licenses/by-sa/3.0/', 'Changes: generated country/year data, normalized names, types and jurisdiction metadata, merged existing calculated observances; independently reviewed corrections where applicable.', 'Data is not an official guarantee; dateAuthority distinguishes published and calculated dates.', ...[...correctionNotices].sort().map(x=>'Correction source and terms: '+x), '', licenseText].join('\n')+'\n';
  manifest.attributionSha256=await sha256(attributionText);
  const text=canonicalJson(manifest);
  return {gaps,manifest,text,digest:await sha256(text),attributionText};
}
export function validateManifest(m,version) {
  assert(m?.schema===SCHEMA&&m.version===version&&m.status==='release'&&m.source===SOURCE&&m.sourceVersion===SOURCE_VERSION&&m.license===LICENSE&&m.minYear===MIN_YEAR&&m.maxYear===MAX_YEAR&&isDigest(m.licenseSha256)&&isDigest(m.attributionSha256)&&isDigest(m.lockSha256)&&nonempty(m.licenseReviewReference)&&nonempty(m.inventoryReference),'invalid release manifest');
  const run=runIdentity(m.candidateRun);
  assert(run.lockSha256===m.lockSha256&&run.licenseSha256===m.licenseSha256&&nonempty(m.packageLicense),'manifest provenance mismatch');
  assert(Array.isArray(m.countries)&&m.countries.length>0&&m.countries.every(c=>isCountry(c.code)&&nonempty(c.name)&&typeof c.popular==='boolean')&&new Set(m.countries.map(c=>c.code)).size===m.countries.length,'invalid release inventory');
  assert(m.entries&&typeof m.entries==='object'&&!Array.isArray(m.entries)&&Object.keys(m.entries).length===m.countries.length*(MAX_YEAR-MIN_YEAR+1),'incomplete manifest');
  for(const {code} of m.countries) for(let year=MIN_YEAR;year<=MAX_YEAR;year++){
    const k=keyFor(code,year),e=m.entries[k];
    assert(e?.status==='complete'&&e.path===`datasets/${version}/holidays/${k}.json`&&isDigest(e.sha256)&&Number.isInteger(e.count)&&e.count>0&&['official','rule-calculated','mixed'].includes(e.dateAuthority),'invalid manifest entry');
  }
  return m;
}
