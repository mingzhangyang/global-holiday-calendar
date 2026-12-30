// Independent CI read-back: verify every shard, compare the actual served
// scope in both directions, and prove new UIDs do not reuse any v3 allocation.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { compareScope, digest } from './lib/official-evidence.mjs';
import { validatePublicationRegistry } from './lib/official-publication.mjs';
import { verifyProjections } from './lib/rule-projections.mjs';
import { verifyOfficialPublication, officialCountryRows, officialRegionSelection, officialPublicationRegistry as registry, samePublication, chooseOfficialScope, availableOfficialScopes, officialUid } from '../shared/official-publication.js';
const assert=(v,m)=>{if(!v)throw new Error(m);};
const {values}=parseArgs({options:{'public-data':{type:'string',default:'public/data'},cache:{type:'string',default:'.cache/dataset'}}});
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const evidence=await read(new URL('./config/official-evidence.json',import.meta.url));
const corrections=await read(new URL('./config/official-corrections.json',import.meta.url));
const prior=await read(join(values.cache,'official-evidence-audit.json'));
const report=await read(join(values.cache,'report.json'));
const manifest=await read(join(values['public-data'],'manifest.json'));
const summary=validatePublicationRegistry(evidence,corrections,report.identityAudit?.sha256);
assert(samePublication(summary,manifest.officialPublication)&&samePublication(report.manifest,manifest)&&
  prior.mode==='verified-public-snapshot-comparison'&&prior.summary.publishedComparisons===evidence.scopes.length&&
  prior.officialEvidenceSha256===digest(evidence)&&prior.correctionsSha256===digest(corrections)&&prior.evidenceSha256===registry.evidenceSha256,'official publication audit baseline mismatch');
const dir=join(values['public-data'],'holidays');
// Calculated calendars must follow from today's rules, evidence and engine data.
const projected=new Map((await verifyProjections(await read(new URL('./config/rule-projections.json',import.meta.url)),{evidence,
  rules:await read(new URL('./config/holiday-rules.json',import.meta.url)),intake:await read(new URL('./config/us-state-governance.json',import.meta.url))},(country,year)=>read(join(dir,country,`${year}.json`)))).scopes.map(p=>[p.id,p]));
