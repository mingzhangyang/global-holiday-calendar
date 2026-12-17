import { extractHtml, readCsv, readIcs } from "./formats.mjs";
import { binaryFormat, readXlsx, readPdf } from "./documents.mjs";
// H2.7B minimum: pure parsers and reciprocal diagnostic comparison.
const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const weekdays = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
function check(ok,m){if(!ok)throw new Error(m)}

function validDate(x){if(typeof x!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;const d=new Date(x+"T00:00:00Z");return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===x}

function clean(x){check(typeof x==="string"&&x.length<=1000&&!/[\u0000-\u001f\u007f<>]/u.test(x),"unsafe text field");return x.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu,"").replace(/\s+/gu," ").trim()}

export function nameKey(x){return clean(x).normalize("NFC").replace(/['’]/gu,"").toLowerCase()}

function makeRow(context,name,date,locator,kind="full-day-claim",note=""){
  const {profile,scope}=context;const sourceName=clean(name);check(sourceName&&validDate(date)&&Number(date.slice(0,4))===scope.year,"invalid source row "+locator);
  return {sourceRef:profile.sourceRef,path:scope.path,country:scope.country,year:scope.year,basis:scope.basis,sourceName,date,dateRole:"not-established",kind,note:clean(note),locator,verification:"diagnostic-only"};
}

function parseTable(text,context){
  const p=context.profile.parser;check(typeof text==="string"&&text.length<=2_000_000,"invalid table input");
  const lines=text.replace(/^\ufeff/u,"").replace(/\r\n/g,"\n").split("\n");if(lines.at(-1)==="")lines.pop();
  check(lines.length>0&&lines.length<=500,"empty or oversized table");
  return lines.map((line,i)=>tableRow(line.split("\t"),context,"line:"+(i+1)));
}
function tableRow(cells,context,locator){
    const p=context.profile.parser;check(cells.length===p.columns,"table column drift at "+locator);
    const raw=clean(cells[p.dateColumn]);const m=/^([A-Za-z]+) (\d{1,2})(\*{0,3})$/.exec(raw);
    check(m&&months.includes(m[1]),"invalid table date at "+locator);
    const date=context.scope.year+"-"+String(months.indexOf(m[1])+1).padStart(2,"0")+"-"+m[2].padStart(2,"0");
    check(validDate(date)&&weekdays[new Date(date+"T00:00:00Z").getUTCDay()]===clean(cells[p.weekdayColumn]),"date/weekday mismatch at "+locator);
    const marker=m[3];check(!marker||Object.hasOwn(p.markers,marker),"unreviewed table marker "+marker);
    return makeRow(context,cells[p.nameColumn],date,locator,marker?p.markers[marker].kind:"full-day-claim",marker?p.markers[marker].note:"");
}

function parseJson(text,context){
  check(typeof text==="string"&&text.length<=2_000_000,"invalid JSON input");let rows=JSON.parse(text);const p=context.profile.parser;
  for(const [index,k] of p.rowsPath.entries()){
    check(rows!==null&&typeof rows==="object"&&Object.hasOwn(rows,k),"JSON structure drift at "+k);
    if(index===p.rowsPath.length-1&&p.partitionField)check(Object.hasOwn(rows,p.partitionField)&&rows[p.partitionField]===p.partitionValue,"JSON partition identity drift");
    rows=rows[k];
  }
  check(Array.isArray(rows)&&rows.length>0&&rows.length<=10000,"invalid JSON row collection");
  const found=[];
  rows.forEach((row,index)=>{
    check(row&&typeof row==="object"&&[p.nameField,p.dateField,p.notesField].every(k=>Object.hasOwn(row,k)),"JSON row structure drift at "+index);
    const date=row[p.dateField],name=clean(row[p.nameField]),note=clean(row[p.notesField]);
    check(validDate(date)&&name,"invalid JSON row at "+index);
    if(Number(date.slice(0,4))===context.scope.year)found.push(makeRow(context,name,date,"/"+[...p.rowsPath,String(index)].join("/"),"full-day-claim",note));
  });
  check(found.length>0,"requested year absent in source");return found;
}

export function parseBody(body,context){
  check(Buffer.isBuffer(body),"body bytes required");
  const p=context.profile.parser;
  const encoding=p.kind==="csv-rows-v1"&&p.scopeMode==="reviewed-endpoint"?p.encoding:"utf-8";
  return parseInput(binaryFormat(p)?body:new TextDecoder(encoding,{fatal:true}).decode(body),context);
}

export function parseInput(text,context){
  const p=context.profile.parser;
  if(p.scopeMode==="reviewed-endpoint"||p.identityMode==="uid-namespace"){
    check(p.endpoint===context.source.url,"parser endpoint does not match source");
    if(p.scopeMode==="reviewed-endpoint")check(p.scopeValue===context.scope.path,"CSV reviewed scope mismatch");
  }
  if(p.kind==="rendered-table-v1")return parseTable(text,context);
  if(p.kind==="json-rows-v1")return parseJson(text,context);
  if(p.kind==="html-table-v1")return extractHtml(text,p).map(({cells,locator})=>tableRow(cells,context,locator));
  const read=p.kind==="csv-rows-v1"?readCsv:p.kind==="ics-events-v1"?readIcs:p.kind==="xlsx-rows-v1"?readXlsx:p.kind==="pdf-layout-v1"?readPdf:null;
  check(read,"unsupported parser");
  return read(text,p,context.scope.year).map(r=>makeRow(context,r.name,r.date,r.locator,r.kind??"full-day-claim",r.note));
}

// Shared reciprocal graph: an edge needs the same civil date and a normalized
// name/alias in common. Same date alone is never an edge. Callers accept only
// one-to-one components; duplicate edges remain ambiguous.
export function reciprocalEdges(candidates,events){
  check(Array.isArray(candidates)&&Array.isArray(events),"invalid comparison input");
  const eventNames=events.map(e=>new Set([e.name,...e.aliases].map(nameKey)));
  const edges=candidates.map(c=>{const names=c.names.map(nameKey);return events.map((e,i)=>e.date===c.date&&names.some(n=>eventNames[i].has(n))?i:-1).filter(i=>i>=0);});
  const reverse=events.map((_,i)=>edges.map((es,j)=>es.includes(i)?j:-1).filter(j=>j>=0));
  return {edges,reverse};
}

export function reconcile(rows,context){
  const {scope,expected,profile}=context;
  check(expected.id===scope.ref.split(":")[1]&&expected.path===scope.path&&expected.year===scope.year&&expected.basis===scope.basis,"scope drift");
  check(Array.isArray(rows)&&rows.length&&rows.every(r=>r.path===scope.path&&r.year===scope.year&&r.basis===scope.basis&&r.sourceRef===profile.sourceRef&&r.verification==="diagnostic-only"),"mixed-scope source rows");
  const candidates=rows.filter(r=>["full-day-claim","full-day-conditional"].includes(r.kind));
  const exceptions=rows.filter(r=>!candidates.includes(r));
  const {edges,reverse}=reciprocalEdges(candidates.map(r=>({date:r.date,names:[r.sourceName]})),expected.events);
  const matched=[],missing=[],extra=[],ambiguous=[];
  for(let i=0;i<candidates.length;i++){
    const row=candidates[i],es=edges[i];
    if(!es.length)extra.push({row,sameDateEvidenceKeys:expected.events.filter(e=>e.date===row.date).map(e=>e.key)});
    else if(es.length===1&&reverse[es[0]].length===1)matched.push({row,evidenceKey:expected.events[es[0]].key,reviewedName:expected.events[es[0]].name,reviewedRole:expected.events[es[0]].role});
    else ambiguous.push({row,evidenceKeys:es.map(j=>expected.events[j].key)});
  }
  expected.events.forEach((e,i)=>{if(!reverse[i].length)missing.push({evidenceKey:e.key,date:e.date,name:e.name,role:e.role})});
  return {schema:"holiday-intelligence-diagnostic-v1",profileId:profile.id,sourceRef:profile.sourceRef,scopeRef:scope.ref,path:scope.path,year:scope.year,basis:scope.basis,
    disposition:"diagnostic-only",comparison:"date-and-name-only; no identity allocation, legal determination or publication",counts:{sourceRows:rows.length,comparedRows:candidates.length,reviewedRows:expected.events.length,matched:matched.length,missing:missing.length,extra:extra.length,ambiguous:ambiguous.length,exceptions:exceptions.length},matched,missing,extra,ambiguous,exceptions};
}
