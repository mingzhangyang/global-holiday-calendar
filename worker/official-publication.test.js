import { test } from 'vitest';
import assert from 'node:assert/strict';
import { officialPlans, buildOfficialPublication, officialUid } from '../shared/official-publication.js';
import { handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { handleCountryMonthPage } from './pages.js';
import { holiday, shard, datasetEnv } from './test-helpers.js';

// Real reviewed before tuples, synthetic raw shard envelope. No mocked
// publication registry: every request must pass the production overlay gate.
function fixture() {
  const plan=officialPlans('CN',2026)[0];
  const before=[...plan.events.filter(e=>e.before).map(e=>e.before),...plan.exclusions.map(e=>e.before)];
  const rows=before.map(r=>holiday(r.date,r.name,{id:r.id,icsUid:r.icsUid,
    legacyId:`dataset-${r.date}-${encodeURIComponent(r.name)}-CN`,substitute:r.role==='substitute',
    identity:r.id.startsWith('ev1-')?{status:'adopted',holidayKey:'hk1-'+'a'.repeat(64),occurrenceId:'oc1-'+'b'.repeat(64),role:r.role,slot:1}:
      {status:'needs-review',candidateIds:['ev1-'+'c'.repeat(64)],reasons:['fixture']}}));
  const data=shard('CN',2026,rows,'China');
  data.officialPublication=buildOfficialPublication(data);
  return data;
}
const req=(endpoint,extra='')=>new Request(`https://example.test/api/${endpoint}?country=CN&year=2026${extra}`);
const unfold=s=>s.replace(/\r\n[ \t]/g,'');
test('reviewed CN scope reaches API, search, ICS and SEO with stable allocations',async()=>{
  const data=fixture(),env=datasetEnv([data]);
  const response=await handleHolidays(req('holidays'),env);assert.equal(response.status,200);
  const {holidays:rows,qualityByCountry}=await response.json();assert.equal(rows.length,13);
  assert.equal(qualityByCountry.CN.officialScope.basis,'national-statutory');
  const added=rows.find(r=>r.date==='2026-05-02');const plan=officialPlans('CN',2026)[0];
  assert.equal(added?.icsUid,officialUid(plan.events.find(e=>e.date==='2026-05-02')));
  assert(!rows.some(r=>r.date==='2026-03-08'));
  const extended=await (await handleHolidays(req('holidays','&scope=all'),env)).json();
  for(const old of data.holidays)assert(extended.holidays.some(r=>r.id===old.id&&r.icsUid===(plan.events.find(e=>e.before?.id===old.id)?.retainedUid??old.icsUid)));
  const search=await handleHolidaySearch(req('holidays/search','&q=Labour'),env);assert.equal(search.status,200);
  assert((await search.json()).results.some(r=>r.id===added.id&&r.icsUid===added.icsUid));
  const ics=await handleIcsFeed(req('holidays.ics','&years=1'),env);assert.equal(ics.status,200);
  const text=unfold(await ics.text());assert(text.includes(`UID:${added.icsUid}\r\n`));assert(text.includes('DTSTART;VALUE=DATE:20260502'));
  assert(text.includes('X-HOLIDAY-BASIS:national-statutory'));assert(!text.includes('DTSTART;VALUE=DATE:20260308'));
  const page=await handleCountryMonthPage({code:'CN',year:2026,month:5},new Request('https://example.test/cn/2026-05'),env);
  assert.equal(page.status,200);assert((await page.text()).includes('datetime="2026-05-02"'));
});
test('missing and forged official publication never fall back to raw public rows',async()=>{
  for(const mutate of [s=>delete s.officialPublication,s=>s.officialPublication.scopes[0].publicRows.pop()]){
    const data=fixture();mutate(data);const env=datasetEnv([data]);
    const api=await handleHolidays(req('holidays'),env);assert.equal(api.status,502);assert.match(api.headers.get('Cache-Control'),/no-store/);
    const search=await handleHolidaySearch(req('holidays/search','&q=new'),env);assert.equal(search.status,503);
    const ics=await handleIcsFeed(req('holidays.ics','&years=1'),env);assert.equal(ics.status,503);assert.doesNotMatch(await ics.text(),/BEGIN:VCALENDAR/);
  }
});