const uids=new Map(), additions=new Map(), results=[], seen=new Set(), calculated=new Map();
let shards=0,publicRows=0,regionalRecords=0;
for(const country of (await readdir(dir)).sort()) for(const file of (await readdir(join(dir,country))).sort()) {
  const shard=await read(join(dir,country,file));
  assert(shard.country===country&&`${shard.year}.json`===file,'shard path mismatch');shards++;
  for(const row of [...shard.holidays,...shard.regionalLedger.records]) {
    const id=`${country}/${row.id}`;
    assert(!uids.has(row.icsUid)||uids.get(row.icsUid)===id,'legacy UID collision');uids.set(row.icsUid,id);
  }
  publicRows+=shard.holidays.length;regionalRecords+=shard.regionalLedger.records.length;
  const publication=verifyOfficialPublication(shard);
  if(!publication)continue;
  const all=officialCountryRows(shard,publication);
  const byId=new Map(all.map(r=>[r.id,r]));
  // An event that an engine update bound to another row keeps the UID it was published with.
  const kept=new Map(registry.scopes.filter(p=>p.country===country&&p.year===shard.year).flatMap(p=>p.events).filter(e=>e.retainedUid).map(e=>[e.before.id,e.retainedUid]));
  for(const row of shard.holidays)assert([row.icsUid,kept.get(row.id)].includes(byId.get(row.id)?.icsUid),'historical country allocation lost');
  for(const path of new Set(publication.scopes.filter(s=>s.path!==country).map(s=>s.path))) {
    const choices=availableOfficialScopes(publication,path);
    const selected=officialRegionSelection(publication,path,'public',{status:'unavailable',holidays:[],issues:[]});
    assert(choices[0]?.id===chooseOfficialScope(publication.scopes,path)?.id &&
      selected.officialScope?.id===choices[0]?.id,'default official basis drift');
  }
  for(const scoped of publication.scopes) {
    const projection=projected.get(scoped.id);
    if(scoped.projected) {
      assert(projection&&!calculated.has(scoped.id)&&!evidence.scopes.some(s=>s.id===scoped.id),'calculated calendar without a projection');
      const rows=officialRegionSelection(publication,scoped.path,'public',{status:'unavailable',holidays:[],issues:[]},scoped.basis).holidays;
      assert(samePublication(rows.map(r=>[r.date,r.icsUid,r.verification]).sort(),projection.events.map(e=>[e.date,officialUid(e),'rule-projected']).sort()),'calculated calendar differs from its projection');
      calculated.set(scoped.id,scoped.additions.map(id=>`${id}@global-holiday-calendar`));
      continue;
    }
    assert(!projection,'official calendar still marked as calculated');
    const plan=registry.scopes.find(p=>p.id===scoped.id),scope=evidence.scopes.find(s=>s.id===scoped.id);
    assert(!seen.has(scope.id),'duplicate official publication scope');seen.add(scope.id);
    const before=prior.scopes.find(s=>s.id===scope.id).publishedComparison.comparison;
    assert(!before.ambiguous.length&&samePublication(before.matched.map(m=>m.row).sort((a,b)=>a.id.localeCompare(b.id)),
      plan.events.filter(e=>e.before).map(e=>e.before).sort((a,b)=>a.id.localeCompare(b.id)))&&
      samePublication(before.extra.sort((a,b)=>a.id.localeCompare(b.id)),plan.exclusions.map(e=>e.before).sort((a,b)=>a.id.localeCompare(b.id)))&&
      samePublication(before.missing.map(e=>e.key).sort(),plan.events.filter(e=>!e.before).map(e=>e.key).sort()),'publication registry differs from independent baseline comparison');
    const rows=scope.path===scope.country?all.filter(r=>r.scope==='public'):officialRegionSelection(publication,scope.path,'public',{status:'unavailable',holidays:[],issues:[]},scope.basis).holidays;
    assert(rows.every(row=>row.officialEvidence?.scopeId===scope.id && row.officialEvidence?.basis===scope.basis),'published scope mixed bases');
    const comparison=compareScope(scope,rows.map(r=>({id:r.id,date:r.date,name:r.name,role:r.substitute?'substitute':'nominal',icsUid:r.icsUid})));
    assert(!comparison.missing.length&&!comparison.extra.length&&!comparison.ambiguous.length,`published official scope mismatch: ${scope.id}`);
    for(const entry of plan.events) {
      const row=rows.find(r=>r.officialEvidence?.officialId===entry.officialId);
      assert(row&&row.icsUid===officialUid(entry)&&row.id===(entry.before?.id??entry.newIdentity.id),'official allocation drift');
      if(!entry.before){assert(!additions.has(row.icsUid),'duplicate new UID');additions.set(row.icsUid,{country,id:row.id,scope:scope.id});}
    }
    results.push({id:scope.id,matched:comparison.matched.length,added:scoped.additions.length,excluded:scoped.excludedRows.length,
      preserved:comparison.matched.length-scoped.additions.length,officialEvidence:scope.verification});
  }
}
assert(shards===manifest.shardCount&&publicRows===manifest.rowCount&&regionalRecords===manifest.regionalVariantCount&&seen.size===summary.scopes&&additions.size===summary.added,'incomplete publication audit');
for(const uid of additions.keys())assert(!uids.has(uid),'new official UID collides with historical allocation');
const calculatedUids=[...calculated.values()].flat();
assert(calculated.size===projected.size&&calculated.size===summary.projectedScopes&&new Set(calculatedUids).size===calculatedUids.length&&
  calculatedUids.every(uid=>!uids.has(uid)&&!additions.has(uid)),'incomplete or colliding calculated calendars');
await writeFile(join(values.cache,'official-publication-audit.json'),JSON.stringify({schema:'global-holiday-official-publication-audit-v1',summary,sourceShards:shards,
  historicalCountryRows:publicRows,historicalRegionalRecords:regionalRecords,historicalUniqueUids:uids.size,
  newAllocations:[...additions.entries()].map(([uid,row])=>({uid,...row})),results},null,2)+'\n');
console.log(`Official publication verified: ${summary.scopes} exact scopes, ${summary.events} events, ${summary.added} new UIDs; ${calculated.size} calculated calendars; ${uids.size} historical allocations retained.`);
