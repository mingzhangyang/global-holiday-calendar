// Restricted, inert calendar adapters. No links, scripts, spreadsheet formulas,
// timezone conversion, recurrence expansion or public identity allocation.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const check=(v,m)=>{if(!v)throw Error(m);};
const bounded=text=>check(typeof text==='string'&&text.length>0&&text.length<=2_000_000,'invalid format input');
export const normalized=value=>value.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu,'').replace(/\s+/gu,' ').trim();
const civil=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;};
const safe=x=>{check(typeof x==='string'&&x.length<=1000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f<>]/u.test(x),'unsafe field');return normalized(x);};
const selectYear=(rows,year)=>{const chosen=rows.filter(x=>Number(x.date.slice(0,4))===year);check(chosen.length>0,'requested year absent in source');return chosen;};
const headerEq=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);

// RFC 4180 subset: exact header, comma, doubled quotes, CRLF/LF, quoted newlines.
// Never evaluate formulas. Scope comes from every row or an explicitly reviewed whole-file endpoint.
export function readCsv(text,p,year){
  bounded(text);text=text.replace(/^\ufeff/,'');
  const rows=[];let row=[],field='',state='start',line=1,startLine=1;
  const endField=()=>{check(field.length<=1000&&row.length<64,'CSV field limit');row.push(field);field='';state='start';};
  const endRow=()=>{endField();check(rows.length<10001,'CSV record limit');rows.push({cells:row,line:startLine});row=[];startLine=line+1;};
  for(let i=0;i<text.length;i++){
    let ch=text[i];if(ch==='\r'){check(text[i+1]==='\n','bare CR in CSV');i++;ch='\n';}
    if(state==='quoted'){
      if(ch==='"')state='closed';else{field+=ch;if(ch==='\n')line++;}
    }else if(state==='closed'){
      if(ch==='"'){field+='"';state='quoted';}
      else if(ch===',')endField();else if(ch==='\n'){endRow();line++;}else throw Error('invalid CSV after quote');
    }else if(ch===',' ){endField();}
    else if(ch==='\n'){endRow();line++;}
    else if(ch==='"'){check(state==='start','unexpected CSV quote');state='quoted';}
    else {field+=ch;state='plain';}
    check(field.length<=1000,'CSV field limit');
  }
  check(state!=='quoted','unclosed CSV quote');if(row.length||field.length||state!=='start')endRow();
  check(rows.length>=2&&headerEq(rows[0].cells,p.header),'CSV header drift');
  return selectYear(rows.slice(1).map(({cells,line:at})=>{
    check(cells.length===p.header.length,'CSV column drift at '+at);
    const endpointScoped=p.scopeMode==='reviewed-endpoint';
    if(!endpointScoped)check(cells[p.scopeColumn]===p.scopeValue,'CSV scope drift at '+at);
    let date=cells[p.dateColumn];
    if(endpointScoped&&p.dateEncoding==='yyyy/M/d'){
      const m=/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(date);
      check(m,'invalid CSV civil date at '+at);date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
    }
    const name=safe(cells[p.nameColumn]),note=endpointScoped?'':safe(cells[p.notesColumn]);
    check(civil(date)&&name&&!/^[=+@-]/.test(name)&&!/^[=+@-]/.test(note),'invalid CSV event at '+at);
    return {date,name,note,locator:'csv:line:'+at};
  }),year);
}

