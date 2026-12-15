import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareScope } from '../lib/official-evidence.mjs';
import { validateUsLegalEvidence, projectUsLegalScope, rankUsReviewQueue, exactReviewCandidates, legalReviewComparison } from '../lib/us-legal-review.mjs';
const evidence=JSON.parse(readFileSync(new URL('../config/us-legal-review.json',import.meta.url),'utf8'));
const [md26,md27]=evidence.scopes;
const event=(scope,key,projection)=>projectUsLegalScope(scope,projection).events.find(e=>e.key===key);

test('legal definitions retain all enumerated holidays without certifying open designations or employee leave',()=>{
  assert(validateUsLegalEvidence(evidence));
  assert.equal(md26.events.length,17);assert.equal(md27.events.length,16);
  assert.equal(event(md26,'election','nominal').date,'2026-11-03');
  assert(!md27.events.some(e=>e.key==='election'));
  for(const scope of evidence.scopes){
    assert.equal(scope.coverage,'enumerated-only');assert.equal(scope.designations.status,'open-review');
    for(const key of ['lincoln','maryland-day','good-friday','defenders'])assert(scope.events.some(e=>e.key===key));
    assert(!scope.events.some(e=>e.nominalDate.endsWith('-12-31')));
  }
});
test('the general statute Sunday rule does not inherit the employee Saturday rule',()=>{
  assert.equal(event(md26,'independence','statute-observed').date,'2026-07-04');
  assert.equal(event(md26,'independence','manual-listed').date,'2026-07-03');
  assert.equal(event(md27,'juneteenth','statute-observed').date,'2027-06-19');
  assert.equal(event(md27,'juneteenth','manual-listed').date,'2027-06-18');
  assert.equal(event(md27,'christmas','statute-observed').date,'2027-12-25');
  assert.equal(event(md27,'christmas','manual-listed').date,'2027-12-24');
  for(const projection of ['statute-observed','manual-listed']){
    assert.equal(event(md27,'independence',projection).date,'2027-07-05');
    assert.equal(event(md27,'defenders',projection).date,'2027-09-13');
  }
  assert.equal(event(md27,'defenders','nominal').date,'2027-09-12');
});
test('evidence rejects duplicate clauses, missing events, unsupported shifts, and false completeness',()=>{
  for(const mutate of [r=>r.scopes.pop(),r=>r.scopes[0].events.pop(),r=>r.scopes[0].events[1].clause=1,
    r=>delete r.scopes[0].events.find(e=>e.key==='independence').reviewReason,
    r=>r.scopes[0].coverage='complete',r=>r.scopes[0].designations.status='complete',
    r=>r.scopes[1].events.find(e=>e.key==='defenders').manualDate='2027-09-10',
    r=>r.sources['md-general-provisions'].url='http://example.test']){
    const changed=structuredClone(evidence);mutate(changed);assert.throws(()=>validateUsLegalEvidence(changed));
  }
});
test('comparison uses exact path, label and role; same-date and nonstatutory candidates are hints only',()=>{
  const raw=(id,path,name,legalNature='statutory',date='2026-02-16')=>({id,source:'date-holidays',sourceKey:'rule',date,role:'nominal',
    observedPaths:[path],labels:[{name,paths:[path]}],providerType:legalNature==='statutory'?'public':'observance',legalNature});
  const shard={jurisdictionInventory:['US','US/MD','US/VA'],records:[raw('local','US/MD',"President's Day"),
    raw('sibling','US/VA',"Washington's Birthday"),raw('hint','US/MD','Other event','none','2026-03-25')]};
  const candidates=exactReviewCandidates(shard,'US/MD','engine');
  assert.deepEqual(candidates.map(r=>r.id),['local','hint']);
  const rows=candidates.filter(r=>r.legalNature==='statutory');
  const result=legalReviewComparison(md26,rows,null,candidates,null,compareScope);
  assert.equal(result.projections.nominal.engine.counts.matched,1);
  assert.equal(result.projections.nominal.engine.missingHints.find(e=>e.key==='maryland-day').candidates[0].id,'hint');
  assert.equal(result.projections.nominal.regionalLedger,null);
  assert.equal(result.dateDisagreements.length,1);
  const ambiguous=legalReviewComparison(md26,[...rows,{...rows[0],id:'duplicate'}],null,candidates,null,compareScope);
  assert.equal(ambiguous.projections.nominal.engine.counts.ambiguous,1);
  assert.equal(ambiguous.projections.nominal.engine.ambiguous[0].candidateRows.length,2);
});
const report=()=>({failures:[],regionalAudit:{byCountry:{US:{pathYears:6,publicBlocked:3,publicReady:3,allBlocked:4,allReady:2}}},
  regionalReviewQueue:[{country:'US',year:2026,blocked:[
    {path:'US/NH',scope:'public',issues:[{code:'unreviewed-ancestor-alias'},{code:'missing-ancestor-claim'}]},
    {path:'US/NH',scope:'all',issues:[{code:'missing-ancestor-claim'}]},
    {path:'US/CA/LA',scope:'public',issues:[{code:'unreviewed-ancestor-alias'}]},
    {path:'US/CA/LA',scope:'all',issues:[{code:'unreviewed-ancestor-alias'}]},
    {path:'US/DE',scope:'all',issues:[{code:'missing-ancestor-claim'}]}
  ]},{country:'US',year:2027,blocked:[
    {path:'US/NH',scope:'public',issues:[{code:'unreviewed-ancestor-alias'}]},
    {path:'US/NH',scope:'all',issues:[{code:'unreviewed-ancestor-alias'}]}
  ]}]});
