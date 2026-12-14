import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePublicationRegistry } from '../lib/official-publication.mjs';
import { compareScope } from '../lib/official-evidence.mjs';
import { officialPlans, buildOfficialPublication, verifyOfficialPublication, officialCountryRows, officialRegionSelection, publicationSummary } from '../../shared/official-publication.js';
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
const publish=shard=>{shard.officialPublication=buildOfficialPublication(shard);return verifyOfficialPublication(shard);};

test('registry covers exactly the reviewed scope events and decisions',()=>{
  assert.deepEqual(validatePublicationRegistry(evidence,corrections),publicationSummary());
  assert.equal(publicationSummary().scopes,35);assert.equal(publicationSummary().events,400);
  assert.equal(publicationSummary().added,14);assert.equal(publicationSummary().excluded,59);
  assert.throws(()=>validatePublicationRegistry(evidence,corrections,'0'.repeat(64)),/revision drift/);
});
test('CN authoritative statutory dates and partial-citizen exclusions preserve legacy allocations',()=>{
  const s=rootShard(),original=structuredClone(s.holidays),p=publish(s),all=officialCountryRows(s,p),pub=all.filter(r=>r.scope==='public');
  assert.equal(pub.length,13);assert.equal(all.length,original.length+2);
  assert(pub.some(r=>r.date==='2026-05-02'));assert(pub.some(r=>r.date==='2026-02-19'));
  assert(!pub.some(r=>r.date==='2026-03-08'));assert(all.some(r=>r.date==='2026-03-08'&&r.officialEvidence.status==='outside-reviewed-scope'));
  for(const r of original)assert.equal(all.find(v=>v.id===r.id).icsUid,r.icsUid);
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
  const newRows=officialCountryRows(s,p);assert(newRows.every(r=>r.scope==='extended'&&!r.global&&r.jurisdiction==='GB/SCT'));
  assert.equal(newRows.length,1);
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
  const s=rootShard(),event=officialPlans('CN',2026)[0].events.find(e=>!e.before);
  s.holidays.push({...s.holidays[0],scope:'extended',id:event.newIdentity.id});assert.throws(()=>buildOfficialPublication(s),/collides/);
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
    for(const event of plan.events)assert(result.holidays.some(r=>r.id===event.before.id&&r.icsUid===event.before.icsUid));
    if(year===2027)assert(result.holidays.some(r=>r.date==='2027-04-26'&&r.officialEvidence.officialRole==='substitute'));
    assert.deepEqual(shard.regionalLedger,raw);
  }
});
test('Tasmanian Easter Sunday is added only for reviewed 2027 without replacing Boxing Day UID',()=>{
  const shard=regionalShard('AU',2027),p=publish(shard);
  const tas=p.scopes.find(s=>s.path==='AU/TAS'),plan=officialPlans('AU',2027).find(s=>s.path==='AU/TAS');
  assert.equal(tas.publicRows.length,11);
  assert.equal(tas.additions.length,1);
  const easter=tas.publicRows.find(r=>r.date==='2027-03-28');
  assert.equal(easter.name,'Easter Sunday');
  assert.equal(easter.icsUid,tas.additions[0]+'@global-holiday-calendar');
  assert.equal(easter.verification,'official-confirmed');
  assert.equal(tas.publicRows.find(r=>r.date==='2027-12-28').icsUid,plan.events.find(e=>e.key==='boxing-substitute').before.icsUid);
  assert.equal(tas.publicRows.find(r=>r.date==='2027-12-28').officialEvidence.officialRole,'substitute');
  assert(!tas.publicRows.some(r=>r.date==='2027-03-30'));
  assert(!officialPlans('AU',2026).some(s=>s.path==='AU/TAS'));
  const countryRows=officialCountryRows(shard,p);
  assert(countryRows.some(r=>r.id===easter.id&&r.scope==='extended'&&!r.global&&r.jurisdiction==='AU/TAS'));
  assert(!countryRows.some(r=>r.id===easter.id&&r.scope==='public'));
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
  assert(!officialPlans('US',2028).some(p=>p.path==='US/MD'));
});
