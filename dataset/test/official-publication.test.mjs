import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePublicationRegistry } from '../lib/official-publication.mjs';
import { compareScope } from '../lib/official-evidence.mjs';
import { officialPlans, buildOfficialPublication, verifyOfficialPublication, officialCountryRows, officialRegionSelection, publicationSummary, officialPublicationRegistry, availableOfficialScopes, indexOfficialPlans, officialUid } from '../../shared/official-publication.js';
import { officialIcsFields, isOfficialRegionRow } from '../../shared/official-status.js';

const read = name => JSON.parse(readFileSync(new URL(`../config/${name}.json`, import.meta.url), 'utf8'));
const evidence=read('official-evidence'), corrections=read('official-corrections');
const beforeRows=plan=>[...plan.events.filter(e=>e.before).map(e=>e.before),...plan.exclusions.map(e=>e.before)];
const identity=row=>({status:'adopted',holidayKey:'hk1-'+'a'.repeat(64),occurrenceId:'oc1-'+'b'.repeat(64),role:row.role,slot:1});
function rootShard(country='CN',year=2026) {
  const plan=officialPlans(country,year).find(p=>p.path===country);
  const holidays=beforeRows(plan).map(({role,...row})=>({...row,localName:row.name,type:'public',legalNature:'statutory',scope:'public',global:true,jurisdictions:[country],substitute:role==='substitute',identity:identity({role})}));
  const regional = regionalShard(country,year);
  return {...regional,holidays};
}
function regionalShard(country='GB',year=2026) {
  const plans=officialPlans(country,year).filter(plan=>plan.path!==country),records=new Map();
  for(const plan of plans)for(const row of beforeRows(plan)) {
    const r=records.get(row.id)??{...row,paths:[],labels:[],type:'public',legalNature:'statutory',providerType:'public',allocation:'new',source:'date-holidays',...identity(row)};
    if(!r.paths.includes(plan.path))r.paths.push(plan.path);
    const label=r.labels.find(l=>l.name===row.name);
    if(label){if(!label.paths.includes(plan.path))label.paths.push(plan.path);}else r.labels.push({name:row.name,localName:row.name,paths:[plan.path]});
    records.set(row.id,r);
  }
  return {country,year,holidays:[],jurisdictionInventory:[...new Set([country,...plans.map(p=>p.path)])],regionalLedger:{records:[...records.values()]}};
}
// Years without official dates are served from the rules and never as official.
const onlyCalculated=(country,year,path)=>{const plans=officialPlans(country,year).filter(p=>p.path===path);
  return plans.length>0&&plans.every(p=>p.verification==='rule-projected');};
const officialPaths=(country,year)=>officialPlans(country,year).filter(p=>p.verification!=='rule-projected').map(p=>p.path).sort();
const publish=shard=>{shard.officialPublication=buildOfficialPublication(shard);return verifyOfficialPublication(shard);};

