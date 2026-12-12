import {test} from 'vitest';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateCountryYear,appendObservances,checkOfficial} from '../lib/generator.mjs';
import {eventUid,validateRows} from '../lib/contract.mjs';
import {POPULAR_COUNTRY_CODES} from '../../worker/countries.js';
// Synthetic engine. Dates below are fixed official cross-check samples, not
// claims of having executed date-holidays. Exercise the actual engine adapter.
const row=(date,name,rule=name,extra={})=>({date:`${date} 00:00:00`,name,rule,type:'public',...extra});
class FixtureEngine {
  constructor(country,state,region,opts){this.country=country;this.state=state;this.region=region;this.english=!!opts?.languages?.includes('en');}
  getCountries(){return {US:'United States',JP:'Japan',GB:'United Kingdom'};}
  getStates(c){return c==='GB'?{ENG:'England',SCT:'Scotland',NIR:'Northern Ireland',WLS:'Wales'}:c==='US'?{NC:'North Carolina',CA:'California'}:undefined;}
  getRegions(c,s){return c==='US'&&s==='CA'?{LA:'Los Angeles'}:undefined;}
  getHolidays(y){
    const l=[row(`${y}-01-01`,'New Year\'s Day','01-01')];
    if(this.country==='US'){
      if(y===2027)l.push(row('2027-06-18','Juneteenth','06-19',{substitute:true}),row('2027-07-05','Independence Day','07-04',{substitute:true}),row('2027-12-24','Christmas Day','12-25',{substitute:true}));
      if(y===2022)l.push(row('2021-12-31',"New Year's Day (substitute day)",'01-01',{substitute:true}));
      if(this.state==='CA'&&this.region==='LA')l.push(row(`${y}-10-10`,'Example local day','10-10'));
    }
    if(this.country==='JP'){
      if(y===2019)l.push(row('2019-05-06',this.english?'Children\'s Day (substitute day)':'振替休日','05-05',{substitute:true}));
      if(y===2027)l.push(row('2027-03-22',this.english?'Spring Equinox Day (substitute day)':'振替休日','equinox',{substitute:true}));
    }
    if(this.country==='GB'&&y===2027){
      if(this.state==='SCT')l.push(row('2027-01-04','New Year (substitute day)','01-02',{substitute:true}),row('2027-08-02','Summer Bank Holiday','aug1'));
      if(this.state==='ENG'||this.state==='WLS'||this.state==='NIR')l.push(row('2027-08-30','Summer Bank Holiday','aug-last'));
      if(this.state==='NIR')l.push(row('2027-03-17',"St Patrick's Day",'03-17'));
    }
    return l;
  }
}
const candidate=(c,y)=>appendObservances(generateCountryYear(FixtureEngine,c,y),[]);
const checks=JSON.parse(await readFile(new URL('../config/official-checks.json',import.meta.url),'utf8'));
test('pinned rule inventory has 199 codes and covers every popular country',async()=>{const c=JSON.parse(await readFile(new URL('../config/countries.json',import.meta.url),'utf8'));const rules=c.ruleCountries.split(' ');assert.equal(rules.length,199);assert.equal(new Set(rules).size,199);assert(POPULAR_COUNTRY_CODES.every(x=>rules.includes(x)));});
test('all nine fixed official samples cross-check against synthetic engine',()=>{let result=[];for(const key of new Set(checks.map(c=>`${c.country}/${c.year}`))){const [c,y]=key.split('/');result.push(...checkOfficial(candidate(c,+y),checks));}assert.equal(result.length,9);assert(result.every(c=>c.passed));});
test('local names retained separately, Japanese substitute flag true',()=>{const h=candidate('JP',2027).holidays.find(h=>h.date==='2027-03-22');assert.equal(h.localName,'振替休日');assert.equal(h.substitute,true);assert.equal(h.global,true);});
test('GB regional holiday never promoted to nationwide',()=>{const h=candidate('GB',2027).holidays.find(h=>h.date==='2027-08-02');assert.equal(h.global,false);assert.deepEqual(h.subdivisionCodes,['GB-SCT']);assert.deepEqual(h.jurisdictions,['GB/SCT']);});
test('GB shared regional event covers England, Wales and NI, not Scotland',()=>{const h=candidate('GB',2027).holidays.find(h=>h.date==='2027-08-30');assert.deepEqual(h.subdivisionCodes,['GB-ENG','GB-NIR','GB-WLS']);});
test('nested regional rule preserved without falsely labeling entire state',()=>{const h=candidate('US',2027).holidays.find(h=>h.date==='2027-10-10');assert.deepEqual(h.jurisdictions,['US/CA/LA']);assert.deepEqual(h.subdivisionCodes,[]);});
test('adjacent year observed date stored in actual date year',()=>{assert(candidate('US',2021).holidays.some(h=>h.date==='2021-12-31'&&h.substitute));assert(!candidate('US',2022).holidays.some(h=>h.date==='2021-12-31'));});
test('2015 and 2035 remain in generator range',()=>{for(const year of [2015,2035])assert(candidate('JP',year).holidays.every(h=>h.date.startsWith(String(year))));});
test('missing engine country is unsupported candidate, not complete',()=>assert.equal(generateCountryYear(FixtureEngine,'ZZ',2027).status,'unsupported'));
test('unexpected engine type fails closed',()=>{class Bad extends FixtureEngine{getHolidays(y){return [row(`${y}-01-01`,'Test','01-01',{type:'unknown'})];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/unknown/);});
test('invalid engine date fails closed',()=>{class Bad extends FixtureEngine{getHolidays(y){return [row(`${y}-02-30`,'Bad')];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/invalid engine date/);});
test('empty dataset fails closed',()=>{class Bad extends FixtureEngine{getHolidays(){return [];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/empty/);});
test('local language record mismatch is not silently joined',()=>{class Bad extends FixtureEngine{getHolidays(y){return this.english?[row(`${y}-01-01`,'Test','a')]:[row(`${y}-01-01`,'Test','b')];}}assert.throws(()=>generateCountryYear(Bad,'JP',2027),/unmatched/);});
test('calculated observances are merged in',()=>{const c=generateCountryYear(FixtureEngine,'JP',2027),ext={date:'2027-06-21',name:'Summer Solstice',localName:'夏至',countryCode:'JP',type:'seasonal',scope:'extended',source:'astronomical-calculation'};const x=appendObservances(c,[ext]);assert(x.observancesIncluded);assert(x.holidays.some(h=>h.source==='astronomical-calculation'&&h.localName==='夏至'));});
test('duplicate event UID rejected',()=>{const c=candidate('JP',2027);assert.throws(()=>validateRows([...c.holidays,c.holidays[0]],'JP',2027,c.jurisdictionInventory),/duplicate UID/);});
test('event UID format separates countries',()=>{assert.equal(eventUid({date:'2027-07-05',name:'Independence Day',countryCode:'US'}),'20270705-Independence%20Day-US@global-holiday-calendar');});
