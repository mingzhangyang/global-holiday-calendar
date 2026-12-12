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
  return {country,year,holidays,jurisdictionInventory:[country],regionalLedger:{records:[]}};
}
function regionalShard() {
  const country='GB',year=2026,plans=officialPlans(country,year),records=new Map();
  for(const plan of plans)for(const row of beforeRows(plan)) {
    const r=records.get(row.id)??{...row,paths:[],labels:[],type:'public',legalNature:'statutory',providerType:'public',allocation:'new',source:'date-holidays',...identity(row)};
    r.paths.push(plan.path);
    const label=r.labels.find(l=>l.name===row.name);
    if(label)label.paths.push(plan.path);else r.labels.push({name:row.name,localName:row.name,paths:[plan.path]});
    records.set(row.id,r);
  }
  return {country,year,holidays:[],jurisdictionInventory:[country,...plans.map(p=>p.path)],regionalLedger:{records:[...records.values()]}};
}
const publish=shard=>{shard.officialPublication=buildOfficialPublication(shard);return verifyOfficialPublication(shard);};

test('registry covers exactly the reviewed scope events and decisions',()=>{
  assert.deepEqual(validatePublicationRegistry(evidence,corrections),publicationSummary());
  assert.equal(publicationSummary().scopes,26);assert.equal(publicationSummary().events,295);
  assert.equal(publicationSummary().added,10);assert.equal(publicationSummary().excluded,38);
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
