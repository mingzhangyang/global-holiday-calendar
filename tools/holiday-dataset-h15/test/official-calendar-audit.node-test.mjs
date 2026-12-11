import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compareOfficialCalendar} from '../lib/official-calendar-audit.mjs';
const spec={country:'US',year:2027,authority:'synthetic observed calendar',reference:'fixture',dates:['07-05','12-31']};
class Engine {
  getCountries(){return {US:'USA'};}
  getStates(){return {NC:'North Carolina'};}
  getHolidays(y){
    const row=(date,name,rule,substitute=false,type='public')=>({date:date+' 00:00:00',name,rule,type,substitute});
    if(y===2027)return [row('2027-07-04','Independence Day','4 July'),row('2027-07-05','Independence Day (substitute day)','4 July',true),row('2027-10-31','Halloween','10-31',false,'observance')];
    if(y===2028)return [row('2027-12-31',"New Year's Day (substitute day)",'01-01',true)];
    return [];
  }
}
test('official date probe catches extra nominal dates and retains cross-year observed days',()=>{
  const x=compareOfficialCalendar(Engine,spec);
  assert.deepEqual(x.missing,[]);assert.deepEqual(x.extra.map(r=>r.date),['2027-07-04']);
  assert.equal(x.matchedDateCount,2);assert.equal(x.reviewRequired,true);assert.equal(x.exactDateMatch,false);
});
test('official date probe flags missing official dates and excludes nonpublic observances',()=>{
  const x=compareOfficialCalendar(Engine,{...spec,dates:[...spec.dates,'10-31']});
  assert.deepEqual(x.missing,['2027-10-31']);
});
test('official date probe validates jurisdiction and input dates',()=>{
  assert.throws(()=>compareOfficialCalendar(Engine,{...spec,state:'XX'}),/state missing/);
  assert.throws(()=>compareOfficialCalendar(Engine,{...spec,dates:['02-30']}),/invalid official date/);
});
test('official date-set references distinguish all six scopes and include the cross-year US observed day',async()=>{
  const specs=JSON.parse(await readFile(new URL('../config/official-calendars-2027.json',import.meta.url),'utf8'));
  assert.equal(specs.length,6);assert.equal(specs.find(x=>x.country==='JP').dates.length,17);
  assert.equal(specs.find(x=>x.country==='US').dates.length,12);assert(specs.find(x=>x.country==='US').dates.includes('12-31'));
  assert.equal(specs.find(x=>x.state==='SCT').dates.includes('03-29'),false);
});
