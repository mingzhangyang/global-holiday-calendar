// Run after the independent identity, official publication and legal audits.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { compareScope,digest,engineScopeRows,publishedScopeRows } from './lib/official-evidence.mjs';
import { validatePublicationRegistry } from './lib/official-publication.mjs';
import { exactReviewCandidates,rankUsReviewQueue } from './lib/us-legal-review.mjs';
import { scopeKey,validateIntake,compareDiagnostic,summarizeSlots,priorityStates,legalPriorityStates,recommendNextStateBatch,renderChecklist } from './lib/state-governance.mjs';
import { validRegionalLedger,selectRegionalClaims } from '../shared/regional-ledger.js';
import { validPublicIdentityRows } from '../shared/public-identity.js';
import { isCalendarBasis } from '../shared/calendar-basis.js';
import { availableOfficialScopes,officialPublicationRegistry as registry,servedRegistry,officialRegionSelection,verifyOfficialPublication,samePublication } from '../shared/official-publication.js';
const {values}=parseArgs({options:{cache:{type:'string',default:'.cache/dataset'},'public-data':{type:'string',default:'public/data'}}});
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const cfg=async name=>json(new URL('./config/'+name+'.json',import.meta.url));
const config=await cfg('us-state-governance'),evidence=await cfg('official-evidence'),corrections=await cfg('official-corrections'),identity=await cfg('identity-registry'),legalEvidence=await cfg('us-legal-review');
validateIntake(config);
const report=await json(join(values.cache,'report.json')),manifest=await json(join(values['public-data'],'manifest.json'));
const official=await json(join(values.cache,'official-publication-audit.json')),evidenceAudit=await json(join(values.cache,'official-evidence-audit.json')),legal=await json(join(values.cache,'us-legal-review-audit.json'));
const summary=validatePublicationRegistry(evidence,corrections,report.identityAudit?.sha256);
assert(report.failures?.length===0&&report.inputHash===manifest.inputHash&&samePublication(report.manifest,manifest)&&report.sourceVersion===identity.sourceVersion&&report.identityAudit?.sha256===identity.evidenceSha256&&manifest.shardCount===identity.shards&&manifest.identityRegistry===identity.version,'invalid data baseline');
assert(samePublication(summary,manifest.officialPublication)&&samePublication(official.summary,summary)&&official.sourceShards===manifest.shardCount&&official.historicalCountryRows===manifest.rowCount&&official.historicalRegionalRecords===manifest.regionalVariantCount&&evidenceAudit.mode==='verified-public-snapshot-comparison'&&evidenceAudit.officialEvidenceSha256===digest(evidence)&&evidenceAudit.correctionsSha256===digest(corrections)&&evidenceAudit.evidenceSha256===identity.evidenceSha256&&legal.mode==='verified-raw-ledger-comparison'&&legal.reportInputHash===report.inputHash&&legal.evidenceSha256===identity.evidenceSha256&&legal.legalEvidenceSha256===digest(legalEvidence),'audit provenance mismatch');
const rawPriority=rankUsReviewQueue(report),resultMap=new Map(official.results.map(s=>[s.id,s]));
assert(resultMap.size===official.results.length&&resultMap.size===registry.scopes.length&&registry.scopes.every(p=>resultMap.has(p.id)),'publication audit scope mismatch');
const rawQueue=new Map();
for(const shard of report.regionalReviewQueue.filter(s=>s.country===config.country))for(const item of shard.blocked)rawQueue.set([item.path,shard.year,item.scope].join('|'),item.issues);
const identityPath=join(values.cache,'identity-candidates.jsonl'),hash=createHash('sha256'),engines=new Map(),seen=new Set();
for await(const chunk of createReadStream(identityPath))hash.update(chunk);
assert.equal(hash.digest('hex'),identity.evidenceSha256,'identity evidence drift');
for await(const line of createInterface({input:createReadStream(identityPath),crlfDelay:Infinity})){
 const shard=JSON.parse(line),key=shard.country+'/'+shard.year;
 assert(shard.schema==='global-holiday-identity-candidates-v1'&&!seen.has(key),'invalid identity shard '+key);seen.add(key);
 if(shard.country===config.country)engines.set(shard.year,shard);
}
assert.equal(seen.size,identity.shards,'incomplete identity evidence');
const slots=[],usedIntakes=new Set(),usedPublished=new Set(),usedLegal=new Set(),usedQueue=new Set();
const selectionChecks={automaticDefaults:0,explicitPublicAvailable:0,explicitPublicCalculated:0,explicitPublicRefused:0,explicitExtendedRefused:0};
const supportedBases=config.bases.filter(isCalendarBasis);
const sourceRecords=(ids,catalog)=>ids.map(id=>({id,...catalog[id]}));
const publishedKeys=new Set(registry.scopes.map(scopeKey));
assert(config.intakes.every(s=>!publishedKeys.has(scopeKey(s))),'intake overlaps published basis; archive intake explicitly before promotion');
for(let year=manifest.years[0];year<=manifest.years[1];year++){
 const engine=engines.get(year),shard=await json(join(values['public-data'],'holidays',config.country,year+'.json'));
 assert(engine&&shard.country===config.country&&shard.year===year&&shard.schema===manifest.schema&&shard.identityRegistry===manifest.identityRegistry&&shard.sourceVersion===manifest.sourceVersion&&samePublication(engine.jurisdictionInventory,shard.jurisdictionInventory)&&validPublicIdentityRows(shard.holidays,config.country)&&validRegionalLedger(shard.regionalLedger,config.country,year,shard.jurisdictionInventory,shard.holidays),'invalid exact regional ledger '+year);
 const publication=verifyOfficialPublication(shard);
 for(const path of shard.jurisdictionInventory.filter(p=>p!==config.country)){
  const raw={},served={},rawSelections={};
  for(const scope of ['public','all']){
   const selection=selectRegionalClaims(shard.regionalLedger,path,scope),k=[path,year,scope].join('|'),expected=rawQueue.get(k)??[];
   assert(samePublication(selection.issues,expected),'raw queue drift '+k);
   if(rawQueue.has(k))usedQueue.add(k);
   rawSelections[scope]=selection;
   raw[scope]={ready:selection.status==='complete',issues:selection.issues};
   served[scope]=officialRegionSelection(publication,path,scope,selection).status;
  }
  served.browse=officialRegionSelection(publication,path,'public',selectRegionalClaims(shard.regionalLedger,path,'public',{allowPartial:true})).status;
  // Calculated calendars are served but are not reviewed coverage: their basis stays pending.
  const choices=availableOfficialScopes(publication,path),calculated=choices.filter(choice=>choice.projected);
  const published=choices.filter(choice=>!choice.projected).map(choice=>{
   const plan=registry.scopes.find(p=>p.id===choice.id),audited=resultMap.get(choice.id),sourceScope=evidence.scopes.find(s=>s.id===choice.id);
   assert(plan&&audited&&sourceScope&&plan.year===year&&plan.path===path&&plan.basis===choice.basis&&!usedPublished.has(plan.id),'invalid served scope '+choice.id);
   const selected=officialRegionSelection(publication,path,'public',{status:'unavailable',holidays:[],issues:[]},choice.basis);
   assert(selected.status==='complete'&&selected.officialScope?.id===choice.id&&selected.holidays.length===audited.matched&&audited.added===plan.events.filter(e=>!e.before).length&&audited.excluded===plan.exclusions.length&&audited.preserved===audited.matched-audited.added,'publication readback mismatch '+choice.id);
   usedPublished.add(plan.id);
   return {...audited,basis:choice.basis,default:choice===choices[0],scopeNote:sourceScope.scopeNote,sources:sourceRecords(sourceScope.sourceIds,evidence.sources)};
  });
  // Cross-check every real path/year, including regions with no reviewed
  // authority. Use the real raw selection as fallback input so a refusal
  // cannot accidentally pass by returning an already empty synthetic value.
  const automatic=officialRegionSelection(publication,path,'public',rawSelections.public);
  const planGroup=servedRegistry.scopes.filter(p=>p.path===path&&p.year===year);
  const expectedDefault=planGroup.length===1?planGroup[0].id:servedRegistry.defaultScopes[path+'/'+year];
  assert(planGroup.length===published.length+calculated.length&&choices[0]?.id===expectedDefault&&automatic.officialScope?.id===expectedDefault,'default basis drift '+path+'/'+year);
  if(!expectedDefault)assert(samePublication(automatic,rawSelections.public),'unexpected automatic overlay '+path+'/'+year);
  else assert(samePublication(automatic,officialRegionSelection(publication,path,'public',rawSelections.public,choices[0].basis)),'automatic/explicit default mismatch '+path+'/'+year);
  selectionChecks.automaticDefaults++;
  for(const basis of supportedBases){
   const selected=officialRegionSelection(publication,path,'public',rawSelections.public,basis);
   const expected=published.find(p=>p.basis===basis);
   if(expected){
    assert(selected.status==='complete'&&selected.officialScope?.id===expected.id&&selected.holidays.length===expected.matched&&selected.holidays.every(r=>r.officialEvidence?.basis===basis),'explicit basis mismatch '+path+'/'+year+'/'+basis);
    selectionChecks.explicitPublicAvailable++;
   }else if(calculated.some(c=>c.basis===basis)){
    assert(selected.status==='complete'&&selected.officialScope?.projected===true&&selected.holidays.length>0&&selected.holidays.every(r=>r.verification==='rule-projected'&&r.officialEvidence?.basis===basis),'calculated basis mismatch '+path+'/'+year+'/'+basis);
    selectionChecks.explicitPublicCalculated++;
   }else{
    assert(selected.status==='unavailable'&&!selected.holidays.length&&!selected.officialScope,'unreviewed public basis leaked '+path+'/'+year+'/'+basis);
    selectionChecks.explicitPublicRefused++;
   }
   const extended=officialRegionSelection(publication,path,'all',rawSelections.all,basis);
   assert(extended.status==='unavailable'&&!extended.holidays.length&&!extended.officialScope,'explicit extended basis leaked '+path+'/'+year+'/'+basis);
   selectionChecks.explicitExtendedRefused++;
  }
  const diagnostics=[];
  for(const s of legal.scopes.filter(s=>s.path===path&&s.year===year)){
   assert(s.state==='diagnostic-only'&&!usedLegal.has(s.id),'invalid legal diagnostic '+s.id);usedLegal.add(s.id);
   diagnostics.push({...s,sources:sourceRecords(s.sourceIds,legal.sources)});
  }
  const intakes=config.intakes.filter(s=>s.path===path&&s.year===year).map(s=>{
   usedIntakes.add(s.id);
   const entry={...s,sources:sourceRecords(s.sourceIds,config.sources)};
   if(s.status==='diagnostic-only'){
    assert(!diagnostics.some(d=>d.basis===s.basis),'duplicate diagnostic basis '+s.id);
    diagnostics.push({...entry,comparison:{engine:compareDiagnostic(s,engineScopeRows(engine,s),exactReviewCandidates(engine,path,'engine'),compareScope),ledger:compareDiagnostic(s,publishedScopeRows(shard,s),exactReviewCandidates(shard,path,'ledger'),compareScope)}});
   }
   return entry;
  });
  const pendingBases=config.bases.filter(b=>!published.some(p=>p.basis===b)&&!diagnostics.some(d=>d.basis===b));
  slots.push({path,year,raw,served,published,diagnostics,intakes,pendingBases});
 }
}
assert.equal(usedIntakes.size,config.intakes.length,'unknown intake path/year');
assert.equal(usedQueue.size,rawQueue.size,'unknown raw queue path/year');
assert.equal(usedPublished.size,registry.scopes.filter(s=>s.path.startsWith(config.country+'/')).length,'unaccounted regional publication');
assert.equal(usedLegal.size,legal.scopes.length,'unaccounted legal diagnostic');
const totals=summarizeSlots(slots),baseline=rawPriority.summary;
assert(totals.pathYears===baseline.pathYears&&totals.rawPublicReady===baseline.publicReady&&totals.rawAllReady===baseline.allReady,'raw coverage mismatch');
const stateSlots=slots.filter(s=>s.path.split('/').length===2&&s.path!=='US/DC'),focus=s=>config.focusYears.includes(s.year);
assert(stateSlots.length===50*(manifest.years[1]-manifest.years[0]+1)&&config.focusYears.every(y=>stateSlots.filter(s=>s.year===y).length===50),'US state denominator drift');
assert(config.nextBatch.every(path=>slots.some(s=>s.path===path)),'unknown next batch path');
assert.equal(selectionChecks.automaticDefaults,slots.length,'incomplete default acceptance');
assert.equal(selectionChecks.explicitPublicAvailable,totals.publishedBases,'published basis acceptance mismatch');
assert.equal(selectionChecks.explicitPublicAvailable+selectionChecks.explicitPublicCalculated+selectionChecks.explicitPublicRefused,slots.length*supportedBases.length,'incomplete public basis acceptance');
assert.equal(selectionChecks.explicitExtendedRefused,slots.length*supportedBases.length,'incomplete extended basis acceptance');
const output={schema:'global-holiday-us-state-governance-v1',revision:config.revision,inputHash:report.inputHash,identitySha256:identity.evidenceSha256,intakeSha256:digest(config),officialEvidenceSha256:digest(evidence),correctionsSha256:digest(corrections),publicationRevision:registry.revision,mode:'verified-generated-ledger-and-publication-readback',focusYears:config.focusYears,nextBatch:config.nextBatch,
 coverage:{allRegions:totals,allRegionsFocus:summarizeSlots(slots.filter(focus)),states:summarizeSlots(stateSlots),statesFocus:summarizeSlots(stateSlots.filter(focus))},
 historicalAllocations:{countryRows:official.historicalCountryRows,regionalRecords:official.historicalRegionalRecords,uniqueUids:official.historicalUniqueUids},
 rawPriority,priority:priorityStates(slots,config.focusYears),legalPriority:legalPriorityStates(slots,config.focusYears),
 recommendedNextBatch:recommendNextStateBatch(slots,config.focusYears,config.nextBatch),selectionChecks,slots};
await writeFile(join(values.cache,'us-state-governance.json'),JSON.stringify(output,null,2)+'\n');
await writeFile(join(values.cache,'us-state-governance-checklist.md'),renderChecklist(output));
console.log('US state governance: '+JSON.stringify(output.coverage.statesFocus));