test('registry covers exactly the reviewed scope events and decisions',()=>{
  assert.deepEqual(validatePublicationRegistry(evidence,corrections),publicationSummary());
  assert.equal(publicationSummary().scopes,49);assert.equal(publicationSummary().events,558);
  assert.equal(publicationSummary().added,7);assert.equal(publicationSummary().excluded,77);
  assert.throws(()=>validatePublicationRegistry(evidence,corrections,'0'.repeat(64)),/revision drift/);
});
test('CN authoritative statutory dates and partial-citizen exclusions preserve legacy allocations',()=>{
  const s=rootShard(),original=structuredClone(s.holidays),p=publish(s),all=officialCountryRows(s,p),pub=all.filter(r=>r.scope==='public');
  assert.equal(pub.length,13);assert.equal(all.length,original.length);
  assert(pub.some(r=>r.date==='2026-05-02'));assert(pub.some(r=>r.date==='2026-02-19'));
  assert(!pub.some(r=>r.date==='2026-03-08'));assert(all.some(r=>r.date==='2026-03-08'&&r.officialEvidence.status==='outside-reviewed-scope'));
  // Two days the engine did not list before keep the UID they were published with.
  const kept=new Map(officialPlans('CN',2026)[0].events.filter(e=>e.retainedUid).map(e=>[e.before.id,e.retainedUid]));assert.equal(kept.size,2);
  for(const r of original)assert.equal(all.find(v=>v.id===r.id).icsUid,kept.get(r.id)??r.icsUid);
  assert.deepEqual(s.holidays,original);
});
test('historical CN 2024 differs from 2026 and no unsupported year is promoted',()=>{
  const s=rootShard('CN',2024),p=publish(s);assert.equal(officialCountryRows(s,p).filter(r=>r.scope==='public').length,11);
  const unknown={country:'CN',year:2028,holidays:[]};assert.equal(buildOfficialPublication(unknown),null);
  assert.equal(officialCountryRows(unknown,null),unknown.holidays);
  assert.equal(officialPlans('CA',2026).length,0);assert.equal(officialPlans('IN',2027).length,0);
});
test('US observed workdays do not delete nominal federal holidays',()=>{
  const s=rootShard('US',2027),p=publish(s),all=officialCountryRows(s,p);
  for(const row of p.scopes[0].excludedRows){assert.equal(row.legalNature,'statutory');assert.equal(row.scope,'extended');assert(all.some(r=>r.icsUid===row.icsUid));}
  const scope=evidence.scopes.find(v=>v.id===p.scopes[0].id),actual=all.filter(r=>r.scope==='public').map(r=>({...r,role:r.substitute?'substitute':'nominal'}));
  const comparison=compareScope(scope,actual);assert.equal(comparison.matched.length,scope.events.length);assert.equal(comparison.extra.length+comparison.missing.length+comparison.ambiguous.length,0);
});
test('reviewed region bank scope does not release incomplete extended inventory',()=>{
  const s=regionalShard(),p=publish(s),blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
  const result=officialRegionSelection(p,'GB/SCT','public',blocked);
  assert.equal(result.status,'complete');assert(result.holidays.every(r=>r.legalNature==='bank'&&isOfficialRegionRow(r)));
  assert.equal(officialRegionSelection(p,'GB/SCT','all',blocked),blocked);
  assert.equal(officialRegionSelection(p,'GB/ENG/LND','public',blocked),blocked);
  // Every event is bound to an engine row, so the country-wide list gains nothing.
  assert.equal(officialCountryRows(s,p).length,0);
});
test('scope-specific exclusions and additions leave neighboring regions unchanged',()=>{
  const s=regionalShard(),p=publish(s),scot=p.scopes.find(v=>v.path==='GB/SCT'),eng=p.scopes.find(v=>v.path==='GB/ENG');
  assert(scot.publicRows.some(r=>r.date==='2026-06-15'));assert(!eng.publicRows.some(r=>r.date==='2026-06-15'));
  const raw={status:'complete',verification:'rule-predicted',issues:[],holidays:[...scot.publicRows.filter(r=>!scot.additions.includes(r.id)),...scot.excludedRows]};
  const all=officialRegionSelection(p,'GB/SCT','all',raw);assert.equal(all.holidays.length,raw.holidays.length+scot.additions.length);
  for(const r of raw.holidays)assert(all.holidays.some(v=>v.icsUid===r.icsUid));
});
test('missing or forged publication fails closed',()=>{
  const s=rootShard();assert.throws(()=>verifyOfficialPublication(s),/publication mismatch/);
  publish(s);s.officialPublication.scopes[0].publicRows[0].icsUid='forged@global-holiday-calendar';assert.throws(()=>verifyOfficialPublication(s),/publication mismatch/);
});
test('stale before tuples, missing source rows and extra source rows fail closed',()=>{
  const stale=rootShard();stale.holidays[0].date='2026-01-02';assert.throws(()=>buildOfficialPublication(stale),/tuple drift/);
  const missing=rootShard();missing.holidays.pop();assert.throws(()=>buildOfficialPublication(missing),/coverage drift/);
  const extra=rootShard();extra.holidays.push({...extra.holidays[0],id:'unreviewed'});assert.throws(()=>buildOfficialPublication(extra),/coverage drift/);
});
test('new identity collisions are rejected before publication',()=>{
  const s=regionalShard('GB',2028),event=officialPlans('GB',2028).flatMap(p=>p.events).find(e=>!e.before);
  s.holidays.push({...rootShard().holidays[0],scope:'extended',id:event.newIdentity.id});assert.throws(()=>buildOfficialPublication(s),/collides/);
});
test('official ICS provenance is scoped and rejects untrusted field injection',()=>{
  const p=publish(regionalShard()),r=p.scopes.find(v=>v.path==='GB/SCT').publicRows[0];
  assert.deepEqual(officialIcsFields(r),['X-HOLIDAY-VERIFICATION:official-confirmed','X-HOLIDAY-SCOPE:GB/SCT','X-HOLIDAY-BASIS:regional-bank']);
  assert.deepEqual(officialIcsFields({...r,officialEvidence:{...r.officialEvidence,path:'GB/SCT\r\nX-INJECT:1'}}),[]);
  assert.deepEqual(officialIcsFields({...r,verification:'rule-predicted'}),[]);
});

