// H2.7A: read-only evidence references; no release authority.
const names = ["official-evidence","regional-official-evidence","us-legal-review","us-state-governance"];
const schema = "holiday-intelligence-sources-v1";
function check(ok,message){if(!ok)throw new Error(message)}

function isText(x){return typeof x==="string"&&x.trim().length>0&&x.length<=4000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(x)}

function isKey(x){return typeof x==="string"&&/^[a-z0-9][a-z0-9-]{0,100}$/.test(x)}

function validYear(x){return Number.isInteger(x)&&x>=1900&&x<=2200}

function civilDate(x){if(typeof x!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;const d=new Date(x+"T00:00:00Z");return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===x}

function validUrl(x){return typeof x==="string"&&x.length<=2048&&/^https:\/\/[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[^#\s\\]*)?$/i.test(x)}

function validPath(x){return typeof x==="string"&&/^[A-Z]{2}(?:\/[A-Z0-9-]+){0,3}$/.test(x)}

function record(x){return x!==null&&typeof x==="object"&&!Array.isArray(x)}

function exact(x,required,optional=[]){return record(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k))}

function unique(xs){return Array.isArray(xs)&&new Set(xs).size===xs.length}

function sourceKey(registry,id){return registry+":"+id}

export function buildCatalog(registries){
  const sources=[], scopes=[];
  for(const name of names){
    const reg=registries[name];
    check(record(reg)&&record(reg.sources),"missing evidence registry "+name);
    for(const [id,s] of Object.entries(reg.sources)){
      check(isKey(id)&&isText(s.authority)&&isText(s.document)&&validUrl(s.url)&&civilDate(s.checkedOn),"invalid legacy source "+name+":"+id);
      const thirdParty=/\b(Justia|LegiScan|CalMatters|Westlaw)\b/i.test(s.authority);
      sources.push({ref:sourceKey(name,id),registry:name,id,url:s.url,authority:s.authority,document:s.document,checkedOn:s.checkedOn,
        authorityStatus:thirdParty?"third-party-or-hosted-reproduction":"legacy-reference-not-newly-verified",retrievalStatus:s.retrievalStatus??"legacy-recorded",
        years:s.years??null,scopeRefs:[],format:"unclassified",acquisition:"disabled",effectiveFrom:s.effectiveFrom??null,effectiveThrough:s.effectiveThrough??null});
    }
    for(const scope of [...(reg.scopes??[]),...(reg.intakes??[]),...(reg.workSchedules??[])]){
      const path=scope.path??scope.country,basis=scope.basis??"annual-work-schedule",ref=sourceKey(name,scope.id);
      check(isKey(scope.id)&&validPath(path)&&path.split("/")[0]===scope.country&&validYear(scope.year)&&isKey(basis)&&unique(scope.sourceIds)&&scope.sourceIds.length>0,"invalid legacy scope "+ref);
      check(!scopes.some(x=>x.ref===ref),"duplicate legacy scope "+ref);
      const sourceRefs=scope.sourceIds.map(id=>sourceKey(name,id));
      for(const sourceRef of sourceRefs){const source=sources.find(x=>x.ref===sourceRef);check(source,"unknown legacy source "+sourceRef);source.scopeRefs.push(ref)}
      scopes.push({ref,path,country:scope.country,year:scope.year,basis,sourceRefs,status:scope.comparisonPolicy??scope.status??scope.state??"legacy-work-schedule"});
    }
  }
  const sort=(a,b)=>a.ref<b.ref?-1:a.ref>b.ref?1:0;
  return {sources:sources.sort(sort),scopes:scopes.sort(sort)};
}

export function validateCandidate(c){
  check(exact(c,["id","url","authority","document","format","path","basis","years","status","discovery","limitations"],["review"])&&
    isKey(c.id)&&validUrl(c.url)&&isText(c.authority)&&isText(c.document)&&["json","ics","csv","xlsx","html","pdf-text","pdf-scan","unknown"].includes(c.format)&&
    validPath(c.path)&&isKey(c.basis)&&unique(c.years)&&c.years.length>0&&c.years.every(validYear)&&
    ["pending","approved-for-acquisition","rejected"].includes(c.status)&&isText(c.discovery)&&isText(c.limitations),"invalid candidate source");
  if(c.status==="approved-for-acquisition"){
    check(exact(c.review,["checkedOn","authorityEvidence","accessEvidence","license","attribution","robotsEvidence","decision"],["retention","retryPolicy","inspectionOnly"])&&civilDate(c.review.checkedOn)&&
      [c.review.authorityEvidence,c.review.accessEvidence,c.review.robotsEvidence].every(validUrl)&&isText(c.review.license)&&isText(c.review.attribution)&&isText(c.review.decision),"missing explicit acquisition review");
    if(Object.hasOwn(c.review,"inspectionOnly"))check(c.review.inspectionOnly===true&&c.format==="xlsx"&&c.review.retention?.mode==="metadata-only","invalid structural inspection approval");
    if(Object.hasOwn(c.review,"retention"))check(exact(c.review.retention,["mode","reason"])&&["metadata-only","raw-permitted"].includes(c.review.retention.mode)&&isText(c.review.retention.reason),"invalid evidence retention review");
    if(Object.hasOwn(c.review,"retryPolicy"))check(exact(c.review.retryPolicy,["maxRetries","delayMs"])&&Number.isInteger(c.review.retryPolicy.maxRetries)&&c.review.retryPolicy.maxRetries>=0&&c.review.retryPolicy.maxRetries<=2&&Number.isInteger(c.review.retryPolicy.delayMs)&&c.review.retryPolicy.delayMs>=1000&&c.review.retryPolicy.delayMs<=5000,"invalid retry policy");
  }else check(!Object.hasOwn(c,"review")||c.status==="rejected"&&isText(c.review),"unreviewed candidate cannot carry approval");
  return c;
}

export function validateParser(p,kind){
  if(kind==="xlsx-rows-v1"){
    check(exact(p,["kind","sheet","dateSystem","dateEncoding","header","nameColumn","dateColumn","notesColumn","scopeColumn","scopeValue"])&&p.kind===kind&&isText(p.sheet)&&p.sheet.length<=31&&!/[\x00-\x1f]/u.test(p.sheet)&&["1900","1904"].includes(p.dateSystem)&&["iso-date","excel-serial"].includes(p.dateEncoding),"invalid XLSX parser configuration");
    const {sheet,dateSystem,dateEncoding,...table}=p;validateParser({...table,kind:"csv-rows-v1"},"csv-rows-v1");
  }else if(kind==="pdf-layout-v1"){
    check(exact(p,["kind","pageCount","page","requiredTokens","startAfter","endBefore","rowCount","maxContinuationLines","exceptionEndBefore","exceptionBlockSha256","exceptions"])&&p.kind===kind&&Number.isInteger(p.pageCount)&&p.pageCount===1&&p.page===1&&unique(p.requiredTokens)&&p.requiredTokens.length>=2&&p.requiredTokens.length<=12&&p.requiredTokens.every(isText)&&isText(p.startAfter)&&isText(p.endBefore)&&isText(p.exceptionEndBefore)&&typeof p.exceptionBlockSha256==="string"&&/^[a-f0-9]{64}$/.test(p.exceptionBlockSha256)&&Number.isInteger(p.rowCount)&&p.rowCount>=1&&p.rowCount<=500&&Number.isInteger(p.maxContinuationLines)&&p.maxContinuationLines>=0&&p.maxContinuationLines<=3&&Array.isArray(p.exceptions)&&p.exceptions.length<=20,"invalid PDF parser configuration");
    check(p.exceptions.every(e=>exact(e,["id","name","printedDate","anchor","kind","note"])&&isKey(e.id)&&isText(e.name)&&isText(e.printedDate)&&isText(e.anchor)&&e.anchor.length<=1000&&e.anchor.includes(e.printedDate)&&isText(e.note)&&e.note.length<=1000&&["part-day-local","part-day-conditional","full-day-local","unknown"].includes(e.kind))&&unique(p.exceptions.map(e=>e.id)),"invalid PDF exceptions");
  }else if(kind==="html-table-v1"){
    check(exact(p,["kind","nameColumn","dateColumn","weekdayColumn","markers","columns","header","pageTokens","footnotes"])&&p.kind===kind&&
      (p.header===null||Array.isArray(p.header)&&p.header.length===p.columns&&p.header.every(isText))&&
      unique(p.pageTokens)&&p.pageTokens.length>=2&&p.pageTokens.length<=12&&p.pageTokens.every(isText),"invalid HTML parser configuration");
    const {header,pageTokens,footnotes,...table}=p;validateParser({...table,kind:"rendered-table-v1"},"rendered-table-v1");
    check(exact(footnotes,Object.keys(p.markers))&&Object.values(footnotes).every(isText)&&unique(Object.values(footnotes)),"invalid HTML marker footnote configuration");
  }else if(kind==="csv-rows-v1"){
    if(p.scopeMode==="reviewed-endpoint"){
      check(exact(p,["kind","scopeMode","endpoint","scopeValue","header","nameColumn","dateColumn","encoding","dateEncoding"])&&p.kind===kind&&validUrl(p.endpoint)&&validPath(p.scopeValue)&&unique(p.header)&&p.header.length===2&&p.header.every(isText)&&unique([p.nameColumn,p.dateColumn])&&[p.nameColumn,p.dateColumn].every(x=>x===0||x===1)&&["utf-8","shift_jis"].includes(p.encoding)&&["iso-date","yyyy/M/d"].includes(p.dateEncoding),"invalid endpoint-scoped CSV parser configuration");
    }else check(exact(p,["kind","header","nameColumn","dateColumn","notesColumn","scopeColumn","scopeValue"])&&p.kind===kind&&unique(p.header)&&p.header.length>=4&&p.header.length<=64&&p.header.every(isText)&&isText(p.scopeValue)&&
      unique([p.nameColumn,p.dateColumn,p.notesColumn,p.scopeColumn])&&[p.nameColumn,p.dateColumn,p.notesColumn,p.scopeColumn].every(x=>Number.isInteger(x)&&x>=0&&x<p.header.length),"invalid CSV parser configuration");
  }else if(kind==="ics-events-v1"){
    if(p.identityMode==="uid-namespace"){
      check(exact(p,["kind","identityMode","endpoint","prodId","uidPrefix","uidSuffix"])&&p.kind===kind&&validUrl(p.endpoint)&&isText(p.prodId)&&typeof p.uidPrefix==="string"&&/^[a-zA-Z0-9_-]{8,128}-$/.test(p.uidPrefix)&&typeof p.uidSuffix==="string"&&/^@[a-z0-9.-]+\.[a-z]{2,}$/i.test(p.uidSuffix),"invalid namespace ICS parser configuration");
    }else check(exact(p,["kind","calendarNameField","calendarName"])&&p.kind===kind&&["X-WR-CALNAME","NAME"].includes(p.calendarNameField)&&isText(p.calendarName),"invalid ICS parser configuration");
  }else if(kind==="rendered-table-v1"){
    check(exact(p,["kind","nameColumn","dateColumn","weekdayColumn","markers","columns"])&&p.kind===kind&&Number.isInteger(p.columns)&&p.columns>=2&&p.columns<=8&&
      unique([p.nameColumn,p.dateColumn,p.weekdayColumn])&&[p.nameColumn,p.dateColumn,p.weekdayColumn].every(x=>Number.isInteger(x)&&x>=0&&x<p.columns)&&record(p.markers)&&
      Object.entries(p.markers).every(([k,v])=>/^\*{1,3}$/.test(k)&&exact(v,["kind","note"])&&["full-day-conditional","part-day-local","unknown"].includes(v.kind)&&isText(v.note)),"invalid rendered-table parser configuration");
  }else{
    check(kind==="json-rows-v1"&&exact(p,["kind","rowsPath","nameField","dateField","notesField"],["partitionField","partitionValue"])&&p.kind===kind&&Array.isArray(p.rowsPath)&&p.rowsPath.length<=8&&
      [...p.rowsPath,p.nameField,p.dateField,p.notesField].every(k=>typeof k==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(k)&&!["__proto__","constructor","prototype"].includes(k))&&
      unique([p.nameField,p.dateField,p.notesField])&&
      (Object.hasOwn(p,"partitionField")===Object.hasOwn(p,"partitionValue"))&&
      (!Object.hasOwn(p,"partitionField")||p.rowsPath.length>=2&&typeof p.partitionField==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(p.partitionField)&&!["__proto__","constructor","prototype"].includes(p.partitionField)&&isText(p.partitionValue)),"invalid JSON parser configuration");
  }
}

const liveKinds=Object.freeze({json:"json-rows-v1",html:"html-table-v1",csv:"csv-rows-v1",ics:"ics-events-v1",xlsx:"xlsx-rows-v1","pdf-text":"pdf-layout-v1"});
export function liveFormat(profile){
  return Object.hasOwn(liveKinds,profile.format)&&profile.mode==="live-"+profile.format?profile.format:null;
}
// Acquisition approval refers to the original legacy evidence; do not duplicate
// the authority, document, URL or scope in a new competing registry.
function approvedLegacy(profile,scope,source){
  check(profile.acquisitionReview?.authorityEvidence===source.url,"legacy endpoint changed; review the exact URL again");
  const c={id:source.id,url:source.url,authority:source.authority,document:source.document,format:profile.format,path:scope.path,basis:scope.basis,years:[scope.year],status:"approved-for-acquisition",discovery:"Existing evidence reference "+source.ref,limitations:profile.limitations,review:profile.acquisitionReview};
  validateCandidate(c);return c;
}

export function validateRegistry(config,catalog){
  check(exact(config,["schema","candidates","profiles"])&&config.schema===schema&&Array.isArray(config.candidates)&&Array.isArray(config.profiles),"invalid intelligence registry schema");
  const refs=new Set(catalog.sources.map(s=>s.ref)), urls=new Set(catalog.sources.map(s=>s.url));
  for(const c of config.candidates){validateCandidate(c);const ref=sourceKey("candidate",c.id);check(!refs.has(ref)&&!urls.has(c.url),"duplicate candidate source "+c.id);refs.add(ref);urls.add(c.url)}
  const ids=new Set(),bindings=new Set();
  for(const p of config.profiles){
    check(exact(p,["id","sourceRef","scopeRef","mode","format","parser","limitations"],["acquisitionReview"])&&isKey(p.id)&&!ids.has(p.id)&&refs.has(p.sourceRef)&&isText(p.limitations),"invalid or duplicate profile");
    const binding=p.sourceRef+"|"+p.scopeRef+"|"+p.format;check(!bindings.has(binding),"duplicate profile binding");bindings.add(binding);ids.add(p.id);
    const scope=catalog.scopes.find(s=>s.ref===p.scopeRef);check(scope&&scope.ref.startsWith("official-evidence:")&&scope.status==="reviewed","profile requires an existing exact reviewed comparison scope");
    const c=config.candidates.find(c=>sourceKey("candidate",c.id)===p.sourceRef);
    if(c)check(c.review?.inspectionOnly!==true&&c.path===scope.path&&c.basis===scope.basis&&c.years.includes(scope.year),"candidate scope mismatch or inspection-only source");
    else check(scope.sourceRefs.includes(p.sourceRef),"legacy source outside scope");
    if(p.parser?.scopeMode==="reviewed-endpoint"||p.parser?.identityMode==="uid-namespace"){
      const boundSource=c??catalog.sources.find(s=>s.ref===p.sourceRef);
      check(boundSource&&p.parser.endpoint===boundSource.url,"parser endpoint does not match source");
      if(p.parser.scopeMode==="reviewed-endpoint")check(p.parser.scopeValue===scope.path,"CSV reviewed scope mismatch");
    }
    const format=liveFormat(p);
    if(format){
      if(c)check(c.status==="approved-for-acquisition"&&c.format===format&&!Object.hasOwn(p,"acquisitionReview"),"live fetch not explicitly approved");
      else{
        const legacy=catalog.sources.find(s=>s.ref===p.sourceRef);
        check(legacy&&legacy.retrievalStatus!=="locator-only"&&legacy.authorityStatus!=="third-party-or-hosted-reproduction","legacy source not eligible for acquisition");
        approvedLegacy(p,scope,legacy);
      }
      validateParser(p.parser,liveKinds[format]);
    }else{
      check(p.mode==="replay-only"&&!Object.hasOwn(p,"acquisitionReview")&&["rendered-table","json-projection","html","csv","ics","xlsx","pdf-text"].includes(p.format),"invalid replay mode");
      validateParser(p.parser,p.format==="rendered-table"?"rendered-table-v1":p.format==="json-projection"?"json-rows-v1":liveKinds[p.format]);
    }
  }
  return config;
}

export function registerCandidate(config,catalog,lead){
  check(record(lead)&&!Object.hasOwn(lead,"status")&&!Object.hasOwn(lead,"review"),"discovery cannot approve a source");
  const next={...config,candidates:[...config.candidates,{...lead,status:"pending"}]};return validateRegistry(next,catalog);
}

export function discoverForScope(catalog,path,year){
  check(validPath(path)&&validYear(year),"invalid scope query");const scopes=catalog.scopes.filter(s=>s.path===path&&s.year===year);
  const refs=new Set(scopes.flatMap(s=>s.sourceRefs));
  return {path,year,scopes,sources:catalog.sources.filter(s=>refs.has(s.ref))};
}

export function resolveProfile(config,catalog,registries,id){
  validateRegistry(config,catalog);const profile=config.profiles.find(p=>p.id===id);check(profile,"unknown profile "+id);
  const scope=catalog.scopes.find(s=>s.ref===profile.scopeRef);
  const source=catalog.sources.find(s=>s.ref===profile.sourceRef)??config.candidates.find(s=>sourceKey("candidate",s.id)===profile.sourceRef);
  const expected=registries["official-evidence"].scopes.find(s=>sourceKey("official-evidence",s.id)===scope.ref);
  check(expected&&source,"unresolved profile reference");return {profile,scope,source:liveFormat(profile)&&source.registry?approvedLegacy(profile,scope,source):source,expected};
}
