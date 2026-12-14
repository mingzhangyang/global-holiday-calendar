import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareScope } from '../lib/official-evidence.mjs';
import { validateIntake,compareDiagnostic,summarizeSlots,priorityStates,legalPriorityStates,renderChecklist } from '../lib/state-governance.mjs';
const config=JSON.parse(readFileSync(new URL('../config/us-state-governance.json',import.meta.url),'utf8'));
test('intake rejects duplicate scopes, false publication and invalid sources/dates',()=>{
 assert(validateIntake(config));
 for(const mutate of [c=>c.intakes.push(c.intakes[0]),c=>c.intakes[0].status='published',c=>c.intakes[0].sourceIds=['de-dhr-2027'],c=>c.sources['de-code'].url='http://example.com',c=>c.sources['de-dhr-2027'].retrievalStatus='locator-only',c=>c.intakes.find(s=>s.events.length).events[0].date='2026-02-30']){
  const clone=structuredClone(config);mutate(clone);assert.throws(()=>validateIntake(clone));
 }
});
test('Delaware pilot preserves cross-year nominal date and excludes local and floating days',()=>{
 const scopes=config.intakes.filter(s=>s.path==='US/DE'&&s.basis==='regional-state-employee');
 assert.deepEqual(scopes.map(s=>s.events.length),[12,12]);
 const cross=scopes[1].events.find(e=>e.key==='new-year-next');
 assert.equal(cross.date,'2027-12-31');assert.equal(cross.nominalDate,'2028-01-01');assert.equal(cross.engineRole,'substitute');
 assert(scopes.every(s=>s.status==='diagnostic-only'&&!s.events.some(e=>/return|floating/i.test(e.name))));
});
test('date, name and scope hints cannot silently match and ambiguous IDs remain unresolved',()=>{
 const scope={id:'test',events:[{key:'a',name:'Official A',aliases:['Official A'],date:'2026-07-03',nominalDate:'2026-07-04',engineRole:'substitute'}]};
 const rows=[{id:'1',name:'Official A',date:'2026-07-04',role:'nominal',legalNature:'statutory'},{id:'2',name:'Other',date:'2026-07-03',role:'substitute',legalNature:'statutory'}];
 const d=compareDiagnostic(scope,rows,[...rows,{id:'3',name:'Official A',date:'2026-07-03',role:'substitute',legalNature:'observance'}],compareScope);
 assert.deepEqual(d.counts,{matched:0,missing:1,extra:2,ambiguous:0});
 assert(d.reviewHints[0].candidates[0].signals.includes('date-or-observance-difference'));
 assert(d.reviewHints[0].candidates[1].signals.includes('name-or-identity-difference'));
 assert(d.reviewHints[0].candidates[2].signals.includes('scope-conflict'));
 const exact={id:'4',name:'Official A',date:'2026-07-03',role:'substitute'};
 assert.equal(compareDiagnostic(scope,[exact,{...exact,id:'5'}],[],compareScope).counts.ambiguous,1);
});
function slot(path,year,{ready=false,published=[],diagnostics=[],intakes=[],pendingBases=[],issues=1}={}){
 const raw={ready,issues:Array.from({length:ready?0:issues},()=>({code:'review'}))};
 return {path,year,raw:{public:raw,all:raw},served:{public:ready||published.length?'complete':'unavailable',all:ready?'complete':'unavailable',browse:ready||published.length?'complete':'partial'},published,diagnostics,intakes,pendingBases};
}
test('raw completeness, published path-years, bases and diagnostics have independent denominators',()=>{
 const pub={added:1,excluded:2,preserved:3};
 const s=summarizeSlots([slot('US/NH',2026,{published:[pub,pub]}),slot('US/MD',2026,{ready:true,published:[pub]}),slot('US/DE',2026,{diagnostics:[{}]})]);
 assert.equal(s.pathYears,3);assert.equal(s.rawPublicReady,1);assert.equal(s.officiallyPublishedPathYears,2);assert.equal(s.publishedBases,3);assert.equal(s.diagnosticPathYears,1);assert.equal(s.strictPublicComplete,2);assert.equal(s.partialPublic,1);assert.equal(s.scopePreservedMatches,9);
});
test('priority separates local and published scopes without hiding raw holds',()=>{
 const ranked=priorityStates([slot('US/NH',2026,{published:[{}],issues:9}),slot('US/CA',2026,{issues:2}),slot('US/CA',2027),slot('US/CA/LA',2026,{issues:20})],[2026,2027]);
 assert.deepEqual(ranked.map(s=>s.path),['US/CA','US/NH','US/CA/LA']);assert.equal(ranked[1].historicalRawHolds,1);assert.equal(ranked[1].unpublishedFocusHolds,0);
});
test('observations reject unrelated dates and bind exceptions to a reviewed source and date pair',()=>{
 const cross=c=>c.intakes.find(s=>s.path==='US/DE'&&s.year===2027&&s.basis==='regional-state-employee').events.find(e=>e.key==='new-year-next');
 for(const nominalDate of ['2035-01-01','2028-01-08','2027-01-01','2028-01-02']){
  const clone=structuredClone(config);cross(clone).nominalDate=nominalDate;assert.throws(()=>validateIntake(clone));
 }
 const clone=structuredClone(config),event=cross(clone);
 event.date='2027-12-30';assert.throws(()=>validateIntake(clone));
 event.observationException={date:event.date,nominalDate:event.nominalDate,reason:'Synthetic exceptional rescheduling fixture',sourceId:'de-dhr-2027'};
 assert(validateIntake(clone));
 for(const mutate of [e=>e.observationException.sourceId='de-dhr-2026',e=>e.observationException.reason='',e=>e.observationException.date='2027-12-29',e=>e.nominalDate='2035-01-01',e=>e.observationException=null]){
  const invalid=structuredClone(clone);mutate(cross(invalid));assert.throws(()=>validateIntake(invalid));
 }
 const unrelated=structuredClone(clone);cross(unrelated).nominalDate='2035-01-01';cross(unrelated).observationException.nominalDate='2035-01-01';assert.throws(()=>validateIntake(unrelated));
});
test('legal priority includes mixed published scopes, distinct unresolved bases and focus years',()=>{
 const published=[{basis:'regional-state-employee'}],diagnostics=[{basis:'regional-legal-definition'}],intakes=[{basis:'regional-bank',status:'pending-review'}];
 const mixed=slot('US/MD',2026,{published,diagnostics,intakes,pendingBases:['regional-bank','regional-court','regional-state-employee']});
 const unknown=slot('US/CA',2026,{pendingBases:['regional-statutory','regional-bank','regional-court','regional-local']});
 const historical=slot('US/MD',2025,{diagnostics:[{basis:'regional-statutory'}]});
 const local=slot('US/CA/LA',2026,{diagnostics,intakes});
 const slots=[unknown,mixed,historical,local,slot('US/NH',2026,{published})];
 const legal=legalPriorityStates(slots,[2026]);
 assert.deepEqual(legal.map(p=>p.path),['US/MD','US/CA','US/CA/LA']);
 assert.deepEqual(legal[0].entries,[{year:2026,basis:'regional-bank',status:'pending-review'},{year:2026,basis:'regional-court',status:'unassessed'},{year:2026,basis:'regional-legal-definition',status:'diagnostic-only'}]);
 assert.equal(legal[0].unresolvedFocusBases,3);assert.equal(legal[0].pendingReviewFocusBases,1);assert.equal(legal[0].diagnosticFocusBases,1);assert.equal(legal[0].unassessedFocusBases,1);
 assert.equal(priorityStates(slots,[2026]).find(p=>p.path==='US/MD').unpublishedFocusHolds,0);
 assert(renderChecklist({slots,focusYears:[2026],nextBatch:[],legalPriority:legal,inputHash:'fixture'}).includes('| US/MD | 1 | 1 | 1 | 3 |'));
});