test('QLD full-day public calendars omit Christmas Eve but preserve its extended UID',()=>{
  for(const year of [2026,2027]) {
    const shard=regionalShard('AU',year),raw=structuredClone(shard.regionalLedger);
    const p=publish(shard),plan=officialPlans('AU',year).find(s=>s.path==='AU/QLD');
    const reviewed=p.scopes.find(s=>s.path==='AU/QLD');
    const blocked={status:'unavailable',holidays:[],issues:[]};
    const result=officialRegionSelection(p,'AU/QLD','public',blocked);
    assert.equal(result.status,'complete');
    assert.equal(result.holidays.length,year===2026?12:13);
    assert(!result.holidays.some(r=>r.date===year+'-12-24'));
    assert.equal(reviewed.excludedRows.length,1);
    assert.equal(reviewed.excludedRows[0].icsUid,plan.exclusions[0].before.icsUid);
    assert.equal(reviewed.excludedRows[0].officialEvidence.status,'outside-reviewed-scope');
    assert.equal(officialRegionSelection(p,'AU/QLD','all',blocked),blocked);
    const all=officialRegionSelection(p,'AU/QLD','all',{status:'complete',holidays:[...reviewed.publicRows,...reviewed.excludedRows]});
    assert(all.holidays.some(r=>r.icsUid===plan.exclusions[0].before.icsUid));
    for(const event of plan.events)assert(result.holidays.some(r=>r.id===event.before.id&&r.icsUid===officialUid(event)));
    if(year===2027)assert(result.holidays.some(r=>r.date==='2027-04-26'&&r.officialEvidence.officialRole==='substitute'));
    assert.deepEqual(shard.regionalLedger,raw);
  }
});
test('Tasmanian Easter Sunday 2027 keeps the UID it was published with, and so does Boxing Day',()=>{
  const shard=regionalShard('AU',2027),p=publish(shard);
  const tas=p.scopes.find(s=>s.path==='AU/TAS'),plan=officialPlans('AU',2027).find(s=>s.path==='AU/TAS');
  assert.equal(tas.publicRows.length,11);
  assert.equal(tas.additions.length,0);
  const easter=tas.publicRows.find(r=>r.date==='2027-03-28');
  assert.equal(easter.name,'Easter Sunday');
  const uid=key=>officialUid(plan.events.find(e=>e.key===key));
  assert.equal(easter.icsUid,uid('easter-sunday'));assert.match(easter.icsUid,/^ev1-/);
  assert.equal(easter.verification,'official-confirmed');
  assert.equal(tas.publicRows.find(r=>r.date==='2027-12-28').icsUid,uid('boxing-substitute'));
  assert.equal(tas.publicRows.find(r=>r.date==='2027-12-28').officialEvidence.officialRole,'substitute');
  assert(!tas.publicRows.some(r=>r.date==='2027-03-30'));
  assert(!officialPlans('AU',2026).some(s=>s.path==='AU/TAS'));
  assert(!officialCountryRows(shard,p).some(r=>r.id===easter.id&&r.scope==='public'));
});

test('Maryland observed employee scope is not a general statutory or federal calendar',()=>{
  for(const year of [2026,2027]) {
    const shard=rootShard('US',year),before=structuredClone(shard),publication=publish(shard);
    const scope=publication.scopes.find(s=>s.path==='US/MD'),plan=officialPlans('US',year).find(s=>s.path==='US/MD');
    const blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
    const reviewed=officialRegionSelection(publication,'US/MD','public',blocked);
    assert.equal(reviewed.status,'complete');
    assert.equal(reviewed.holidays.length,13);
    assert.equal(reviewed.officialScope.basis,'regional-state-employee');
    assert(reviewed.holidays.every(row=>row.legalNature==='sector'&&row.jurisdiction==='US/MD'&&
      row.scope==='extended'&&!row.global&&isOfficialRegionRow(row)));
    assert(reviewed.holidays.some(row=>row.name==="Presidents' Day"));
    assert(reviewed.holidays.some(row=>row.name==='American Indian Heritage Day'));
    assert.equal(reviewed.holidays.some(row=>row.name==='Election Day'),year===2026);
    assert.equal(reviewed.holidays.some(row=>row.date==='2027-12-31'),year===2027);
    assert(!reviewed.holidays.some(row=>row.date===year+'-07-04'));
    assert.equal(reviewed.holidays.some(row=>row.date===year+'-12-25'),year===2026);
    for(const event of plan.events.filter(e=>e.before)) {
      const row=reviewed.holidays.find(r=>r.id===event.before.id);
      assert.equal(row.icsUid,event.before.icsUid);
      assert.equal(row.name,event.name);
    }
    assert(scope.excludedRows.every(row=>row.officialEvidence.status==='outside-reviewed-scope'&&row.legalNature==='statutory'));
    const extended=officialRegionSelection(publication,'US/MD','all',{status:'complete',issues:[],holidays:[...scope.publicRows.filter(r=>!scope.additions.includes(r.id)),...scope.excludedRows]});
    assert.equal(extended.status,'complete');
    for(const row of scope.excludedRows)assert(extended.holidays.some(r=>r.id===row.id&&r.icsUid===row.icsUid));
    assert.equal(officialRegionSelection(publication,'US/MD','all',blocked),blocked);
    assert.equal(officialRegionSelection(publication,'US/VA','public',blocked),blocked);
    const federal=officialCountryRows(shard,publication);
    assert(!federal.some(row=>row.officialEvidence?.basis==='regional-state-employee'||scope.additions.includes(row.id)));
    assert.deepEqual(shard.holidays,before.holidays);
    assert.deepEqual(shard.regionalLedger,before.regionalLedger);
    assert(officialIcsFields(reviewed.holidays[0]).includes('X-HOLIDAY-BASIS:regional-state-employee'));
  }
  assert(onlyCalculated('US',2028,'US/MD'));
});


