// B3 conservative binary adapters. Only reviewed layout/schema configurations.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { normalized } from './formats.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const script=fileURLToPath(new URL('./document-reader.py',import.meta.url));
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const civil=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const safe=s=>{check(typeof s==='string'&&s.length<=1000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f<>]/u.test(s),'unsafe document text');return normalized(s);};
export const binaryFormat=p=>p.kind==='xlsx-rows-v1'||p.kind==='pdf-layout-v1';
function extract(body,args){
  check(Buffer.isBuffer(body)&&body.length>0&&body.length<=2_000_000,'binary document byte limit');
  const result=spawnSync('python3',['-I','-B',script,...args],{input:body,encoding:'utf8',timeout:12_000,maxBuffer:8_000_000,killSignal:'SIGKILL',windowsHide:true});
  check(!result.error&&result.status===0,'document extraction failed or exceeded limits');
  return JSON.parse(result.stdout);
}
export function inspectXlsx(body){return extract(body,['xlsx-inspect']);}
function cell(row,col){
  const value=row.cells[String(col+1)];
  check(Array.isArray(value)&&value.length===2,'missing XLSX cell at row '+row.line);return value;
}
function asText(row,col){
  const [kind,value]=cell(row,col);check(kind==='text','non-text XLSX cell at '+row.line);return safe(value);
}
function excelDate(value,system){
  check(/^\d{1,7}$/.test(value),'invalid Excel serial');
  const n=Number(value);
  check(n>=0&&n<=120000&&(system==='1904'||n!==60&&n>=1),'invalid Excel serial');
  const base=system==='1904'?Date.UTC(1904,0,1):Date.UTC(1899,11,n<60?31:30);
  return new Date(base+n*86400000).toISOString().slice(0,10);
}
export function readXlsx(body,p,year){
  const data=extract(body,['xlsx',p.sheet]);
  check(data.dateSystem===p.dateSystem,'XLSX date system drift');
  const rows=data.rows;check(rows.length>=2,'empty XLSX data');
  for(let i=0;i<rows.length;i++){
    check(rows[i].line===i+1&&Object.keys(rows[i].cells).length===p.header.length,'XLSX row/column drift');
  }
  check(p.header.every((v,i)=>asText(rows[0],i)===v),'XLSX header drift');
  const found=[];
  for(const row of rows.slice(1)){
    check(asText(row,p.scopeColumn)===p.scopeValue,'XLSX scope drift at '+row.line);
    const name=asText(row,p.nameColumn),note=asText(row,p.notesColumn);
    const [kind,value]=cell(row,p.dateColumn);
    let date;
    if(p.dateEncoding==='excel-serial'){
      check(kind==='number','XLSX numeric date required');date=excelDate(value,data.dateSystem);
    }else{check(kind==='text'||kind==='date','XLSX ISO date required');date=value;}
    check(civil(date)&&name&&!/^[=+@-]/.test(name)&&!/^[=+@-]/.test(note),'invalid XLSX event');
    if(Number(date.slice(0,4))===year)found.push({date,name,note,locator:'xlsx:sheet:'+p.sheet+':row:'+row.line});
  }
  check(found.length>0,'requested XLSX year absent');return found;
}
const datePattern=/^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})$/;
function printedDate(value,year){
  const m=datePattern.exec(value);check(m,'invalid printed date');
  const date=m[4]+'-'+String(months.indexOf(m[2])+1).padStart(2,'0')+'-'+m[3].padStart(2,'0');
  check(civil(date)&&Number(m[4])===year&&days[new Date(date+'T00:00:00Z').getUTCDay()]===m[1],'PDF date/year/weekday drift');
  return date;
}
export function parsePdfLayout(pages,p,year){
  check(pages.length===p.pageCount,'PDF page count drift');
  const lines=pages[p.page-1].split(/\r?\n/).map((raw,i)=>({raw:raw.trim(),line:i+1})).filter(x=>x.raw);
  const whole=normalized(lines.map(x=>x.raw).join(' '));
  for(const anchor of p.requiredTokens)check(whole.includes(normalized(anchor)),'PDF scope evidence drift');
  const starts=lines.filter(x=>normalized(x.raw).endsWith(p.startAfter)),ends=lines.filter(x=>normalized(x.raw).startsWith(p.endBefore));
  check(starts.length===1&&ends.length===1&&starts[0].line<ends[0].line,'PDF section missing or ambiguous');
  const section=lines.filter(x=>x.line>starts[0].line&&x.line<ends[0].line);
  const result=[];let pending=[];
  for(const x of section){
    // Poppler layout separates the name and civil-date columns with 2+ spaces.
    const m=/^(.*?)\s{2,}((?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),?\s+.+)$/.exec(x.raw);
    if(!m){check(pending.length<p.maxContinuationLines&&!/\d{4}\b/.test(x.raw),'unparsed PDF schedule line');pending.push(x);continue;}
    const date=printedDate(normalized(m[2]),year);
    const name=safe([...pending.map(v=>v.raw),m[1]].join(' '));
    check(name,'missing PDF name');result.push({name,date,note:'',locator:'pdf:page:'+p.page+':line:'+(pending[0]?.line??x.line)+'-'+x.line});
    pending=[];
  }
  check(!pending.length&&result.length===p.rowCount,'PDF row count or continuation drift');
  const footers=lines.filter(x=>x.line>ends[0].line&&normalized(x.raw)===p.exceptionEndBefore);
  check(footers.length===1,'PDF exception section boundary drift');
  const tail=normalized(lines.filter(x=>x.line>=ends[0].line&&x.line<footers[0].line).map(x=>x.raw).join(' '));
  check(createHash('sha256').update(tail).digest('hex')===p.exceptionBlockSha256,'PDF reviewed exception block changed');
  // Exceptions are separate claims, each anchored to a reviewed verbatim
  // paragraph and a printed date; not generated from annual rules.
  for(const e of p.exceptions){
    const anchor=normalized(e.anchor);
    check(tail.indexOf(anchor)>=0&&tail.indexOf(anchor)===tail.lastIndexOf(anchor)&&anchor.includes(e.printedDate),'PDF exception evidence drift');
    const date=printedDate(e.printedDate,year);
    result.push({name:safe(e.name),date,note:safe(e.note),kind:e.kind,locator:'pdf:page:'+p.page+':section-after-line:'+ends[0].line+':exception:'+e.id});
  }
  return result;
}
export function readPdf(body,p,year){return parsePdfLayout(extract(body,['pdf']).pages,p,year);}
