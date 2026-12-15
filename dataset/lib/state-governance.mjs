// Read-only state governance helpers. Never imported by the runtime.
function must(ok,message){if(!ok)throw Error(message);}

function unique(a){return Array.isArray(a)&&new Set(a).size===a.length;}

function textValue(v){return typeof v==="string"&&v.trim()===v&&v.length>0;}

function dateOk(d){return typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;}

// Standard weekend observance is adjacent; exceptional rescheduling must cite
// the exact reviewed date pair from a content-read source in this intake.
function validObservation(e,s,c){
 const exception=e.observationException;
 if(e.date===e.nominalDate)return exception===undefined;
 if(Math.abs(Number(e.nominalDate.slice(0,4))-s.year)>1)return false;
 const nominal=new Date(e.nominalDate+"T00:00:00Z"),delta=(Date.parse(e.date+"T00:00:00Z")-nominal.getTime())/86400000;
 const standard=(nominal.getUTCDay()===6&&delta===-1)||(nominal.getUTCDay()===0&&delta===1);
 if(exception===undefined)return standard;
 return exception!==null&&typeof exception==="object"&&textValue(exception.reason)&&exception.date===e.date&&exception.nominalDate===e.nominalDate&&s.sourceIds.includes(exception.sourceId)&&c.sources[exception.sourceId].retrievalStatus==="content-read";
}

function scopeKey(s){return [s.path,s.year,s.basis].join("|");}

function validateIntake(c){
 must(c?.schema==="global-holiday-state-governance-intake-v1"&&/^[A-Z]{2}$/.test(c.country)&&textValue(c.revision)&&unique(c.focusYears)&&c.focusYears.length>0&&c.focusYears.every(y=>Number.isInteger(y)&&y>=2015&&y<=2035)&&unique(c.bases)&&c.bases.length>0&&c.bases.every(b=>/^regional-[a-z-]+$/.test(b))&&unique(c.nextBatch)&&Array.isArray(c.intakes)&&c.sources&&typeof c.sources==="object"&&!Array.isArray(c.sources),"invalid intake envelope");
 const pathOk=p=>typeof p==="string"&&p.startsWith(c.country+"/")&&/^[A-Z]{2}(\/[A-Z0-9_-]+){1,2}$/.test(p);
 must(c.nextBatch.every(pathOk),"invalid batch path");
 for(const [id,s] of Object.entries(c.sources))must(/^[a-z0-9-]+$/.test(id)&&textValue(s.authority)&&textValue(s.document)&&/^https:\/\/[a-z0-9.-]+(?:\/[^\s]*)?$/i.test(s.url)&&dateOk(s.checkedOn)&&["content-read","locator-only"].includes(s.retrievalStatus)&&unique(s.years)&&s.years.length>0&&s.years.every(y=>Number.isInteger(y)&&y>=2015&&y<=2035),"invalid source "+id);
 const ids=new Set(),tuples=new Set();
 for(const s of c.intakes){
  must(textValue(s.id)&&!ids.has(s.id)&&!tuples.has(scopeKey(s))&&s.country===c.country&&pathOk(s.path)&&c.focusYears.includes(s.year)&&c.bases.includes(s.basis)&&["pending-review","diagnostic-only"].includes(s.status)&&textValue(s.scopeNote)&&unique(s.sourceIds)&&s.sourceIds.every(id=>Object.hasOwn(c.sources,id)&&c.sources[id].years.includes(s.year))&&Array.isArray(s.events),"invalid intake "+s.id);
  ids.add(s.id);tuples.add(scopeKey(s));
  must(s.status==="diagnostic-only"?s.events.length>0&&s.sourceIds.length>0&&s.sourceIds.every(id=>c.sources[id].retrievalStatus==="content-read"):s.events.length===0,"invalid diagnostic coverage "+s.id);
  must(unique(s.events.map(e=>e.key)),"duplicate event key "+s.id);
  for(const e of s.events)must(textValue(e.key)&&textValue(e.name)&&textValue(e.sourceName)&&dateOk(e.date)&&Number(e.date.slice(0,4))===s.year&&dateOk(e.nominalDate)&&validObservation(e,s,c)&&unique(e.aliases)&&e.aliases.includes(e.name)&&e.aliases.every(textValue)&&e.role===(e.date===e.nominalDate?"nominal":"observed")&&e.engineRole===(e.date===e.nominalDate?"nominal":"substitute"),"invalid event "+s.id+"/"+e.key);
 }
 return true;
}

