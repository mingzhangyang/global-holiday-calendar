import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateEvidence, digest, engineScopeRows, compareScope, reconcileScope,
  publishedScopeRows, expandWorkSchedule } from '../lib/official-evidence.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url),'utf8'));
const evidence = read('../config/official-evidence.json');
const corrections = read('../config/official-corrections.json');
const scopeFor = id => evidence.scopes.find(s=>s.id===id);
const id = ch => 'ev1-'+ch.repeat(64);
const row = (ch,date,name,role='nominal',path='GB/SCT')=>({id:id(ch),date,name,role,path,sourceKey:'test-rule',providerType:'public',migration:[]});
const scope = {id:'test-scope',country:'GB',year:2026,path:'GB/SCT',basis:'regional-bank',comparisonPolicy:'reviewed',verification:'official-confirmed',sourceIds:['gb-gov'],events:[
  {key:'one',date:'2026-06-15',name:'One',aliases:['One'],role:'one-off'},
  {key:'two',date:'2026-06-15',name:'Two',aliases:['Two'],role:'nominal'}
]};
const add = {id:'add-one',scopeId:scope.id,action:'add-to-scope',eventKey:'one',after:{key:'one',date:'2026-06-15',name:'One',role:'one-off'}};
const omit = before => ({id:'omit-other',scopeId:scope.id,action:'exclude-from-scope',before:Object.fromEntries(Object.entries(before).filter(([k])=>k!=='migration'))});