test('New Hampshire publishes two distinct official bases per exact year, with stable matched UIDs',()=>{
  const path='US/NH', statutory='regional-statutory', employee='regional-state-employee';
  for(const year of [2026,2027]){
    const shard=rootShard('US',year), original=structuredClone(shard);
    const publication=publish(shard);
    const plans=officialPlans('US',year).filter(plan=>plan.path===path);
    assert.equal(plans.length,2);
    const blocked={status:'unavailable',verification:'rule-predicted',issues:[],holidays:[]};
    const automatic=officialRegionSelection(publication,path,'public',blocked);
    const legal=officialRegionSelection(publication,path,'public',blocked,statutory);
    const leave=officialRegionSelection(publication,path,'public',blocked,employee);
    assert.deepEqual(automatic,legal);
    assert.deepEqual(availableOfficialScopes(publication,path).map(entry=>entry.basis),[statutory,employee]);
    assert.equal(legal.holidays.length,11);
    assert.equal(leave.holidays.length,year===2026?10:11);
    assert(legal.holidays.every(row=>row.legalNature==='statutory'&&row.officialEvidence.basis===statutory));
    assert(leave.holidays.every(row=>row.legalNature==='sector'&&row.officialEvidence.basis===employee));
    assert(legal.holidays.some(row=>row.name==='Columbus Day'));
    assert(!leave.holidays.some(row=>row.name==='Columbus Day'));
    assert.equal(legal.holidays.some(row=>row.name==='Election Day'),year===2026);
    assert(!leave.holidays.some(row=>row.name==='Election Day'));
    assert(leave.holidays.some(row=>row.name==='Day after Thanksgiving'));
    assert(!legal.holidays.some(row=>row.name==='Day after Thanksgiving'));
    assert(!legal.holidays.some(row=>row.name.startsWith('Juneteenth')));
    assert(!leave.holidays.some(row=>row.name.startsWith('Juneteenth')));
    assert(legal.holidays.some(row=>row.date===year+'-07-04'));
    assert(!leave.holidays.some(row=>row.date===year+'-07-04'));
    assert.equal(legal.holidays.some(row=>row.date===year+'-07-05'),year===2027);
    assert(leave.holidays.some(row=>row.date===year+(year===2026?'-07-03':'-07-05')));
    assert.equal(leave.holidays.some(row=>row.date===year+'-12-31'),year===2027);
    assert(!legal.holidays.some(row=>row.date===year+'-12-31'));
    for(const plan of plans){
      const result=plan.basis===statutory?legal:leave;
      for(const event of plan.events.filter(event=>event.before)){
        const row=result.holidays.find(row=>row.id===event.before.id);
        assert.equal(row.icsUid,event.before.icsUid);
      }
      const officialScope=evidence.scopes.find(scope=>scope.id===plan.id);
      const comparison=compareScope(officialScope,result.holidays.map(row=>({...row,role:row.identity.role})));
      assert.equal(comparison.matched.length,plan.events.length);
      assert.equal(comparison.extra.length+comparison.missing.length+comparison.ambiguous.length,0);
    }
    const common=legal.holidays.find(row=>row.date===year+'-01-01');
    const shared=leave.holidays.find(row=>row.id===common.id);
    assert.equal(shared.icsUid,common.icsUid);
    assert.notEqual(shared.officialEvidence.officialId,common.officialEvidence.officialId);
    const reverse=buildOfficialPublication(shard,{...officialPublicationRegistry,scopes:[...officialPublicationRegistry.scopes].reverse()});
    assert.deepEqual(officialRegionSelection(reverse,path,'public',blocked),legal);
    assert.equal(officialRegionSelection(publication,path,'all',blocked),blocked);
    assert.equal(officialRegionSelection(publication,path,'all',blocked,employee).status,'unavailable');
    assert.equal(officialRegionSelection(publication,path,'public',blocked,'regional-bank').status,'unavailable');
    const root=officialCountryRows(shard,publication), additions=plans.flatMap(plan=>plan.events.filter(event=>event.newIdentity).map(event=>event.newIdentity.id));
    assert(!root.some(row=>additions.includes(row.id)||row.officialEvidence?.path===path));
    assert(root.some(row=>row.date===year+(year===2026?'-10-12':'-10-11')&&row.name==='Columbus Day'));
    assert.deepEqual(shard.holidays,original.holidays);
    assert.deepEqual(shard.regionalLedger,original.regionalLedger);
  }
  assert(onlyCalculated('US',2028,path));
});

