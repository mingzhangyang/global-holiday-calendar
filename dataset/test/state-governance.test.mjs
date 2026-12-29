import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareScope } from '../lib/official-evidence.mjs';
import { validateIntake,compareDiagnostic,summarizeSlots,priorityStates,legalPriorityStates,recommendNextStateBatch,renderChecklist } from '../lib/state-governance.mjs';
const config=JSON.parse(readFileSync(new URL('../config/us-state-governance.json',import.meta.url),'utf8'));
test('intake rejects duplicate scopes, false publication and invalid sources/dates',()=>{
 assert(validateIntake(config));
 for(const mutate of [c=>c.intakes.push(c.intakes[0]),c=>c.intakes[0].status='published',c=>c.intakes[0].sourceIds=['de-dhr-2027'],c=>c.sources['de-code'].url='http://example.com',c=>c.sources['de-court-2027'].retrievalStatus='locator-only',c=>c.intakes.find(s=>s.events.length).events[0].date='2026-02-30']){
  const clone=structuredClone(config);mutate(clone);assert.throws(()=>validateIntake(clone));
 }
});
test('Delaware pilot preserves cross-year nominal date and excludes local and floating days',()=>{
 const scopes=config.intakes.filter(s=>s.path==='US/DE'&&s.basis==='regional-court');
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
 const cross=c=>c.intakes.find(s=>s.path==='US/DE'&&s.year===2027&&s.basis==='regional-court').events.find(e=>e.key==='new-year-next');
 for(const nominalDate of ['2035-01-01','2028-01-08','2027-01-01','2028-01-02']){
  const clone=structuredClone(config);cross(clone).nominalDate=nominalDate;assert.throws(()=>validateIntake(clone));
 }
 const clone=structuredClone(config),event=cross(clone);
 event.date='2027-12-30';assert.throws(()=>validateIntake(clone));
 event.observationException={date:event.date,nominalDate:event.nominalDate,reason:'Synthetic exceptional rescheduling fixture',sourceId:'de-court-2027'};
 assert(validateIntake(clone));
 for(const mutate of [e=>e.observationException.sourceId='de-court-2026',e=>e.observationException.reason='',e=>e.observationException.date='2027-12-29',e=>e.nominalDate='2035-01-01',e=>e.observationException=null]){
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

test('California separates legal nominal dates, court dates, and excluded-employee credit dates',()=>{
 const ca=(year,basis)=>config.intakes.find(s=>s.path==='US/CA'&&s.year===year&&s.basis===basis);
 const e=(s,key)=>s.events.find(e=>e.key===key);
 assert.equal(ca(2026,'regional-state-employee'),undefined);
 const legal26=ca(2026,'regional-statutory'),legal27=ca(2027,'regional-statutory'),court26=ca(2026,'regional-court'),court27=ca(2027,'regional-court'),employee27=ca(2027,'regional-state-employee');
 assert.deepEqual([legal26,legal27,court26,court27,employee27].map(s=>s.events.length),[15,17,14,15,11]);
 assert([legal26,legal27,court26,court27,employee27].every(s=>s.status==='diagnostic-only'));
 assert.equal(e(legal26,'farmworkers').date,'2026-03-31');assert.equal(e(legal27,'farmworkers').date,'2027-04-10');
 assert.equal(e(legal27,'sylvia').date,'2027-04-14');assert(!e(legal26,'sylvia'));
 assert.equal(e(court27,'farmworkers').date,'2027-04-09');assert.equal(e(court27,'farmworkers').nominalDate,'2027-04-10');
 assert.equal(e(employee27,'farmworkers').date,'2027-04-10');
 assert.equal(e(court26,'independence').date,'2026-07-03');assert.equal(e(legal26,'independence').date,'2026-07-04');
 assert.equal(e(legal27,'independence').date,'2027-07-04');assert.equal(e(legal27,'independence-observed').date,'2027-07-05');
 assert.equal(e(employee27,'independence').date,'2027-07-05');
 assert.equal(e(employee27,'christmas').date,'2027-12-25');assert.equal(e(court27,'christmas').date,'2027-12-24');
 assert.equal(e(court27,'new-year-next').nominalDate,'2028-01-01');assert.equal(e(court27,'new-year-next').date,'2027-12-31');
 assert(!e(employee27,'native'));assert(!e(employee27,'new-year-next'));assert(!e(court27,'sylvia'));
 for(const y of [2026,2027])for(const basis of ['regional-bank','regional-local','regional-special'])assert.equal(ca(y,basis).status,'pending-review');
 assert(validateIntake(config));
});

test('Delaware legal and court diagnostics keep nominal dates separate from standard employee publication',()=>{
 const de=(year,basis)=>config.intakes.find(s=>s.path==='US/DE'&&s.year===year&&s.basis===basis);
 for(const year of [2026,2027]){
  assert.equal(de(year,'regional-state-employee'),undefined);
  const legal=de(year,'regional-statutory'),court=de(year,'regional-court');
  assert.equal(legal.status,'diagnostic-only');assert.equal(court.status,'diagnostic-only');
  assert.equal(legal.events.length,year===2026?13:15);assert.equal(court.events.length,12);
  assert(legal.events.some(e=>e.date===year+'-07-04'&&e.role==='nominal'));
  assert(!court.events.some(e=>e.date===year+'-07-04'));
  assert.equal(legal.events.some(e=>e.key==='election'),year===2026);
  assert([legal,court].every(s=>!s.events.some(e=>/return day|floating/i.test(e.name))));
  for(const basis of ['regional-bank','regional-local','regional-special'])assert.equal(de(year,basis).status,'pending-review');
 }
 assert.equal(de(2027,'regional-statutory').events.find(e=>e.key==='new-year-next').nominalDate,'2028-01-01');
 assert(validateIntake(config));
});

test('Alabama diagnostics distinguish conditional closures, county-only and commemorative dates',()=>{
 const al=(year,basis)=>config.intakes.find(s=>s.path==='US/AL'&&s.year===year&&s.basis===basis);
 assert.equal(al(2026,'regional-statutory'),undefined);assert.equal(al(2026,'regional-bank'),undefined);
 for(const year of [2026,2027]){
  const staff=al(year,'regional-state-employee'),court=al(year,'regional-court');
  assert.equal(staff.status,'diagnostic-only');assert.equal(court.status,'diagnostic-only');
  assert.equal(staff.events.length,14);assert.equal(court.events.length,year===2026?13:14);
  assert([staff,court].every(s=>!s.events.some(e=>/mardi gras|rosa.*parks/i.test(e.name))));
  assert.match(al(year,'regional-local').scopeNote,/Baldwin and Mobile/);
  assert.equal(al(year,'regional-special').status,'pending-review');
 }
 assert(al(2026,'regional-state-employee').events.some(e=>e.date==='2026-11-27'));
 assert(!al(2026,'regional-court').events.some(e=>e.date==='2026-11-27'));
 // Promoted in D7; the reviewed scope owns it now.
 assert.equal(al(2027,'regional-statutory'),undefined);
 const staff=al(2027,'regional-state-employee');
 assert.match(staff.scopeNote,/requires future Governor designation/);
 assert.equal(staff.events.find(e=>e.key==='newyearnext').nominalDate,'2028-01-01');
 assert(!staff.events.some(e=>e.date==='2027-07-04'||e.date==='2027-11-26'||e.date==='2027-12-25'));
 // One authorized date is not a 2027 bank calendar.
 const bank=al(2027,'regional-bank');
 assert.equal(bank.status,'pending-review');assert.equal(bank.events.length,0);assert.match(bank.scopeNote,/authorizes only January 1, 2027/);
 assert(validateIntake(config));
});

test('Maryland court and bank references are isolated diagnostic scopes, not employee or general-law publication',()=>{
 const md=(year,basis)=>config.intakes.find(s=>s.path==='US/MD'&&s.year===year&&s.basis===basis);
 for(const year of [2026,2027]){
  const court=md(year,'regional-court'),bank=md(year,'regional-bank');
  assert.equal(court.status,'diagnostic-only');assert.equal(court.events.length,13);
  assert.equal(bank.status,'diagnostic-only');assert.equal(bank.events.length,11);
  assert.match(bank.scopeNote,/Juneteenth is optional/);
  assert(!bank.events.some(e=>['good-friday','election','heritage'].includes(e.key)));
  assert.equal(court.events.some(e=>e.key==='election'),year===2026);
  assert.equal(court.events.some(e=>e.key==='new-year-2028-observed'),year===2027);
  assert.equal(md(year,'regional-statutory').status,'pending-review');
  assert.equal(md(year,'regional-special').events.length,0);
  assert.equal(md(year,'regional-state-employee'),undefined);
 }
 assert.equal(md(2027,'regional-court').events.find(e=>e.key==='new-year-2028-observed').nominalDate,'2028-01-01');
 assert(!md(2026,'regional-court').events.some(e=>e.date==='2026-12-24'));
 assert(validateIntake(config));
});
test('checklist exposes legal date conflicts and designation review sources without publishing them',()=>{
 const s=slot('US/MD',2026,{diagnostics:[{basis:'regional-legal-definition',sources:[{id:'law',url:'https://example.test/law'}],
  dateDisagreements:[{name:'Example',statuteObservedDate:'2026-07-04',manualDate:'2026-07-03',assessment:{status:'unresolved',sectorEvidence:[{basis:'regional-court',date:'2026-07-03',applicability:'court',sourceIds:['law']}]}}],
  designations:{candidates:[{date:'2026-12-24',scope:'federal-executive',statewideLegalStatus:'not-established',reason:'Federal only',sourceIds:['law']}]} }],pendingBases:[]});
 const report={slots:[s],focusYears:[2026],nextBatch:['US/MD'],legalPriority:[],inputHash:'fixture'};
 const text=renderChecklist(report);
 assert(text.includes('statute 2026-07-04, Manual 2026-07-03'));
 assert(text.includes('2026-12-24 designation federal-executive'));
 assert(text.includes('https://example.test/law'));
 assert.equal(summarizeSlots([s]).officiallyPublishedPathYears,0);
});

test('new-state recommendations are deterministic and preserve the separate follow-up cohort',()=>{
 const years=[2026,2027],active=['US/CA'];
 const slots=[
  ...years.flatMap(year=>['US/AK','US/AR','US/AZ','US/CO','US/CA','US/MD','US/DC','US/CA/LA'].map(path=>
   slot(path,year,{issues:path==='US/DC'||path.endsWith('/LA')?8:2,
    ...(path==='US/MD'?{diagnostics:[{basis:'regional-statutory'}]}:{})}))),
  slot('US/OR',2026,{intakes:[{status:'pending-review',basis:'regional-bank'}],issues:9}),
  slot('US/NH',2026,{published:[{basis:'regional-statutory'}]}),
  slot('US/WA',2026,{ready:true})
 ];
 const expected=['US/AK','US/AR','US/AZ'];
 assert.deepEqual(recommendNextStateBatch(slots,years,active).map(p=>p.path),expected);
 assert.deepEqual(recommendNextStateBatch([...slots].reverse(),years,active).map(p=>p.path),expected);
 assert.deepEqual(recommendNextStateBatch(slots,years,active,4).map(p=>p.path),[...expected,'US/CO']);
 assert.deepEqual(recommendNextStateBatch(slots,years,active,0),[]);
 assert.throws(()=>recommendNextStateBatch(slots,years,active,-1));
 const rec=recommendNextStateBatch(slots,years,active);
 const checklist=renderChecklist({slots,focusYears:years,nextBatch:active,legalPriority:[],recommendedNextBatch:rec,inputHash:'fixture'});
 assert(checklist.includes('## Recommended next new-state batch'));
 assert(checklist.includes('| US/AK | 2 | 2 | 4 |'));
 assert(checklist.includes('## Current cohort follow-up\n\n### US/CA'));
});
