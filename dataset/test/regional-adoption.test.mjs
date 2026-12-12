import { test } from 'vitest';
import assert from 'node:assert/strict';
import { fixture, raw } from './regional-fixtures.mjs';
import { buildRegionalLedger, verifyRegionalLedger, newRegionalSummary, addRegionalShard, regionalReviewIndex } from '../lib/regional-adoption.mjs';
import { validRegionalLedger, regionIssues, selectRegionalClaims } from '../../shared/regional-ledger.js';
const inv=['US','US/CA','US/NY'];
const date='2027-02-01';
const make=(extra=[],reviews=[],calculated=[])=>fixture('US',2027,inv,extra,reviews,calculated);
const check=(f,ledger=f.regionalLedger)=>validRegionalLedger(ledger,'US',2027,inv,f.holidays);
const approved = (issue,path,extra={})=>({country:'US',year:2027,path,ancestor:issue.ancestor,candidateId:issue.candidateId,
  expectedDate:issue.date,expectedName:issue.name,action:'exclude-ancestor-claim',authority:'Synthetic test authority',
  reference:'https://example.test/official-calendar',reason:'Synthetic reviewed fixture only',reviewedOn:'2027-01-01',...extra});

test('different holidays on a generic rule in sibling regions get independent keys and UIDs',()=>{
  const f=make([raw('US/CA',date,'1st monday in February','Adelaide-like Day'),raw('US/NY',date,'1st monday in February','Canberra-like Day')]);
  const r=f.regionalLedger.records.filter(row=>row.date===date);
  assert.equal(r.length,2);assert.equal(new Set(r.map(x=>x.id)).size,2);assert.equal(new Set(r.map(x=>x.holidayKey)).size,2);
  assert.equal(new Set(r.map(x=>x.icsUid)).size,2);assert.ok(r.every(x=>x.allocation==='new'));
  assert.equal(new Set(r.map(x=>x.candidateId)).size,1);
  const ca=selectRegionalClaims(f.regionalLedger,'US/CA','public'),ny=selectRegionalClaims(f.regionalLedger,'US/NY','public');
  assert.equal(ca.status,'complete');assert.equal(ny.status,'complete');
  assert.deepEqual(ca.holidays.map(x=>x.name),['New Year','Adelaide-like Day']);assert.deepEqual(ny.holidays.map(x=>x.name),['New Year','Canberra-like Day']);
  assert.equal(ca.holidays[0].icsUid,f.holidays.find(x=>x.name==='New Year').icsUid);
  assert.ok(ca.holidays.every(x=>x.verification==='rule-predicted'));
});

test('same source occurrence with differing legal type is retained, not inherited',()=>{
  const f=make([raw('US',date,'02-01','Special Day'),raw('US/CA',date,'02-01','Special Day','bank'),raw('US/NY',date,'02-01','Special Day')]);
  assert.equal(f.regionalLedger.records.filter(x=>x.date===date).length,3);
  assert.equal(selectRegionalClaims(f.regionalLedger,'US/CA','public').status,'unavailable');
  assert.equal(selectRegionalClaims(f.regionalLedger,'US/NY','public').status,'complete');
  assert.ok(f.regionalLedger.records.some(x=>x.paths.includes('US/CA')&&x.legalNature==='bank'));
  const issue=regionIssues(f.regionalLedger,'US/CA','public')[0];
  assert.equal(issue.code,'missing-ancestor-claim');
  const reviewed=buildRegionalLedger(f.evidence,f.holidays,[approved(issue,'US/CA')]);
  assert.equal(selectRegionalClaims(reviewed,'US/CA','public').holidays.length,1);
  const all=selectRegionalClaims(reviewed,'US/CA','all');assert.equal(all.status,'complete');assert.equal(all.holidays[1].legalNature,'bank');
});

test('a missing child claim remains unavailable; reviewed exclusions cannot fabricate a positive claim',()=>{
  const inventory=['US','US/CA','US/CA/X','US/NY'];
  const f=fixture('US',2027,inventory,[raw('US/CA',date,'02-01','State Day')]);
  assert.equal(selectRegionalClaims(f.regionalLedger,'US/CA','public').status,'complete');
  const child=selectRegionalClaims(f.regionalLedger,'US/CA/X','public');assert.equal(child.status,'unavailable');assert.deepEqual(child.holidays,[]);
  assert.equal(child.issues[0].ancestor,'US/CA');
  const reviewed=buildRegionalLedger(f.evidence,f.holidays,[approved(child.issues[0],'US/CA/X')]);
  assert.deepEqual(selectRegionalClaims(reviewed,'US/CA/X','public').holidays.map(x=>x.name),['New Year']);
  assert.throws(()=>buildRegionalLedger(f.evidence,f.holidays,[approved(child.issues[0],'US/CA/X',{expectedDate:'2027-02-02'})]),/invalid regional ledger/);
});

