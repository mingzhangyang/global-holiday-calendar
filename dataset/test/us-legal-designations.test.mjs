import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateUsLegalEvidence, projectUsLegalScope } from '../lib/us-legal-review.mjs';

const evidence=JSON.parse(readFileSync(new URL('../config/us-legal-review.json',import.meta.url),'utf8'));
const roster=[
 {year:2026,id:'us-federal-executive-christmas-eve-2026',date:'2026-12-24',scope:'federal-executive',sources:['us-eo-2026-christmas-eve','md-employee-definition','md-dbm-2026']},
 {year:2026,id:'md-frederick-county-christmas-eve-2026',date:'2026-12-24',scope:'local-government',sources:['md-frederick-2026']},
 {year:2027,id:'md-2028-new-year-observation-2027',date:'2027-12-31',scope:'sector-observation',sources:['md-employee-definition','md-employee-law','md-dbm-2027','md-court-calendar']}
];
const candidates=(data,year)=>data.scopes.find(s=>s.year===year).designations.candidates;
const findCandidate=(data,entry)=>candidates(data,entry.year).find(c=>c.id===entry.id);
const rejects=(mutate)=>{
 const changed=structuredClone(evidence);mutate(changed);
 assert.throws(()=>validateUsLegalEvidence(changed),/designation candidate/);
};

test('D5 reviewed designation roster retains distinct identities, dates and scoped source evidence',()=>{
 assert(validateUsLegalEvidence(evidence));
 for(const entry of roster){
  const candidate=findCandidate(evidence,entry);
  assert.equal(candidate.date,entry.date);
  assert.equal(candidate.scope,entry.scope);
  assert.equal(candidate.statewideLegalStatus,'not-established');
  assert(['md-general-provisions',...entry.sources].every(id=>candidate.sourceIds.includes(id)));
 }
 const reordered=structuredClone(evidence);
 reordered.scopes.reverse();
 for(const scope of reordered.scopes){
  scope.designations.candidates.reverse();
  for(const candidate of scope.designations.candidates)candidate.sourceIds.reverse();
 }
 assert(validateUsLegalEvidence(reordered));
});

for(const entry of roster){
 test(`D5 rejects omission, replacement and scope/date drift of ${entry.id}`,()=>{
  rejects(data=>{const list=candidates(data,entry.year);list.splice(list.findIndex(c=>c.id===entry.id),1);});
  rejects(data=>{findCandidate(data,entry).id='unreviewed-replacement';});
  rejects(data=>{findCandidate(data,entry).scope=entry.scope==='local-government'?'federal-executive':'local-government';});
  rejects(data=>{findCandidate(data,entry).date=`${entry.year}-12-23`;});
  rejects(data=>{findCandidate(data,entry).statewideLegalStatus='published';});
  rejects(data=>{const list=candidates(data,entry.year);list.push(structuredClone(findCandidate(data,entry)));});
 });
 test(`D5 requires candidate-specific provenance for ${entry.id}`,()=>{
  // Scope-level references remain untouched; a candidate cannot borrow them.
  rejects(data=>{findCandidate(data,entry).sourceIds=['md-general-provisions'];});
  for(const id of ['md-general-provisions',...entry.sources]){
   rejects(data=>{const c=findCandidate(data,entry);c.sourceIds=c.sourceIds.filter(source=>source!==id);});
  }
 });
}

test('D5 diagnostic candidates do not add legal projection events',()=>{
 for(const scope of evidence.scopes){
  for(const basis of ['nominal','statute-observed','manual-listed']){
   const projection=projectUsLegalScope(scope,basis);
   assert.equal(projection.events.length,scope.events.length);
   assert(!projection.events.some(event=>scope.designations.candidates.some(c=>event.key===c.id||event.date===c.date)));
  }
 }
});