function compareDiagnostic(scope,rows,hints,compareScope){
 const diff=compareScope(scope,rows),byId=new Map(rows.map(r=>[r.id,r]));
 return {...diff,counts:Object.fromEntries(["matched","missing","extra","ambiguous"].map(k=>[k,diff[k].length])),
 ambiguous:diff.ambiguous.map(a=>({...a,candidates:a.candidateIds.map(id=>byId.get(id))})),
 reviewHints:diff.missing.map(e=>({eventKey:e.key,candidates:hints.filter(r=>r.date===e.date||r.date===e.nominalDate||e.aliases.includes(r.name)).map(r=>({...r,signals:[...(r.date===e.date&&!e.aliases.includes(r.name)?["name-or-identity-difference"]:[]),...(e.aliases.includes(r.name)&&r.date!==e.date?["date-or-observance-difference"]:[]),...(r.date===e.nominalDate&&e.date!==e.nominalDate?["nominal-date-candidate"]:[]),...(r.role!==e.engineRole?["role-difference"]:[]),...(r.legalNature!=="statutory"?["scope-conflict"]:[])]}))}))};
}

function summarizeSlots(slots){
 const count=f=>slots.filter(f).length,sum=f=>slots.reduce((n,s)=>n+f(s),0);
 return {pathYears:slots.length,rawPublicReady:count(s=>s.raw.public.ready),rawAllReady:count(s=>s.raw.all.ready),officiallyPublishedPathYears:count(s=>s.published.length>0),publishedBases:sum(s=>s.published.length),diagnosticPathYears:count(s=>s.diagnostics.length>0),diagnosticBases:sum(s=>s.diagnostics.length),strictPublicComplete:count(s=>s.served.public==="complete"),strictAllComplete:count(s=>s.served.all==="complete"),partialPublic:count(s=>s.served.browse==="partial"),unavailablePublic:count(s=>s.served.browse==="unavailable"),publicIssueCount:sum(s=>s.raw.public.issues.length),allIssueCount:sum(s=>s.raw.all.issues.length),scopeAdditions:sum(s=>s.published.reduce((n,p)=>n+p.added,0)),scopeExclusions:sum(s=>s.published.reduce((n,p)=>n+p.excluded,0)),scopePreservedMatches:sum(s=>s.published.reduce((n,p)=>n+p.preserved,0))};
}

function priorityStates(slots,years){
 const groups=new Map();for(const s of slots){const g=groups.get(s.path)??[];g.push(s);groups.set(s.path,g);}
 return [...groups].map(([path,g])=>{const focus=g.filter(s=>years.includes(s.year)),pending=focus.filter(s=>!s.published.length);return {path,level:path.split("/").length===2?"state-or-district":"local",unpublishedFocusYears:pending.map(s=>s.year),unpublishedFocusHolds:pending.filter(s=>!s.raw.public.ready).length,unpublishedFocusIssues:pending.reduce((n,s)=>n+s.raw.public.issues.length,0),historicalRawHolds:g.filter(s=>!s.raw.public.ready).length,diagnosticFocusBases:focus.reduce((n,s)=>n+s.diagnostics.length,0)};}).sort((a,b)=>Number(a.level==="local")-Number(b.level==="local")||b.unpublishedFocusHolds-a.unpublishedFocusHolds||b.historicalRawHolds-a.historicalRawHolds||b.unpublishedFocusIssues-a.unpublishedFocusIssues||b.unpublishedFocusYears.length-a.unpublishedFocusYears.length||(a.path<b.path?-1:a.path>b.path?1:0));
}

// Rank legal work separately from availability. Missing intake is unassessed,
// not a determination that the basis is inapplicable.
function legalPriorityStates(slots,years){
 const groups=new Map();
 for(const s of slots.filter(s=>years.includes(s.year))){
  const entries=groups.get(s.path)??[],published=new Set(s.published.map(p=>p.basis)),bases=new Map();
  for(const basis of s.pendingBases)bases.set(basis,"unassessed");
  for(const i of s.intakes)if(i.status==="pending-review")bases.set(i.basis,"pending-review");
  for(const d of s.diagnostics)bases.set(d.basis,"diagnostic-only");
  for(const [basis,status] of bases)if(!published.has(basis))entries.push({year:s.year,basis,status});
  groups.set(s.path,entries);
 }
 return [...groups].filter(([,entries])=>entries.length>0).map(([path,entries])=>{
  entries.sort((a,b)=>a.year-b.year||(a.basis<b.basis?-1:a.basis>b.basis?1:0));
  const count=status=>entries.filter(e=>e.status===status).length;
  return {path,level:path.split("/").length===2?"state-or-district":"local",diagnosticFocusBases:count("diagnostic-only"),pendingReviewFocusBases:count("pending-review"),unassessedFocusBases:count("unassessed"),unresolvedFocusBases:entries.length,entries};
 }).sort((a,b)=>Number(a.level==="local")-Number(b.level==="local")||(b.diagnosticFocusBases+b.pendingReviewFocusBases)-(a.diagnosticFocusBases+a.pendingReviewFocusBases)||b.unresolvedFocusBases-a.unresolvedFocusBases||(a.path<b.path?-1:a.path>b.path?1:0));
}