test('ancestor aliases require an exact reviewed replacement; unreviewed names are not equated',()=>{
  const f=make([raw('US',date,'02-01','National Day'),raw('US/CA',date,'02-01','Different Local Name'),raw('US/NY',date,'02-01','National Day')]);
  const issue=regionIssues(f.regionalLedger,'US/CA','public')[0];assert.equal(issue.code,'unreviewed-ancestor-alias');
  const variant=f.regionalLedger.records.find(x=>x.date===date&&x.paths.includes('US/CA'));
  const review=approved(issue,'US/CA',{action:'accept-exact-local-alias',replacementId:variant.id});
  assert.equal(selectRegionalClaims(buildRegionalLedger(f.evidence,f.holidays,[review]),'US/CA','public').holidays[1].name,'Different Local Name');
  assert.throws(()=>buildRegionalLedger(f.evidence,f.holidays,[{...review,replacementId:f.regionalLedger.records[0].id}]),/invalid regional ledger/);
});

test('same path and displayed name with different rules is never deduplicated or published as complete',()=>{
  const f=make([raw('US/CA',date,'02-01','Local Day'),raw('US/CA',date,'02-01 12:00','Local Day')]);
  const r=f.regionalLedger.records.filter(x=>x.date===date);assert.equal(r.length,2);
  assert.equal(regionIssues(f.regionalLedger,'US/CA','public')[0].code,'same-path-display-conflict');
  assert.equal(selectRegionalClaims(f.regionalLedger,'US/CA','all').status,'unavailable');
  assert.equal(selectRegionalClaims(f.regionalLedger,'US/NY','all').status,'complete');
});

test('path-specific source keys ignore display name/date but distinguish year, role and legal variant',()=>{
  const a=make([raw('US/CA',date,'rule','First'),raw('US/NY',date,'rule','Other')]);
  const b=make([raw('US/CA','2027-02-02','rule','Renamed'),raw('US/NY','2027-02-02','rule','Other')]);
  const c=fixture('US',2028,inv,[raw('US/CA','2028-02-01','rule','First'),raw('US/NY','2028-02-01','rule','Other')]);
  const get=f=>f.regionalLedger.records.find(x=>x.sourceKey==='rule'&&x.paths.includes('US/CA'));
  assert.equal(get(a).id,get(b).id);assert.equal(get(a).icsUid,get(b).icsUid);assert.equal(get(a).holidayKey,get(c).holidayKey);assert.notEqual(get(a).id,get(c).id);
  const d=make([raw('US/CA',date,'rule','First'),raw('US/CA','2027-02-02','rule','First (substitute)','public',true),raw('US/NY',date,'rule','Other')]);
  const events=d.regionalLedger.records.filter(x=>x.sourceKey==='rule'&&x.paths.includes('US/CA'));
  assert.equal(events.length,2);assert.notEqual(events[0].id,events[1].id);assert.deepEqual(new Set(events.map(x=>x.role)),new Set(['nominal','substitute']));
});

test('country-context calculations stay out of scoped region calendars',()=>{
  const f=make([],[],[{id:'calculated-2027',source:'astronomical',sourceKey:'march',name:'Equinox',localName:'Equinox',date:'2027-03-20',countryCode:'US',type:'seasonal',scope:'extended'}]);
  assert.equal(f.regionalLedger.calculatedClaims,1);assert.ok(f.regionalLedger.records.some(x=>x.applicability==='country-context-only'));
  assert.deepEqual(selectRegionalClaims(f.regionalLedger,'US/CA','all').holidays.map(x=>x.name),['New Year']);
});

test('corrupted ledger counts, labels, identities and UID mappings fail closed',()=>{
  const f=make([raw('US/CA',date,'rule','A'),raw('US/NY',date,'rule','B')]);assert.equal(check(f),true);
  for(const tamper of [l=>l.sourceClaims++,l=>l.records[0].labels[0].paths.push('US/UNKNOWN'),l=>l.records[1].icsUid=l.records[0].icsUid,l=>l.legacyDecisions.pop(),l=>l.records[0].reviewReasons.push('tamper')]){
    const ledger=structuredClone(f.regionalLedger);tamper(ledger);
    assert.throws(()=>verifyRegionalLedger(ledger,f.evidence,f.holidays),/regional evidence projection mismatch/);
  }
  const bad=structuredClone(f.regionalLedger);bad.records[0].paths=[];assert.equal(check(f,bad),false);
});

test('review registry validates source evidence fields and rejects duplicate decisions',()=>{
  const f=make([raw('US',date,'02-01','Gap'),raw('US/NY',date,'02-01','Gap')]);
  const review=approved(regionIssues(f.regionalLedger,'US/CA','public')[0],'US/CA');
  const cfg=decisions=>({schema:'global-holiday-regional-reviews-v1',decisions});
  assert.equal(regionalReviewIndex(cfg([review])).get('US/2027').length,1);
  assert.throws(()=>regionalReviewIndex(cfg([review,review])),/duplicate/);
  assert.throws(()=>regionalReviewIndex(cfg([{...review,reference:'unverified'}])),/invalid reviewed/);
  const summary=newRegionalSummary();const queue=addRegionalShard(summary,f.regionalLedger,inv);
  assert.equal(summary.pathYears,2);assert.equal(summary.publicBlocked,1);assert.equal(summary.allBlocked,1);assert.equal(queue.blocked.length,2);
});