test('checked-in evidence validates and covers nine countries, both target years and historical cases',()=>{
  assert.equal(validateEvidence(evidence,corrections),true);
  const countries = ['AU','CA','CN','DE','FR','GB','IN','JP','US'];
  for(const country of countries)for(const year of [2026,2027])assert.ok(evidence.scopes.some(s=>s.country===country&&s.year===year));
  assert.equal(evidence.scopes.length,53);assert.equal(corrections.decisions.length,100);
  assert.equal(corrections.decisions.filter(d=>d.action==='add-to-scope').length,19);
});
test('same-date events require independent identity matches',()=>{
  const r=compareScope(scope,[row('a','2026-06-15','One'),row('b','2026-06-15','Other')]);
  assert.deepEqual(r.missing.map(e=>e.key),['two']);assert.equal(r.extra[0].name,'Other');
});
test('two rows with same name and date remain ambiguous',()=>{
  const r=compareScope(scope,[row('a','2026-06-15','One'),row('b','2026-06-15','One')]);
  assert.equal(r.ambiguous.length,1);assert.equal(r.matched.length,0);
});
test('one row cannot satisfy two official identities',()=>{
  const s={...scope,events:scope.events.map(e=>({...e,aliases:['One']}))};
  const r=compareScope(s,[row('a','2026-06-15','One')]);assert.equal(r.ambiguous.length,2);assert.equal(r.matched.length,0);
});
test('exact role requirement distinguishes nominal from substitute',()=>{
  const s={...scope,events:[{...scope.events[0],engineRole:'substitute'}]};
  const r=compareScope(s,[row('a','2026-06-15','One','nominal'),row('b','2026-06-15','One','substitute')]);
  assert.equal(r.matched[0].row.id,id('b'));assert.equal(r.extra[0].id,id('a'));
});
test('explicit reviewed additions and exclusions create separate scoped projection without mutating UID links',()=>{
  const two={...row('b','2026-06-15','Two'),migration:[{legacyId:'old-two',legacyUid:'legacy-uid',status:'one-to-one-candidate'}]};
  const extra=row('c','2026-06-16','Other');const rows=[two,extra],before=structuredClone(rows);
  const result=reconcileScope(scope,rows,[add,omit(extra)]);
  assert.equal(result.state,'scope-reconciled');assert.equal(result.projection.length,2);
  assert.equal(result.projection[0].corrected,true);assert.equal(result.projection[0].sourceCandidateId,null);
  assert.equal(result.projection[1].legacyLinks[0].legacyUid,'legacy-uid');assert.deepEqual(rows,before);
  assert.ok(result.projection.every(x=>x.id.startsWith('of1-')&&!('icsUid' in x)));
});
test('unreviewed differences fail closed and do not produce a projection',()=>{
  const r=reconcileScope(scope,[row('b','2026-06-15','Two')],[]);assert.equal(r.state,'review-required');assert.equal(r.projection,null);
});
test('stale additions, altered tuple, wrong jurisdiction and stale exclusions are rejected',()=>{
  const two=row('b','2026-06-15','Two'),extra=row('c','2026-06-16','Other');
  assert.throws(()=>reconcileScope(scope,[two,row('a','2026-06-15','One')],[add]),/stale/);
  assert.throws(()=>reconcileScope(scope,[two],[{...add,after:{...add.after,date:'2026-06-16'}}]),/stale/);
  assert.throws(()=>reconcileScope(scope,[two,extra],[{...omit(extra),before:{...omit(extra).before,path:'GB/ENG'}}]),/stale/);
  assert.throws(()=>reconcileScope(scope,[two],[omit(extra)]),/stale/);
  assert.throws(()=>reconcileScope(scope,[two],[{...add,scopeId:'other'}]),/cross-scope/);
});
test('source register digest and effective date enforce evidence revision boundaries',()=>{
  const e=structuredClone(evidence);e.scopes[0].events[0].date='2026-01-02';assert.throws(()=>validateEvidence(e,corrections));
  const changed=structuredClone(evidence);changed.sources['cn-law-2025'].effectiveFrom='2027-01-01';
  assert.throws(()=>validateEvidence(changed,{...corrections,officialEvidenceSha256:digest(changed)}),/effective/);
});
test('duplicate scope and correction identities rejected',()=>{
  const e=structuredClone(evidence);e.scopes.push(e.scopes[0]);assert.throws(()=>validateEvidence(e,{...corrections,officialEvidenceSha256:digest(e)}),/scope/);
  assert.throws(()=>validateEvidence(evidence,{...corrections,decisions:[...corrections.decisions,corrections.decisions[0]]}),/correction/);
});
test('non-equivalent sector scopes stay diagnostic; no national override',()=>{
  const s={...scope,comparisonPolicy:'diagnostic'};
  assert.equal(reconcileScope(s,[],[]).state,'diagnostic-only');assert.equal(reconcileScope(s,[],[]).projection,null);
  assert.throws(()=>reconcileScope(s,[],[add]),/diagnostic/);
  const in2027=scopeFor('in-2027-printing-press-delhi-dl');assert.equal(in2027.events.filter(e=>e.date==='2027-08-15').length,2);
});
test('exact engine path does not inherit parent or unrelated child claims',()=>{
  const make=(ch,paths,labels)=>({id:id(ch),date:'2026-06-15',source:'date-holidays',providerType:'public',legalNature:'statutory',sourceKey:'rule',role:'nominal',observedPaths:paths,labels});
  const shard={country:'GB',year:2026,jurisdictionInventory:['GB','GB/SCT','GB/ENG'],migration:[],records:[
    make('a',['GB'],[{name:'Parent',paths:['GB']}]),make('b',['GB/SCT'],[{name:'One',paths:['GB/SCT']}]),make('c',['GB/ENG'],[{name:'Other',paths:['GB/ENG']}])
  ]};assert.deepEqual(engineScopeRows(shard,scope).map(r=>r.name),['One']);
});
test('actual published scope uses independent row IDs and exact regional labels',()=>{
  const shard={country:'GB',year:2026,jurisdictionInventory:['GB','GB/SCT','GB/ENG'],holidays:[{id:'legacy',date:'2026-06-15',name:'National',scope:'public',icsUid:'legacy-uid'}],regionalLedger:{records:[
    {id:'reg',date:'2026-06-15',role:'nominal',icsUid:'regional-uid',legalNature:'statutory',paths:['GB/SCT'],labels:[{name:'Two',paths:['GB/SCT']}]},
    {id:'other',date:'2026-06-15',role:'nominal',icsUid:'other-uid',legalNature:'statutory',paths:['GB/ENG'],labels:[{name:'One',paths:['GB/ENG']}]}
  ]}};
  assert.deepEqual(publishedScopeRows(shard,scope).map(r=>[r.id,r.name,r.icsUid]),[['reg','Two','regional-uid']]);
  assert.deepEqual(publishedScopeRows(shard,{...scope,path:'GB'}).map(r=>r.id),['legacy']);
});
test('Chinese statutory and rest-work dates are distinct, historical 2024 does not inherit 2025 law',()=>{
  for(const [year,legal,rest,work] of [[2024,11,28,8],[2026,13,33,6],[2027,13,29,5]]){
    const spec=scopeFor(`cn-${year}-national-statutory`),schedule=evidence.workSchedules.find(s=>s.year===year),expanded=expandWorkSchedule(schedule,spec);
    assert.deepEqual([expanded.statutoryDays,expanded.restDays,expanded.makeupWorkdays],[legal,rest,work]);
    assert.equal(expanded.days.some(d=>d.date===`${year}-05-02`&&d.statutory),year!==2024);
    assert.ok(expanded.days.filter(d=>d.kind==='makeup-workday').every(d=>!d.statutory));
  }
});
test('overlapping rest blocks, invalid calendar dates, work/rest collision rejected',()=>{
  const spec=scopeFor('cn-2026-national-statutory'),base=evidence.workSchedules.find(s=>s.year===2026);
  assert.throws(()=>expandWorkSchedule({...base,makeupWorkdays:['2026-01-03']},spec),/makeup/);
  assert.throws(()=>expandWorkSchedule({...base,blocks:[...base.blocks,{key:'overlap',from:'2026-01-03',through:'2026-01-05'}]},spec),/overlapping/);
  assert.throws(()=>expandWorkSchedule({...base,blocks:[...base.blocks,{key:'bad',from:'2026-02-30',through:'2026-02-30'}]},spec),/invalid/);
});
test('competing annual work schedules for the same country and year are rejected',()=>{
  const base=evidence.workSchedules.find(s=>s.country==='CN'&&s.year===2026);
  const alternate=structuredClone(base),spec=scopeFor('cn-2026-national-statutory');
  alternate.id='cn-2026-annual-rest-work-revised';
  alternate.blocks.find(b=>b.key==='new-year').through='2026-01-04';
  alternate.makeupWorkdays=alternate.makeupWorkdays.filter(date=>date!=='2026-01-04');
  assert.equal(expandWorkSchedule(base,spec).days.find(d=>d.date==='2026-01-04').kind,'makeup-workday');
  assert.equal(expandWorkSchedule(alternate,spec).days.find(d=>d.date==='2026-01-04').kind,'announced-rest');
  for(const workSchedules of [[...evidence.workSchedules,alternate],[alternate,...evidence.workSchedules]]){
    const e={...evidence,workSchedules};
    assert.throws(()=>validateEvidence(e,{...corrections,officialEvidenceSha256:digest(e)}),/duplicate work schedule country\/year CN\/2026/);
  }
});
test('annual schedule uniqueness is independent of ID and allows distinct years',()=>{
  assert.equal(validateEvidence(evidence,corrections),true);
  const base=evidence.workSchedules.find(s=>s.country==='CN'&&s.year===2026);
  const e={...evidence,workSchedules:[...evidence.workSchedules,{...base,id:'cn-2026-annual-rest-work-copy'}]};
  assert.throws(()=>validateEvidence(e,{...corrections,officialEvidenceSha256:digest(e)}),/duplicate work schedule country\/year CN\/2026/);
});
test('annual schedule IDs remain unique across distinct years',()=>{
  const e=structuredClone(evidence);
  e.workSchedules.find(s=>s.year===2027).id=e.workSchedules.find(s=>s.year===2026).id;
  assert.throws(()=>validateEvidence(e,{...corrections,officialEvidenceSha256:digest(e)}),/invalid work schedule/);
});
