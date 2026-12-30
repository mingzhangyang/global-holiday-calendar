import {SOURCE,SOURCE_VERSION,SCHEMA,LICENSE,isCountry,isYear,isDate,nonempty,assert,canonicalType,sortUnique,validateRows,eventUid,canonicalJson} from './contract.mjs';
import { countryDefaultScope, legalNatureFor, appliesToJurisdiction } from '../../shared/holiday-jurisdictions.js';
import engineAdapter from '../config/engine-adapter.json' with { type: 'json' };
import { createEngineAdapter } from './engine-adapter.mjs';
export const adaptPublished=createEngineAdapter(engineAdapter);
// Rule strings are internal matching keys, not cross-provider IDs. Preserve
// local calendar date instead of UTC-converting Date.start.
function collect(instance,year,country,adapt) {
  const rows=new Map();
  for (const y of [year-1,year,year+1]) {
    const list=instance.getHolidays(y);
    assert(Array.isArray(list),'engine returned invalid list');
    for(const h of list){
      assert(nonempty(h?.date)&&nonempty(h.name)&&nonempty(h.rule),'missing engine field');
      assert(isDate(h.date.slice(0,10),Number(h.date.slice(0,4))),'invalid engine date');
      const event=adapt(country,h);
      if(!event) continue;
      const {date,name,rule}=event;
      if(!isDate(date,year)) continue;
      canonicalType(h.type);
      const key=JSON.stringify([date,rule,h.type,h.substitute===true]);
      const row={date,name,rawType:h.type,rule,substitute:h.substitute===true};
      if(rows.has(key)) {
        const {evaluationYears,...previous}=rows.get(key);
        assert(canonicalJson(previous)===canonicalJson(row),'ambiguous rule/date identity');
        if(!evaluationYears.includes(y))evaluationYears.push(y);
      } else rows.set(key,{...row,evaluationYears:[y]});
    }
  }
  return rows;
}
function pathId(country,state,region) { return [country,state,region].filter(Boolean).map(s=>String(s).toUpperCase()).join('/'); }
function optionsMap(x) { if(x==null)return {}; assert(typeof x==='object'&&!Array.isArray(x),'invalid jurisdiction map');return x; }
// Optional offline observer receives the original path-specific claims before
// the legacy public projection merges names, rules or legal variants.
export function generateCountryYear(Engine,country,year,countryName=country,{onClaim,adapt=adaptPublished}={}) {
  assert(isCountry(country)&&isYear(year),'invalid country-year');
  const catalog=new Engine();
  const countries=optionsMap(catalog.getCountries('en'));
  if(!Object.hasOwn(countries,country))return {country,year,status:'unsupported',issues:['no engine rules'],holidays:[]};
  const states=Object.keys(optionsMap(catalog.getStates(country,'en'))).sort();
  const paths=[{id:country,state:undefined,region:undefined}];
  for(const state of states){
    paths.push({id:pathId(country,state),state});
    for(const region of Object.keys(optionsMap(catalog.getRegions(country,state,'en'))).sort()) paths.push({id:pathId(country,state,region),state,region});
  }
  assert(new Set(paths.map(x=>x.id)).size===paths.length,'duplicate jurisdiction path');
  const issues=[], events=new Map(), occurrences=new Map();
  // Event identity is the name-based ICS UID; the date/rule occurrence is used
  // only to recognise a region that renames a holiday instead of omitting it.
  const occKey=(date,rule)=>`${date}|${rule}`;
  for(const p of paths){
    const en=adapt.prepare(new Engine(country,p.state,p.region,{languages:['en']}),country,p.id);
    const local=adapt.prepare(new Engine(country,p.state,p.region),country,p.id);
    const english=collect(en,year,country,adapt), localized=collect(local,year,country,adapt);
    // The English engine drops events that have no English name. That is a
    // naming gap to review, not a reason to discard the whole country-year.
    for(const key of english.keys()) assert(localized.has(key),'unmatched local-language event');
    const occ=new Map();occurrences.set(p.id,occ);
    for(const [key,localRow] of localized){
      const h=english.get(key)??localRow, localName=localRow.name;
      onClaim?.({path:p.id,date:h.date,rule:h.rule,providerType:h.rawType,
        substitute:h.substitute,name:h.name,localName,englishAvailable:english.has(key),
        evaluationYears:[...localRow.evaluationYears],englishEvaluationYears:[...(english.get(key)?.evaluationYears??[])]});
      const uid=eventUid({...h,countryCode:country});
      if(!english.has(key))issues.push(`no English name, local name used: ${uid}`);
      if(!events.has(uid))events.set(uid,{date:h.date,name:h.name,localNames:new Map(),pathIds:new Set(),rules:new Set(),variants:new Map()});
      const row=events.get(uid);
      const variantKey=`${h.rawType}|${h.substitute}`;
      if(!row.variants.has(variantKey))row.variants.set(variantKey,{rawType:h.rawType,substitute:h.substitute,pathIds:new Set()});
      row.variants.get(variantKey).pathIds.add(p.id);
      if(row.localNames.has(p.id)&&row.localNames.get(p.id)!==localName)issues.push(`local name conflict: ${uid} ${p.id}`);
      row.localNames.set(p.id,localName);row.pathIds.add(p.id);row.rules.add(h.rule);
      const ok=occKey(h.date,h.rule);
      if(!occ.has(ok))occ.set(ok,[]);
      occ.get(ok).push({uid,localName});
    }
  }
  const holidays=[];
  for(const [uid,h] of events){
    const keys=[...h.rules].map(rule=>occKey(h.date,rule));
    // A path covers an event when it lists it, or lists the same date/rule
    // occurrence under another name (a regional rename, e.g. US MLK Day).
    const renamed=p=>keys.flatMap(k=>occurrences.get(p.id).get(k)??[]).find(o=>o.uid!==uid);
    const covers=p=>h.pathIds.has(p.id)||renamed(p)!==undefined;
    const nationwide=h.pathIds.has(country);
    const jurisdictions=[];const subdivisionCodes=[];const extraNames=new Map();
    if(nationwide){
      // Root rules are the country's national calendar. A region that omits one
      // is an exception to review; it never demotes the holiday to regional.
      jurisdictions.push(country);
      const gaps=[], note=p=>{if(!h.pathIds.has(p.id))extraNames.set(p.id,renamed(p).localName);};
      for(const state of states){
        const statePath=paths.find(p=>p.id===pathId(country,state)), children=paths.filter(p=>p.state===state&&p.region);
        if(covers(statePath)){
          note(statePath);
          for(const child of children){if(covers(child))note(child);else gaps.push(child.id);}
        } else if(children.length&&children.every(covers))children.forEach(note);
        else gaps.push(statePath.id);
      }
      if(gaps.length)issues.push(`national holiday absent in ${gaps.length} region(s): ${uid} ${gaps.slice(0,12).join(',')}${gaps.length>12?',...':''}`);
    } else for(const state of states){
      const stateId=pathId(country,state), children=paths.filter(p=>p.state===state&&p.region);
      if(h.pathIds.has(stateId)){
        jurisdictions.push(stateId);const code=String(state).toUpperCase();if(/^[A-Z0-9]{1,3}$/.test(code))subdivisionCodes.push(`${country}-${code}`);
        const lacking=children.filter(p=>!h.pathIds.has(p.id)).map(p=>p.id);
        if(lacking.length)issues.push(`state holiday absent in region(s): ${uid} ${lacking.join(',')}`);
      } else for(const child of children)if(h.pathIds.has(child.id))jurisdictions.push(child.id);
    }
    assert(jurisdictions.length>0,`event without jurisdiction: ${uid}`);
    // Same name/date with different provider type or substitute flag: keep one
    // deterministic classification and record the conflict for review. The
    // national (root) classification wins; otherwise the one covering the most
    // paths, then the public one.
    const variants=[...h.variants.values()].sort((a,b)=>Number(b.pathIds.has(country))-Number(a.pathIds.has(country))||b.pathIds.size-a.pathIds.size||Number(canonicalType(b.rawType)==='public')-Number(canonicalType(a.rawType)==='public')||`${a.rawType}|${a.substitute}`.localeCompare(`${b.rawType}|${b.substitute}`));
    const chosen=variants[0];
    if(variants.length>1)issues.push(`classification conflict: ${uid} (kept ${chosen.rawType}${chosen.substitute?'/substitute':''})`);
    const type=canonicalType(chosen.rawType);
    const localName=h.localNames.get(country)??[...h.localNames.values()][0];
    const localNameVariants=Object.fromEntries([...h.localNames,...extraNames].sort(([a],[b])=>a.localeCompare(b)));
    holidays.push({id:`dataset-${h.date}-${encodeURIComponent(h.name)}-${country}`,name:h.name,localName,date:h.date,countryCode:country,country:countryName,type,legalNature:legalNatureFor(type,chosen.rawType),scope:countryDefaultScope(type,nationwide),source:SOURCE,sourceVersion:SOURCE_VERSION,global:nationwide,subdivisionCodes:sortUnique(subdivisionCodes),jurisdictions:sortUnique(jurisdictions),substitute:chosen.substitute,providerType:chosen.rawType,rules:sortUnique(h.rules),localNameVariants});
  }
  holidays.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'en'));
  const jurisdictionInventory=paths.map(p=>p.id);
  validateRows(holidays,country,year,jurisdictionInventory);
  return {schema:SCHEMA,country,year,status:'candidate',source:SOURCE,sourceVersion:SOURCE_VERSION,license:LICENSE,issues:sortUnique(issues),jurisdictionInventory,holidays};
}
export function checkOfficial(candidate,checks){
  return checks.filter(c=>c.country===candidate.country&&c.year===candidate.year).map(c=>({...c,passed:candidate.holidays.some(h=>h.date===c.date&&h.legalNature==='statutory'&&(c.substitute===undefined||h.substitute===c.substitute)&&(c.state ? appliesToJurisdiction(h,`${c.country}/${c.state}`,candidate.jurisdictionInventory) : h.global)&&(!c.namePattern||new RegExp(c.namePattern,'i').test(h.name+' '+h.localName))&&(!c.excludedState||!appliesToJurisdiction(h,`${c.country}/${c.excludedState}`,candidate.jurisdictionInventory)))}));
}