test('queue ranking separates state/local paths and validates complete totals',()=>{
  const input=report(),before=structuredClone(input),result=rankUsReviewQueue(input);
  assert.equal(result.basis,'raw-structural-readiness-not-legal-accuracy');
  assert.equal(result.blockedPaths,3);assert.equal(result.focusPublicBlocked,3);assert.equal(result.focusAllBlocked,4);
  assert.deepEqual(result.ranked.map(r=>r.path),['US/NH','US/DE','US/CA/LA']);
  assert.deepEqual(result.ranked[0].focusPublicYears,[2026,2027]);assert.equal(result.ranked[0].focusPublicIssues,3);
  assert.deepEqual(input,before);
  const broken=report();broken.regionalReviewQueue[0].blocked.pop();assert.throws(()=>rankUsReviewQueue(broken),/disagrees/);
  const dup=report();dup.regionalReviewQueue[0].blocked.push(dup.regionalReviewQueue[0].blocked[0]);assert.throws(()=>rankUsReviewQueue(dup),/duplicate/);
});

test('D5 binds each unresolved Saturday conflict to exact sector evidence without certifying a general exception',()=>{
 for(const scope of evidence.scopes){
  assert.equal(scope.dateAssessments.length,scope.year===2026?1:2);
  for(const assessment of scope.dateAssessments){
   const raw=scope.events.find(e=>e.key===assessment.key);
   assert.equal(assessment.statuteObservedDate,raw.nominalDate);
   assert.equal(assessment.manualDate,raw.manualDate);
   assert.equal(assessment.status,'sector-rules-identified-general-exception-unverified');
   assert.deepEqual(assessment.sectorEvidence.map(e=>e.basis),['regional-state-employee','regional-court','regional-bank']);
   assert(assessment.sectorEvidence.every(e=>e.date===raw.manualDate));
  }
  assert.equal(scope.designations.search.status,'not-exhaustive');
  assert(scope.designations.candidates.every(c=>c.statewideLegalStatus==='not-established'));
 }
 assert.equal(md27.dateAssessments.find(a=>a.key==='juneteenth').sectorEvidence.find(e=>e.basis==='regional-bank').applicability,'optional-bank-reference');
 assert.equal(md26.designations.candidates.find(c=>c.scope==='federal-executive').date,'2026-12-24');
 assert.equal(md27.designations.candidates[0].date,'2027-12-31');
 for(const mutate of [
  e=>e.scopes[0].dateAssessments.pop(),
  e=>e.scopes[0].dateAssessments[0].status='resolved',
  e=>e.scopes[0].dateAssessments[0].manualDate='2026-07-02',
  e=>e.scopes[1].dateAssessments[0].sectorEvidence.find(s=>s.basis==='regional-bank').applicability='mandatory',
  e=>e.scopes[0].dateAssessments[0].sectorEvidence[0].sourceIds=['md-court-calendar'],
  e=>e.scopes[0].designations.search.status='complete',
  e=>e.scopes[0].designations.candidates[0].statewideLegalStatus='published',
  e=>e.scopes[0].designations.candidates[0].date='2027-12-24',
  e=>e.scopes[0].designations.candidates[0].sourceIds=['md-general-provisions','md-dbm-2027']]){
   const changed=structuredClone(evidence);mutate(changed);assert.throws(()=>validateUsLegalEvidence(changed));
 }
 const audit=legalReviewComparison(md26,[],null,[],null,compareScope);
 assert.deepEqual(audit.dateDisagreements[0].assessment,md26.dateAssessments[0]);
 assert.deepEqual(audit.designations.candidates,md26.designations.candidates);
 assert(!Object.values(audit.projections).some(p=>p.events.some(e=>e.date==='2026-12-24')));
});