test('multi-basis registry rejects implicit, duplicate or unrelated defaults',()=>{
  const base=officialPublicationRegistry, key='US/NH/2026';
  const plan=base.scopes.find(scope=>scope.id===base.defaultScopes[key]);
  for(const defaults of [{}, {...base.defaultScopes,[key]:'wrong-scope'},
      {...base.defaultScopes,'US/MD/2026':'us-2026-md-state-employee'}]){
    assert.throws(()=>indexOfficialPlans({...base,defaultScopes:defaults}),/default official scope/);
  }
  assert.throws(()=>indexOfficialPlans({...base,scopes:[...base.scopes,{...plan,id:'another-id'}]}),/duplicate official publication scope/);
  const bad=structuredClone(evidence);
  bad.defaultScopes[key]='us-2026-nh-named-employee';
  assert.throws(()=>validatePublicationRegistry(bad,corrections),/revision|correction registry/);
});

test('California 2026 CalHR named excluded-employee dates preserve the eleven historical UID allocations',()=>{
 const s=rootShard('US',2026),before=structuredClone(s),p=publish(s),path='US/CA',basis='regional-state-employee';
 const plan=officialPlans('US',2026).find(p=>p.path===path),blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
 const selected=officialRegionSelection(p,path,'public',blocked,basis);
 assert.equal(selected.status,'complete');assert.equal(selected.holidays.length,11);
 assert.deepEqual(availableOfficialScopes(p,path).map(c=>c.basis),[basis]);
 assert(selected.holidays.every(r=>r.legalNature==='sector'&&r.jurisdiction===path&&isOfficialRegionRow(r)));
 const farm=selected.holidays.find(r=>r.date==='2026-03-31');
 assert.equal(farm.name,'Farmworkers Day');assert.equal(farm.icsUid,plan.events.find(e=>e.key==='farmworkers').before.icsUid);
 assert(selected.holidays.some(r=>r.date==='2026-07-04'&&!r.substitute));
 assert(!selected.holidays.some(r=>['2026-07-03','2026-06-19'].includes(r.date)));
 for(const e of plan.events)assert(selected.holidays.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
 assert.equal(plan.exclusions.length,2);assert.equal(plan.events.filter(e=>!e.before).length,0);
 assert.deepEqual(s.regionalLedger,before.regionalLedger);assert.deepEqual(s.holidays,before.holidays);
 assert(!officialCountryRows(s,p).some(r=>r.officialEvidence?.path===path));
 assert.equal(officialRegionSelection(p,path,'all',blocked),blocked);
 assert.equal(officialRegionSelection(p,'US/CA/LA','public',blocked,basis).status,'unavailable');
 assert.equal(officialRegionSelection(p,path,'public',blocked,'regional-statutory').status,'unavailable');
 // CalHR has not published 2027: calculated dates, marked as such.
 const next=officialRegionSelection(publish(rootShard('US',2027)),path,'public',blocked,basis);
 assert.equal(next.officialScope.projected,true);assert(next.holidays.every(r=>r.verification==='rule-projected'&&!isOfficialRegionRow(r)));
});

test('Delaware independently publishes both DHR years, retains all matched UIDs and excludes only shifted nominal dates',()=>{
 const path='US/DE',basis='regional-state-employee',blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
 for(const year of [2026,2027]){
  const s=rootShard('US',year),before=structuredClone(s),p=publish(s),plan=officialPlans('US',year).find(x=>x.path===path);
  const selected=officialRegionSelection(p,path,'public',blocked,basis);
  assert.equal(selected.status,'complete');assert.equal(selected.holidays.length,12);
  assert.deepEqual(availableOfficialScopes(p,path).map(x=>x.basis),[basis]);
  assert(selected.holidays.every(r=>r.legalNature==='sector'&&r.jurisdiction===path&&isOfficialRegionRow(r)));
  assert.equal(plan.exclusions.length,year===2026?1:3);
  for(const event of plan.events)assert(selected.holidays.some(r=>r.id===event.before.id&&r.icsUid===officialUid(event)));
  for(const item of plan.exclusions)assert(s.regionalLedger.records.some(r=>r.id===item.before.id&&r.icsUid===item.before.icsUid));
  assert(!selected.holidays.some(r=>r.name==='Return Day'||r.name==='Columbus Day'||r.date===year+'-07-04'));
  assert.equal(selected.holidays.some(r=>r.name==='Election Day'),year===2026);
  assert.equal(selected.holidays.some(r=>r.date===year+'-12-31'),year===2027);
  const shift=selected.holidays.find(r=>r.date===year+(year===2026?'-07-03':'-07-05'));
  assert(shift?.substitute);
  assert.equal(officialRegionSelection(p,path,'all',blocked),blocked);
  assert.equal(officialRegionSelection(p,path,'public',blocked,'regional-statutory').status,'unavailable');
  assert.equal(officialRegionSelection(p,path,'public',blocked,'regional-bank').status,'unavailable');
  assert(!officialCountryRows(s,p).some(r=>r.officialEvidence?.path===path));
  assert.deepEqual(s.regionalLedger,before.regionalLedger);assert.deepEqual(s.holidays,before.holidays);
 }
});

test('Delaware 2028 follows the DHR schedule: no New Year date of its own, and Veterans Day observed under a new identity',()=>{
 const path='US/DE',basis='regional-state-employee',blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
 // The 2028 New Year holiday is observed on 2027-12-31, in the 2027 calendar.
 assert(officialPlans('US',2027).find(p=>p.path===path).events.some(e=>e.date==='2027-12-31'));
 const s=regionalShard('US',2028),before=structuredClone(s),p=publish(s),plan=officialPlans('US',2028).find(x=>x.path===path);
 assert.deepEqual(officialPaths('US',2028),[path]);
 const selected=officialRegionSelection(p,path,'public',blocked);
 assert.equal(selected.officialScope.basis,basis);
 assert.deepEqual(selected.holidays.map(r=>r.date),['2028-01-17','2028-04-14','2028-05-29','2028-06-19','2028-07-04','2028-09-04','2028-11-07',
  '2028-11-10','2028-11-23','2028-11-24','2028-12-25']);
 assert(selected.holidays.every(r=>r.verification==='official-confirmed'&&r.legalNature==='sector'&&isOfficialRegionRow(r)));
 const added=plan.events.filter(e=>e.newIdentity);assert.deepEqual(added.map(e=>e.key),['veterans']);
 const veterans=selected.holidays.find(r=>r.id===added[0].newIdentity.id);
 assert(veterans.substitute);assert.equal(veterans.name,'Veterans Day');assert.equal(veterans.officialEvidence.officialRole,'observed');
 assert.deepEqual(plan.exclusions.map(e=>e.before.date),['2028-01-01','2028-11-11']);
 for(const e of plan.events.filter(e=>e.before))assert(selected.holidays.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
 // Employee leave never enters the country-wide list.
 assert.deepEqual(officialCountryRows(s,p),s.holidays);
 assert.deepEqual(s.regionalLedger,before.regionalLedger);
});

test('UK 2028 bank holidays keep matched UIDs, and Scotland takes the two January names from the official schedule',()=>{
 const blocked={status:'unavailable',verification:'rule-predicted',issues:[],holidays:[]};
 const s=regionalShard('GB',2028),before=structuredClone(s),p=publish(s);
 const dates=path=>officialRegionSelection(p,path,'public',blocked).holidays.map(r=>r.date.slice(5));
 const england=['01-03','04-14','04-17','05-01','05-29','08-28','12-25','12-26'];
 assert.deepEqual(dates('GB/ENG'),england);assert.deepEqual(dates('GB/WLS'),england);
 assert.deepEqual(dates('GB/NIR'),[...england,'03-17','07-12'].sort());
 assert.deepEqual(dates('GB/SCT'),['01-03','01-04','04-14','05-01','05-29','08-07','11-30','12-25','12-26']);
 for(const plan of officialPlans('GB',2028)){
  const rows=officialRegionSelection(p,plan.path,'public',blocked).holidays;
  assert(rows.every(r=>r.legalNature==='bank'&&r.verification==='official-confirmed'));
  for(const e of plan.events.filter(e=>e.before))assert(rows.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
  assert(plan.exclusions.some(e=>e.before.date==='2028-01-01'));
 }
 // The engine names January 3 and 4 the other way round. Neither old UID may carry the other holiday.
 const scotland=officialPlans('GB',2028).find(x=>x.path==='GB/SCT'),rows=officialRegionSelection(p,'GB/SCT','public',blocked).holidays;
 assert.deepEqual(rows.slice(0,2).map(r=>[r.date,r.name,r.substitute]),
  [['2028-01-03',"New Year's Day (substitute day)",true],['2028-01-04','2nd January (substitute day)',true]]);
 assert.deepEqual(scotland.events.filter(e=>e.newIdentity).map(e=>e.key),['new-year','jan2']);
 const swapped=scotland.exclusions.filter(e=>['2028-01-03','2028-01-04'].includes(e.before.date));
 assert.deepEqual(swapped.map(e=>e.before.name),['January 2nd (substitute day)',"New Year's Day (substitute day)"]);
 assert(!rows.some(r=>swapped.some(e=>e.before.icsUid===r.icsUid)));
 // The country-wide list already has these dates, so it gains no duplicates.
 assert.deepEqual(officialCountryRows(s,p),s.holidays);
 assert.deepEqual(s.regionalLedger,before.regionalLedger);
});

test('Queensland 2028 adds the Monday after a Saturday New Year as an additional day',()=>{
 const s=regionalShard('AU',2028),p=publish(s),plan=officialPlans('AU',2028).find(x=>x.path==='AU/QLD');
 const rows=officialRegionSelection(p,'AU/QLD','public',{status:'unavailable',holidays:[],issues:[]}).holidays;
 assert.deepEqual(rows.map(r=>r.date.slice(5)),['01-01','01-03','01-26','04-14','04-15','04-16','04-17','04-25','05-01','10-02','12-25','12-26']);
 assert.equal(rows[1].officialEvidence.officialRole,'additional');assert.equal(rows[0].officialEvidence.officialRole,'nominal');
 for(const e of plan.events)assert(rows.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
 assert.deepEqual(plan.exclusions.map(e=>[e.before.date,e.before.name]),[['2028-12-24','Christmas Eve']]);
});

test('ACT 2028 binds all fourteen listed days to assigned UIDs and leaves the August bank holiday out',()=>{
 const s=regionalShard('AU',2028),p=publish(s),plan=officialPlans('AU',2028).find(x=>x.path==='AU/ACT');
 const rows=officialRegionSelection(p,'AU/ACT','public',{status:'unavailable',holidays:[],issues:[]}).holidays;
 assert.deepEqual(rows.map(r=>r.date.slice(5)),['01-01','01-03','01-26','03-13','04-14','04-15','04-16','04-17','04-25','05-29','06-12','10-02','12-25','12-26']);
 assert.equal(rows[1].officialEvidence.officialRole,'additional');assert(rows.every(r=>r.verification==='official-confirmed'));
 for(const e of plan.events)assert(rows.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
 assert.equal(plan.exclusions.length,0);assert.match(plan.scopeNote,/Excludes the bank holiday on the first Monday in August/);
 // No official 2028 list was available for New South Wales.
 assert.deepEqual(officialPaths('AU',2028),['AU/ACT','AU/QLD','AU/TAS']);assert(onlyCalculated('AU',2028,'AU/NSW'));
});

test('Tasmania 2028 moves New Year to Monday and has no Saturday holiday',()=>{
 const s=regionalShard('AU',2028),p=publish(s),plan=officialPlans('AU',2028).find(x=>x.path==='AU/TAS');
 const rows=officialRegionSelection(p,'AU/TAS','public',{status:'unavailable',holidays:[],issues:[]}).holidays;
 // Section 4(a): a weekend New Year's Day is replaced by the Monday, not joined by it. Easter Tuesday is not general.
 assert.deepEqual(rows.map(r=>r.date.slice(5)),['01-03','01-26','03-13','04-14','04-16','04-17','04-25','06-12','12-25','12-26']);
 assert.equal(rows[0].officialEvidence.officialRole,'substitute');assert(rows.every(r=>r.verification==='official-confirmed'));
 for(const e of plan.events.filter(e=>e.before))assert(rows.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
 assert.deepEqual(plan.events.filter(e=>e.retainedUid).map(e=>e.key),['easter-sunday']);assert.equal(plan.exclusions.length,0);
});

test('Alabama 2026 has two reviewed bases with a statutory default, distinct official names and preserved UIDs',()=>{
 const path='US/AL',legal='regional-statutory',bank='regional-bank',blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
 const s=rootShard('US',2026),before=structuredClone(s),p=publish(s);
 assert.deepEqual(availableOfficialScopes(p,path).map(x=>x.basis),[legal,bank]);
 const a=officialRegionSelection(p,path,'public',blocked),b=officialRegionSelection(p,path,'public',blocked,bank);
 assert.equal(a.officialScope.basis,legal);assert.equal(b.officialScope.basis,bank);
 assert.equal(a.holidays.length,13);assert.equal(b.holidays.length,14);
 // The Governor's one-off 2026 day is authorized for banks only. The other 13 dates share their UIDs.
 const after=b.holidays.filter(r=>r.date==='2026-11-27');assert.equal(after.length,1);
 assert.equal(after[0].name,'Day after Thanksgiving');assert.equal(after[0].officialEvidence.officialRole,'one-off');
 assert.deepEqual(a.holidays.map(r=>[r.id,r.icsUid]),b.holidays.filter(r=>r!==after[0]).map(r=>[r.id,r.icsUid]));
 assert(!a.holidays.some(r=>r.date==='2026-11-27'));
 assert(![...before.holidays,...before.regionalLedger.records].some(r=>r.icsUid===after[0].icsUid));
 assert(a.holidays.every(r=>r.legalNature==='statutory'&&isOfficialRegionRow(r)));
 assert(b.holidays.every(r=>r.legalNature==='bank'&&isOfficialRegionRow(r)));
 assert.match(a.holidays.find(r=>r.date==='2026-10-12').name,/Fraternal Day.*American Indian Heritage Day/);
 assert.equal(b.holidays.find(r=>r.date==='2026-10-12').name,'Columbus Day');
 for(const result of [a,b]){
  assert(result.holidays.some(r=>r.name==='Juneteenth'));
  assert(result.holidays.some(r=>r.date==='2026-07-03'&&r.substitute));
  assert(!result.holidays.some(r=>['2026-02-17','2026-07-04','2026-12-01','2026-12-24','2026-12-31'].includes(r.date)));
 }
 assert.equal(officialRegionSelection(p,path,'public',blocked,'regional-state-employee').status,'unavailable');
 assert.equal(officialRegionSelection(p,path,'all',blocked),blocked);
 assert.deepEqual(s.regionalLedger,before.regionalLedger);assert.deepEqual(s.holidays,before.holidays);
 assert(!officialCountryRows(s,p).some(r=>r.officialEvidence?.path===path));
});

test('Alabama 2027 publishes only the statutory basis, on moved dates, with a stated conditional Thanksgiving and no new UIDs',()=>{
 const path='US/AL',legal='regional-statutory',blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
 const s=rootShard('US',2027),before=structuredClone(s),p=publish(s),plan=officialPlans('US',2027).find(e=>e.path===path);
 assert.deepEqual(availableOfficialScopes(p,path).map(x=>x.basis),[legal]);
 const a=officialRegionSelection(p,path,'public',blocked);
 assert.equal(a.officialScope.basis,legal);
 assert.deepEqual(a.holidays.map(r=>r.date),['2027-01-01','2027-01-18','2027-02-15','2027-04-26','2027-05-31','2027-06-07','2027-06-18',
  '2027-07-05','2027-09-06','2027-10-11','2027-11-11','2027-11-25','2027-12-24','2027-12-31']);
 assert.deepEqual(a.holidays.filter(r=>r.substitute).map(r=>r.date),['2027-06-18','2027-07-05','2027-12-24','2027-12-31']);
 assert.equal(a.holidays.at(-1).name,"New Year's Day (2028) Observed");
 // Governor designation of Thanksgiving is still open: never officially confirmed.
 assert(a.holidays.every(r=>r.verification==='official-rule-derived'&&r.legalNature==='statutory'&&isOfficialRegionRow(r)));
 assert.match(plan.scopeNote,/Thanksgiving is conditional/);
 assert(plan.events.every(e=>e.before&&!e.newIdentity));
 for(const e of plan.events)assert(a.holidays.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
 assert.deepEqual(plan.exclusions.map(e=>e.before.date),['2027-06-19','2027-07-04','2027-12-25']);
 for(const basis of ['regional-bank','regional-state-employee','regional-court'])assert.equal(officialRegionSelection(p,path,'public',blocked,basis).status,'unavailable');
 assert.deepEqual(s.regionalLedger,before.regionalLedger);assert.deepEqual(s.holidays,before.holidays);
 assert(!officialCountryRows(s,p).some(r=>r.officialEvidence?.path===path));
 assert(!officialPlans('US',2028).some(e=>e.path===path));
 // California 2027 has no authoritative schedule yet.
 assert(onlyCalculated('US',2027,'US/CA'));
});

test('Maryland D5 does not change the published employee calendar or promote any diagnostic basis',()=>{
 const path='US/MD',basis='regional-state-employee',blocked={status:'unavailable',verification:'rule-predicted',issues:[{code:'gap'}],holidays:[]};
 for(const year of [2026,2027]){
  const s=rootShard('US',year),p=publish(s),plans=officialPlans('US',year).filter(plan=>plan.path===path);
  assert.equal(plans.length,1);assert.equal(plans[0].basis,basis);
  const selection=officialRegionSelection(p,path,'public',blocked);
  assert.equal(selection.officialScope.basis,basis);assert.equal(selection.holidays.length,13);
  assert.deepEqual(availableOfficialScopes(p,path).map(e=>e.basis),[basis]);
  for(const other of ['regional-statutory','regional-bank','regional-court','regional-legal-definition'])assert.equal(officialRegionSelection(p,path,'public',blocked,other).status,'unavailable');
  assert(!selection.holidays.some(r=>r.date==='2026-12-24'));
  assert.equal(selection.holidays.some(r=>r.date==='2027-12-31'),year===2027);
  for(const e of plans[0].events.filter(e=>e.before))assert(selection.holidays.some(r=>r.id===e.before.id&&r.icsUid===officialUid(e)));
 }
});