// A new-state batch is independent of the current cohort's legal follow-up.
// Use the actual availability queue, not a manual list or a legal-accuracy score.
function recommendNextStateBatch(slots,years,activeBatch,limit=3){
 must(Array.isArray(activeBatch)&&unique(activeBatch)&&Number.isSafeInteger(limit)&&limit>=0,"invalid batch request");
 const assessed=new Set(activeBatch);
 for(const s of slots.filter(s=>years.includes(s.year))){
  if(s.published.length||s.diagnostics.length||s.intakes.length)assessed.add(s.path);
 }
 return priorityStates(slots,years).filter(p=>/^US\/[A-Z]{2}$/.test(p.path)&&p.path!=="US/DC"&&!assessed.has(p.path)&&p.unpublishedFocusHolds>0).slice(0,limit);
}

function renderChecklist(report){
 const lines=["# US state governance checklist","","Generated diagnostic report, not a legal certificate.","","Input: "+report.inputHash,"","| Path | Year | Raw public issues | Strict public | Published bases | Diagnostic bases | Pending bases |","| --- | ---: | ---: | --- | --- | --- | --- |"];
 for(const s of report.slots.filter(s=>report.focusYears.includes(s.year)))lines.push("| "+[s.path,s.year,s.raw.public.issues.length,s.served.public,s.published.map(p=>p.basis).join(", ")||"-",s.diagnostics.map(d=>d.basis).join(", ")||"-",s.pendingBases.join(", ")||"-"].join(" | ")+" |");
 lines.push("","## Legal review priority (independent of availability)","","Unassessed bases are not established as applicable or inapplicable.","","| Path | Diagnostic | Pending review | Unassessed | Total unresolved |","| --- | ---: | ---: | ---: | ---: |");
 for(const p of report.legalPriority)lines.push("| "+[p.path,p.diagnosticFocusBases,p.pendingReviewFocusBases,p.unassessedFocusBases,p.unresolvedFocusBases].join(" | ")+" |");
 lines.push("","## Recommended next new-state batch","","Ranked by unpublished focus-year raw holds, historical public holds, focus issues, unpublished years, then path. Unassessed legal applicability is not an inferred legal omission.","","| Path | Focus holds | Historical holds | Focus issues |","| --- | ---: | ---: | ---: |");
 for(const p of report.recommendedNextBatch??[])lines.push("| "+[p.path,p.unpublishedFocusHolds,p.historicalRawHolds,p.unpublishedFocusIssues].join(" | ")+" |");
 if(!(report.recommendedNextBatch??[]).length)lines.push("","No new-state candidate selected.");
 lines.push("","## Current cohort follow-up","");
 for(const path of report.nextBatch){lines.push("### "+path);for(const s of report.slots.filter(s=>s.path===path&&report.focusYears.includes(s.year))){
  for(const i of s.intakes)lines.push("- [ ] "+s.year+" "+i.basis+" — "+i.scopeNote+" Sources: "+(i.sources.map(x=>x.url).join(", ")||"not established"));
  for(const i of s.raw.public.issues)lines.push("- [ ] "+s.year+" raw: "+i.code+" "+(i.date??"")+" "+(i.name??""));
  for(const d of s.diagnostics)if(d.comparison)for(const k of ["missing","extra","ambiguous"])for(const item of d.comparison.ledger[k])lines.push("- [ ] "+s.year+" "+d.basis+" "+k+": "+(item.event?.name??item.name??item.key??"review identity"));
  for(const d of s.diagnostics){
   const sources=new Map((d.sources??[]).map(source=>[source.id,source.url]));
   const refs=ids=>(ids??[]).map(id=>sources.get(id)??id).join(", ");
   for(const item of d.dateDisagreements??[]){
    lines.push("- [ ] "+s.year+" "+d.basis+" date conflict: "+item.name+" — statute "+item.statuteObservedDate+", Manual "+item.manualDate+"; "+(item.assessment?.status??item.reason));
    for(const sector of item.assessment?.sectorEvidence??[])lines.push("  - "+sector.basis+" "+sector.date+" ("+sector.applicability+"). Sources: "+refs(sector.sourceIds));
   }
   for(const candidate of d.designations?.candidates??[])lines.push("- [ ] "+candidate.date+" designation "+candidate.scope+" — "+candidate.statewideLegalStatus+": "+candidate.reason+" Sources: "+refs(candidate.sourceIds));
  }
 }}
 lines.push("","Hints require human adjudication. Never copy claims into the publication registry automatically.","");return lines.join("\n");
}

export {scopeKey,validateIntake,compareDiagnostic,summarizeSlots,priorityStates,legalPriorityStates,recommendNextStateBatch,renderChecklist};