// Deliberately narrow RFC 5545 support. Only single-day all-day VEVENTs,
// explicit calendar name or reviewed endpoint UID namespace, unique source UID and no recurrence or overrides.
function icsText(value){
  let out='';
  for(let i=0;i<value.length;i++){
    const ch=value[i];if(ch!=='\\'){out+=ch;continue;}
    const next=value[++i];check(next!==undefined&&/[nN,;\\]/.test(next),'unsupported ICS escape');
    out+=/[nN]/.test(next)?'\n':next;
  }
  return safe(out);
}
function icsDate(value){
  check(/^\d{8}$/.test(value),'ICS date-time or invalid date');
  const date=value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6);
  check(civil(date),'invalid ICS date');return date;
}
export function readIcs(text,p,year){
  bounded(text);text=text.replace(/^\ufeff/,'');
  check(!/\r(?!\n)/.test(text),'bare CR in ICS');
  const physical=text.replace(/\r\n/g,'\n').split('\n');if(physical.at(-1)==='')physical.pop();
  const lines=[];
  for(let i=0;i<physical.length;i++){
    const s=physical[i];check(s.length>0&&s.length<=8192,'invalid ICS physical line');
    if(/^[ \t]/.test(s)){check(lines.length>0,'orphan ICS fold');lines.at(-1).value+=s.slice(1);check(lines.at(-1).value.length<=8192,'ICS folded line limit');}
    else lines.push({value:s,line:i+1});
  }
  check(lines.length<=100000&&lines[0]?.value==='BEGIN:VCALENDAR'&&lines.at(-1)?.value==='END:VCALENDAR','invalid ICS calendar boundary');
  const cal=new Map(),events=[],uids=new Set();let event=null;
  const calendarProps=new Set(['VERSION','PRODID','CALSCALE','METHOD','X-WR-CALNAME','NAME','X-WR-CALDESC','X-WR-TIMEZONE','X-PUBLISHED-TTL','REFRESH-INTERVAL','SOURCE','URL']);
  const eventProps=new Set(['UID','DTSTART','DTEND','SUMMARY','DESCRIPTION','DTSTAMP','CREATED','LAST-MODIFIED','SEQUENCE','TRANSP','CLASS','CATEGORIES','URL','STATUS','LOCATION']);
  for(const {value,line} of lines.slice(1,-1)){
    if(value==='BEGIN:VEVENT'){check(!event&&events.length<10000,'nested or oversized ICS event collection');event={fields:new Map(),line};continue;}
    if(value==='END:VEVENT'){
      check(event,'unmatched VEVENT');const f=event.fields;
      for(const k of ['UID','DTSTART','SUMMARY'])check(f.has(k),'missing ICS '+k);
      const uid=f.get('UID'),date=icsDate(f.get('DTSTART')),name=icsText(f.get('SUMMARY'));
      check(uid.length>0&&uid.length<=1000&&!/[\x00-\x20\x7f<>]/u.test(uid)&&!uids.has(uid)&&name,'duplicate or invalid ICS UID/name');uids.add(uid);
      if(p.identityMode==='uid-namespace'){
        check(uid.startsWith(p.uidPrefix+date+'-')&&uid.endsWith(p.uidSuffix)&&uid.length>p.uidPrefix.length+date.length+1+p.uidSuffix.length,'ICS event namespace/date drift');
        check(f.has('DTEND')&&f.get('SEQUENCE')==='0'&&/^\d{8}T\d{6}Z$/.test(f.get('DTSTAMP')??''),'ICS reviewed event structure drift');
      }
      const next=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
      if(f.has('DTEND'))check(icsDate(f.get('DTEND'))===next,'ICS multi-day or invalid end date');
      check(!f.has('STATUS')||f.get('STATUS')==='CONFIRMED','unsupported ICS event status');
      events.push({date,name,note:f.has('DESCRIPTION')?icsText(f.get('DESCRIPTION')):'',locator:'ics:line:'+event.line});
      event=null;continue;
    }
    const m=/^([A-Z0-9-]+)(;[^:]*)?:(.*)$/i.exec(value);
    check(m,'invalid ICS property at '+line);
    const key=m[1].toUpperCase(),params=(m[2]??'').toUpperCase(),val=m[3],map=event?event.fields:cal;
    check((event?eventProps:calendarProps).has(key)&&!map.has(key),'unsupported or duplicate ICS property '+key);
    if(key==='DTSTART'||key==='DTEND')check(params===';VALUE=DATE','ICS all-day VALUE=DATE required');
    else check(!params,'unsupported ICS parameters '+key);
    map.set(key,val);
  }
  check(!event&&cal.get('VERSION')==='2.0'&&cal.has('PRODID')&&(!cal.has('METHOD')||cal.get('METHOD')==='PUBLISH'),'invalid ICS metadata');
  check(!cal.has('CALSCALE')||cal.get('CALSCALE')==='GREGORIAN','unsupported ICS calendar scale');
  if(p.identityMode==='uid-namespace'){
    check(cal.get('PRODID')===p.prodId&&cal.get('METHOD')==='PUBLISH'&&cal.get('CALSCALE')==='GREGORIAN'&&!cal.has('X-WR-CALNAME')&&!cal.has('NAME'),'ICS calendar namespace metadata drift');
  }else check(cal.has(p.calendarNameField)&&icsText(cal.get(p.calendarNameField))===p.calendarName,'ICS calendar identity drift');
  return selectYear(events,year);
}

// HTML uses the Python standard-library tokenizer in an isolated subprocess.
// It does not build a browser DOM, execute scripts or resolve external assets.
export function extractHtml(text,p){
  bounded(text);
  const result=spawnSync('python3',['-I','-B',fileURLToPath(new URL('./html-tables.py',import.meta.url))],{input:text,encoding:'utf8',timeout:5000,maxBuffer:8_000_000,windowsHide:true});
  check(!result.error&&result.status===0,'HTML tokenizer failed or exceeded resource limit');
  const page=JSON.parse(result.stdout);
  for(const token of p.pageTokens)check(normalized(page.text).includes(normalized(token)),'HTML page/scope evidence drift: '+token);
  const eligible=page.tables.filter(t=>{
    if(!t.rows.length)return false;
    const first=t.rows[0].cells.map(normalized);
    if(p.header!==null)return headerEq(first,p.header);
    return first.length===p.columns&&/^[A-Za-z]+ \d{1,2}\s*\*{0,3}$/.test(first[p.dateColumn])&&/^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)$/.test(first[p.weekdayColumn]);
  });
  check(eligible.length===1,'HTML target table missing or ambiguous');
  const table=eligible[0];check(!table.invalid,'unsupported HTML structure in selected table');
  // Notes must be complete leading visible blocks immediately following the
  // selected table, before a new heading, section, table or layout cell.
  const markers=Object.keys(p.markers);
  if(markers.length){
    const blocks=table.following.map(normalized).filter(Boolean);
    const seen=new Set();
    for(const block of blocks.slice(0,markers.length)){
      const match=/^(\*{1,3})\s*(.+)$/u.exec(block);
      check(match&&Object.hasOwn(p.footnotes,match[1])&&!seen.has(match[1])&&
        normalized(match[2])===normalized(p.footnotes[match[1]]),'HTML footnote marker/text drift');
      seen.add(match[1]);
    }
    check(seen.size===markers.length&&!blocks.slice(markers.length).some(b=>b.startsWith('*')),'HTML footnote missing or duplicate');
  }
  const rows=table.rows.slice(p.header===null?0:1);
  check(rows.length>0&&rows.length<=500,'invalid HTML row count');
  return rows.map(row=>{
    check(row.cells.length===p.columns,'HTML column drift at '+row.line);
    const cells=row.cells.map(safe);
    // The rendered date parser handles known marker semantics, including an
    // optional layout space before the marker produced by nested sup elements.
    cells[p.dateColumn]=cells[p.dateColumn].replace(/\s+(\*{1,3})$/,'$1');
    return {cells,locator:'html:table:'+table.index+':line:'+row.line};
  });
}
