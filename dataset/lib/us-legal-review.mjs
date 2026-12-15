// H2.6B2 diagnostic only; do not feed these projections into publication.
function requireThat(ok,message){if(!ok)throw Error(message);}
function validDate(date,year){return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number(date.slice(0,4))===year&&Number.isFinite(Date.parse(date+"T00:00:00Z"))&&new Date(date+"T00:00:00Z").toISOString().slice(0,10)===date;}
function shiftDate(date,days){const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
export function sundayObserved(date){return new Date(date+"T00:00:00Z").getUTCDay()===0?shiftDate(date,1):date;}
export function validateUsLegalEvidence(evidence){
 const text=v=>typeof v==="string"&&v.trim()===v&&v.length>0;
 requireThat(evidence?.schema==="global-holiday-us-legal-review-v1"&&text(evidence.revision)&&validDate(evidence.checkedOn,2026)&&evidence.sources&&Array.isArray(evidence.scopes),"invalid legal review envelope");
 for(const [id,source] of Object.entries(evidence.sources)){
  requireThat(/^[a-z0-9-]+$/.test(id)&&text(source.authority)&&text(source.document)&&validDate(source.checkedOn,2026)&&/^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(source.url),"invalid source "+id);
 }
 const years=new Set(),used=new Set();
 for(const scope of evidence.scopes){
  requireThat(scope.country==="US"&&scope.path==="US/MD"&&scope.basis==="regional-legal-definition"&&scope.state==="diagnostic-only"&&[2026,2027].includes(scope.year)&&!years.has(scope.year)&&scope.id==="us-"+scope.year+"-md-legal-definition","invalid or duplicate scope");
  years.add(scope.year);
  requireThat(scope.coverage==="enumerated-only"&&scope.designations?.status==="open-review"&&scope.designations.clause==="1-111(a)(18)"&&text(scope.designations.note)&&text(scope.scopeNote),"open designation coverage required");
  requireThat(Array.isArray(scope.sourceIds)&&new Set(scope.sourceIds).size===scope.sourceIds.length&&["md-general-provisions","md-manual-legal","md-election-law","us-federal-law","md-employee-law","md-dbm-"+scope.year].every(id=>scope.sourceIds.includes(id))&&scope.sourceIds.every(id=>Object.hasOwn(evidence.sources,id)),"invalid scope sources");
  scope.sourceIds.forEach(id=>used.add(id));
  const count=scope.year===2026?17:16,clauses=new Set(),keys=new Set();
  requireThat(Array.isArray(scope.events)&&scope.events.length===count,"incomplete enumerated legal dates");
  for(const event of scope.events){
   const {clause,key,name,aliases,nominalDate,manualDate}=event;
   requireThat(Number.isInteger(clause)&&clause>=1&&clause<=count&&!clauses.has(clause)&&/^[a-z0-9-]+$/.test(key)&&!keys.has(key)&&text(name)&&Array.isArray(aliases)&&aliases.includes(name)&&aliases.every(text)&&new Set(aliases).size===aliases.length&&validDate(nominalDate,scope.year)&&validDate(manualDate,scope.year),"invalid event "+key);
   clauses.add(clause);keys.add(key);
   if(manualDate!==sundayObserved(nominalDate))requireThat(new Date(nominalDate+"T00:00:00Z").getUTCDay()===6&&manualDate===shiftDate(nominalDate,-1)&&event.reviewReason==="manual-saturday-observance-differs-from-general-statute","unexplained date disagreement "+key);
   else requireThat(event.reviewReason===undefined,"spurious date disagreement "+key);
   if(clause===17)requireThat(key==="election"&&scope.year===2026&&nominalDate==="2026-11-03"&&scope.sourceIds.includes("md-election-2026"),"invalid election");
   else requireThat(key!=="election","unexpected election");
  }
  // A reviewed sector-specific date does not resolve the general statutory
  // conflict. Every disagreement must remain traceable to exact dates and sources.
  const scopedSources=ids=>Array.isArray(ids)&&ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>scope.sourceIds.includes(id));
  const includesAll=(ids,required)=>scopedSources(ids)&&required.every(id=>ids.includes(id));
  const conflicts=scope.events.filter(event=>event.reviewReason),assessments=scope.dateAssessments;
  requireThat(Array.isArray(assessments)&&assessments.length===conflicts.length&&new Set(assessments.map(a=>a.key)).size===assessments.length,"incomplete date assessments");
  for(const a of assessments){
   const event=conflicts.find(e=>e.key===a.key);
   requireThat(event&&a.statuteObservedDate===sundayObserved(event.nominalDate)&&a.manualDate===event.manualDate&&a.status==="sector-rules-identified-general-exception-unverified"&&text(a.reason)&&includesAll(a.sourceIds,["md-general-provisions","md-manual-legal"]),"invalid date assessment "+a.key);
   const sectors={
    "regional-state-employee":{applicability:"standard-employee-leave",sources:["md-employee-law","md-employee-definition","md-dbm-"+scope.year]},
    "regional-court":{applicability:"judicial-calendar",sources:["md-court-calendar","md-court-rule","md-employee-definition"]},
    "regional-bank":{applicability:a.key==="juneteenth"?"optional-bank-reference":"alternate-bank-date-reference",sources:["md-bank-law","md-bank-manual"]}
   };
   requireThat(Array.isArray(a.sectorEvidence)&&a.sectorEvidence.length===Object.keys(sectors).length&&new Set(a.sectorEvidence.map(e=>e.basis)).size===a.sectorEvidence.length,"incomplete sector evidence "+a.key);
   for(const sector of a.sectorEvidence){
    const expected=Object.hasOwn(sectors,sector.basis)?sectors[sector.basis]:null;
    requireThat(expected&&sector.date===event.manualDate&&sector.applicability===expected.applicability&&includesAll(sector.sourceIds,expected.sources),"invalid sector evidence "+a.key+"/"+sector.basis);
   }
  }
  const search=scope.designations.search,candidates=scope.designations.candidates;
  requireThat(search?.status==="not-exhaustive"&&search.checkedOn===evidence.checkedOn&&text(search.note)&&includesAll(search.sourceIds,["md-governor-index","md-general-provisions","md-dbm-"+scope.year,"md-court-calendar","md-tax-law"]),"designation search completeness not established");
  // D5 reviewed these concrete unresolved cases. Changing the roster or its
  // evidence requires an explicit review of this contract, not a data-only edit.
  const reviewedCandidates=scope.year===2026?{
   "us-federal-executive-christmas-eve-2026":{date:"2026-12-24",scope:"federal-executive",sources:["us-eo-2026-christmas-eve","md-employee-definition","md-dbm-2026"]},
   "md-frederick-county-christmas-eve-2026":{date:"2026-12-24",scope:"local-government",sources:["md-frederick-2026"]}
  }:{
   "md-2028-new-year-observation-2027":{date:"2027-12-31",scope:"sector-observation",sources:["md-employee-definition","md-employee-law","md-dbm-2027","md-court-calendar"]}
  };
  requireThat(Array.isArray(candidates)&&candidates.length===Object.keys(reviewedCandidates).length&&new Set(candidates.map(c=>c.id)).size===candidates.length,"invalid designation candidates: incomplete or duplicate reviewed roster");
  for(const candidate of candidates){
   const expected=Object.hasOwn(reviewedCandidates,candidate.id)?reviewedCandidates[candidate.id]:null;
   requireThat(expected&&candidate.date===expected.date&&candidate.scope===expected.scope&&candidate.statewideLegalStatus==="not-established"&&text(candidate.reason)&&includesAll(candidate.sourceIds,["md-general-provisions",...expected.sources])&&!scope.events.some(e=>e.key===candidate.id),"invalid or promoted designation candidate "+candidate.id);
  }
 }
 requireThat(years.size===2&&used.size===Object.keys(evidence.sources).length,"incomplete source or year coverage");
 return true;
}
export function projectUsLegalScope(scope,projection){
 requireThat(["nominal","statute-observed","manual-listed"].includes(projection),"invalid legal projection");
 return {...scope,projection,events:scope.events.map(event=>{
  const date=projection==="nominal"?event.nominalDate:projection==="statute-observed"?sundayObserved(event.nominalDate):event.manualDate,shifted=date!==event.nominalDate;
  return {...event,date,aliases:shifted?[...new Set([...event.aliases,...event.aliases.map(name=>name+" (substitute day)")])]:[...event.aliases],engineRole:shifted?"substitute":"nominal",role:shifted?"observed":"nominal"};
 })};
}
export function rankUsReviewQueue(report){
 requireThat(Array.isArray(report?.failures)&&!report.failures.length&&Array.isArray(report.regionalReviewQueue),"invalid audit report");
 const summary=report.regionalAudit?.byCountry?.US;
 requireThat(summary&&["pathYears","publicReady","publicBlocked","allReady","allBlocked"].every(k=>Number.isSafeInteger(summary[k])&&summary[k]>=0)&&summary.publicReady+summary.publicBlocked===summary.pathYears&&summary.allReady+summary.allBlocked===summary.pathYears,"invalid US readiness totals");
 const paths=new Map(),seen=new Set(),years=new Set(),totals={public:0,all:0};
 for(const shard of report.regionalReviewQueue.filter(s=>s.country==="US")){
  requireThat(Number.isInteger(shard.year)&&shard.year>=2015&&shard.year<=2035&&!years.has(shard.year)&&Array.isArray(shard.blocked),"invalid or duplicate US review shard");
  years.add(shard.year);
  for(const item of shard.blocked){
   const tuple=[item.path,shard.year,item.scope].join("|");
   requireThat(/^US\/[A-Z0-9_-]+(?:\/[A-Z0-9_-]+)?$/.test(item.path)&&["public","all"].includes(item.scope)&&!seen.has(tuple)&&Array.isArray(item.issues)&&item.issues.length,"invalid or duplicate review item "+tuple);
   seen.add(tuple);totals[item.scope]++;
   const entry=paths.get(item.path)??{path:item.path,level:item.path.split("/").length===2?"state-or-district":"local",publicBlockedYears:[],allBlockedYears:[],focusPublicIssues:0,issuesByScope:{public:{},all:{}}};
   entry[item.scope+"BlockedYears"].push(shard.year);
   if(item.scope==="public"&&[2026,2027].includes(shard.year))entry.focusPublicIssues+=item.issues.length;
   for(const issue of item.issues){
    requireThat(typeof issue.code==="string"&&/^[a-z0-9-]+$/.test(issue.code),"invalid issue code");
    const counts=entry.issuesByScope[item.scope];counts[issue.code]=(counts[issue.code]??0)+1;
   }
   paths.set(item.path,entry);
  }
 }
 requireThat(totals.public===summary.publicBlocked&&totals.all===summary.allBlocked,"US review queue disagrees with audit totals");
 const ranked=[...paths.values()].map(entry=>{
  entry.publicBlockedYears.sort((a,b)=>a-b);entry.allBlockedYears.sort((a,b)=>a-b);
  return {...entry,focusPublicYears:entry.publicBlockedYears.filter(y=>[2026,2027].includes(y)),focusAllYears:entry.allBlockedYears.filter(y=>[2026,2027].includes(y))};
 }).sort((a,b)=>Number(a.level==="local")-Number(b.level==="local")||b.focusPublicYears.length-a.focusPublicYears.length||b.publicBlockedYears.length-a.publicBlockedYears.length||b.focusPublicIssues-a.focusPublicIssues||(a.path<b.path?-1:a.path>b.path?1:0));
 return {basis:"raw-structural-readiness-not-legal-accuracy",focusYears:[2026,2027],summary,blockedPaths:ranked.length,focusPublicBlocked:ranked.reduce((n,p)=>n+p.focusPublicYears.length,0),focusAllBlocked:ranked.reduce((n,p)=>n+p.focusAllYears.length,0),ranked};
}