// The app's own calculated observances (worker/observances.js: solar terms,
// equinoxes, regional seasonal markers) are merged in at build time, after the
// third-party rules; a same-name same-day rule-based holiday wins.
export function appendObservances(candidate,observances){
  assert(candidate.status==='candidate'&&Array.isArray(observances),'invalid observances');
  const byKey=new Map(candidate.holidays.map(h=>[`${h.date}/${h.name.toLowerCase().trim().replace(/\s+/g,' ')}`,h]));
  const issues=[...candidate.issues];
  for(const row of observances){
    assert(row?.countryCode===candidate.country&&isDate(row.date,candidate.year)&&nonempty(row.name)&&row.scope==='extended','invalid calculated observance');
    const key=`${row.date}/${row.name.toLowerCase().trim().replace(/\s+/g,' ')}`;
    if(byKey.has(key)){const h=byKey.get(key);if(h.name!==row.name)issues.push(`observance UID spelling collision: ${key}`);continue;}
    byKey.set(key,{...row,legalNature:legalNatureFor(row.type),localName:row.localName||row.name,global:true,jurisdictions:[candidate.country],subdivisionCodes:[],substitute:false,source:row.source||'calculated'});
  }
  const holidays=[...byKey.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'en'));
  validateRows(holidays,candidate.country,candidate.year,candidate.jurisdictionInventory);
  return {...candidate,holidays,issues:sortUnique(issues),observancesIncluded:true};
}

// Shards hold what the API serves. countryCode/country are implied by the
// file, and the per-region provenance stays in the report.
export function toShardRow(h) {
  const row = {
    id: h.id,
    name: h.name,
    localName: h.localName,
    date: h.date,
    type: h.type,
    legalNature: h.legalNature,
    scope: h.scope,
    source: h.source,
    global: h.global,
    substitute: h.substitute,
    subdivisionCodes: h.subdivisionCodes,
    jurisdictions: h.jurisdictions
  };
  if (h.providerType) row.providerType = h.providerType;
  if (h.subtype) row.subtype = h.subtype;
  if (h.description) row.description = h.description;
  return row;
}