/** Nonstatutory and different-date/name records are review hints, not matches. */
export function exactReviewCandidates(shard,path,layer){
  requireThat(layer==="engine"||layer==="ledger","invalid comparison layer");
  const records=layer==="engine"?shard.records:shard.regionalLedger.records;
  const paths=layer==="engine"?"observedPaths":"paths";
  requireThat(Array.isArray(records)&&shard.jurisdictionInventory.includes(path),"missing exact review candidates");
  return records.filter(row=>row.source==="date-holidays"&&row[paths].includes(path)).map(row=>{
    const labels=row.labels.filter(label=>label.paths.includes(path));
    requireThat(labels.length===1,"ambiguous candidate label: "+row.id);
    return {id:row.id,date:row.date,name:labels[0].name,role:row.role,sourceKey:row.sourceKey,
      providerType:row.providerType,legalNature:row.legalNature,
      ...(layer==="ledger"?{icsUid:row.icsUid,candidateId:row.candidateId}:{})};
  });
}
export function legalReviewComparison(scope,engineRows,ledgerRows,engineHints,ledgerHints,compareScope){
  const compare=(projection,rows,hints)=>{
    const result=compareScope(projection,rows);
    const candidates=new Map(rows.map(row=>[row.id,row]));
    return {...result,ambiguous:result.ambiguous.map(item=>({...item,candidateRows:item.candidateIds.map(id=>candidates.get(id))})),
      counts:Object.fromEntries(["matched","missing","extra","ambiguous"].map(key=>[key,result[key].length])),
      missingHints:result.missing.map(event=>({key:event.key,date:event.date,
        candidates:hints.filter(row=>row.date===event.date||event.aliases.includes(row.name))}))};
  };
  const projections=Object.fromEntries(["nominal","statute-observed","manual-listed"].map(name=>{
    const projection=projectUsLegalScope(scope,name);
    return [name,{events:projection.events,engine:compare(projection,engineRows,engineHints),
      regionalLedger:ledgerRows===null?null:compare(projection,ledgerRows,ledgerHints)}];
  }));
  return {id:scope.id,path:scope.path,year:scope.year,basis:scope.basis,state:scope.state,coverage:scope.coverage,
    sourceIds:scope.sourceIds,scopeNote:scope.scopeNote,designations:scope.designations,
    dateDisagreements:scope.events.filter(event=>event.manualDate!==sundayObserved(event.nominalDate)).map(event=>({
      key:event.key,name:event.name,nominalDate:event.nominalDate,statuteObservedDate:sundayObserved(event.nominalDate),manualDate:event.manualDate,reason:event.reviewReason,assessment:scope.dateAssessments.find(a=>a.key===event.key)
    })),projections};
}
