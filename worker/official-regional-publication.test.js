import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validateRows } from '../dataset/lib/contract.mjs';
import { officialPlans, buildOfficialPublication, officialUid } from '../shared/official-publication.js';
import { REGIONAL_SCHEMA, validRegionalLedger, selectRegionalClaims } from '../shared/regional-ledger.js';
import { legacySubscriptionUid, validPublicIdentityRows } from '../shared/public-identity.js';
import { handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { holiday, shard, datasetEnv } from './test-helpers.js';

const country = 'GB', year = 2026, scotland = 'GB/SCT', england = 'GB/ENG';
// Real registry tuples and historical UIDs, with a synthetic but fully linked
// v3 envelope/ledger. The root-only claim deliberately leaves an ancestor gap.
function fixture() {
  const plans = officialPlans(country, year), records = new Map();
  const inventory = [country, ...plans.map(plan => plan.path)].sort();
  function add(before, path) {
    let record = records.get(before.id);
    if (!record) {
      record = { ...before, candidateId: before.id, holidayKey: 'hk1-' + before.id.slice(4),
        occurrenceId: 'oc1-' + before.id.slice(4), slot: 1, source: 'date-holidays', sourceVersion: '3.40.1',
        sourceKey: 'fixture:' + before.id, localName: before.name, providerType: 'public', type: 'public',
        legalNature: 'statutory', verification: 'rule-predicted', applicability: 'exact-engine-paths',
        allocation: 'retained', paths: [], labels: [], reviewReasons: [], legacyIds: [] };
      records.set(before.id, record);
    }
    record.paths.push(path);
    let label = record.labels.find(entry => entry.name === before.name);
    if (!label) { label = { name: before.name, localName: before.name, paths: [] }; record.labels.push(label); }
    label.paths.push(path);
  }
  for (const plan of plans) {
    for (const before of [...plan.events.filter(event => event.before).map(event => event.before), ...plan.exclusions.map(event => event.before)]) add(before, plan.path);
  }
  const gap = { id: 'ev1-' + 'f'.repeat(64), date: '2026-02-01', name: 'Fixture ancestor claim', role: 'nominal' };
  add({ ...gap, icsUid: legacySubscriptionUid({ ...gap, countryCode: country }) }, country);
  const rows = [], decisions = [];
  for (const record of records.values()) {
    // Regional rows without a national counterpart carry their own ID as UID.
    if (record.icsUid === `${record.id}@global-holiday-calendar`) { record.allocation = 'new'; continue; }
    const legacyId = `dataset-${record.date}-${encodeURIComponent(record.name)}-${country}`;
    const global = record.paths.includes(country);
    record.legacyIds.push(legacyId);
    rows.push(holiday(record.date, record.name, { id: record.id, icsUid: record.icsUid, legacyId,
      global, scope: global ? 'public' : 'extended', jurisdictions: [...record.paths], providerType: 'public',
      substitute: record.role === 'substitute', identity: { status: 'adopted', holidayKey: record.holidayKey,
        occurrenceId: record.occurrenceId, role: record.role, slot: record.slot } }));
    decisions.push({ legacyId, publishedUid: record.icsUid, action: 'retain-adopted-uid',
      variantIds: [record.id], candidateIds: [record.candidateId], reasons: [] });
  }
  const data = shard(country, year, rows, 'United Kingdom', inventory);
  data.regionalLedger = { schema: REGIONAL_SCHEMA, country, year, records: [...records.values()],
    recordCount: records.size, sourceClaims: [...records.values()].reduce((sum, record) => sum + record.paths.length, 0),
    calculatedClaims: 0, legacyDecisions: decisions, reviewedDecisions: [] };
  assert(validPublicIdentityRows(data.holidays, country));
  assert(validRegionalLedger(data.regionalLedger, country, year, inventory, data.holidays));
  assert.equal(selectRegionalClaims(data.regionalLedger, scotland, 'all').status, 'unavailable');
  assert.equal(selectRegionalClaims(data.regionalLedger, scotland, 'public').status, 'unavailable');
  data.officialPublication = buildOfficialPublication(data);
  return data;
}
const request = (endpoint, path, extra = '') => new Request(`https://example.test/api/${endpoint}?country=${country}&year=${year}&jurisdiction=${path}&regionMode=rule-predicted${extra}`);
const endpoints = [[handleHolidays, 'holidays', ''], [handleHolidaySearch, 'holidays/search', '&q=World%20Cup'], [handleIcsFeed, 'holidays.ics', '&years=1']];
const unfold = text => text.replace(/\r\n[ \t]/g, '');

test('real reviewed bank scope reaches exact-path API, search and ICS despite raw ancestor gap', async () => {
  const data = fixture(), env = datasetEnv([data]);
  const plan = officialPlans(country, year).find(p => p.path === scotland);
  const api = await handleHolidays(request('holidays', scotland), env);
  assert.equal(api.status, 200);
  const { holidays: rows, qualityByCountry } = await api.json();
  assert.equal(rows.length, plan.events.length);
  assert.equal(qualityByCountry.GB.officialScope.id, plan.id);
  assert.equal(qualityByCountry.GB.officialScope.path, scotland);
  assert.equal(qualityByCountry.GB.officialScope.basis, 'regional-bank');
  for (const row of rows) {
    assert.equal(row.jurisdiction, scotland);
    assert.equal(row.legalNature, 'bank');
    assert.equal(row.verification, 'official-confirmed');
    assert.equal(row.officialEvidence.basis, 'regional-bank');
    assert.equal(row.officialEvidence.scopeId, plan.id);
  }
  for (const event of plan.events) assert(rows.some(row => row.id === event.before.id && row.icsUid === officialUid(event)));
  // The engine did not list this day when it was published. It does now, and subscribers keep their UID.
  const added = rows.find(row => row.date === '2026-06-15'), addedEvent = plan.events.find(event => event.date === '2026-06-15');
  assert.equal(added.icsUid, addedEvent.retainedUid);
  assert.notEqual(added.icsUid, addedEvent.before.icsUid);
  const excluded = plan.exclusions[0].before;
  assert(!rows.some(row => row.id === excluded.id));
  assert(data.regionalLedger.records.some(row => row.id === excluded.id && row.icsUid === excluded.icsUid));
  for (const path of [scotland, england]) {
    const response = await handleHolidaySearch(request('holidays/search', path, '&q=World%20Cup'), env);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).results.map(row => [row.id, row.icsUid]), path === scotland ? [[added.id, added.icsUid]] : []);
    const feed = await handleIcsFeed(request('holidays.ics', path, '&years=1'), env);
    assert.equal(feed.status, 200);
    const text = unfold(await feed.text());
    assert(text.includes(`X-HOLIDAY-SCOPE:${path}\r\n`));
    assert(text.includes('X-HOLIDAY-BASIS:regional-bank'));
    assert(text.includes('STATUS:CONFIRMED'));
    assert.equal(text.includes(`UID:${added.icsUid}\r\n`), path === scotland);
    assert(!text.includes(`UID:${excluded.icsUid}\r\n`));
  }
  const neighbor = await handleHolidays(request('holidays', england), env);
  assert.equal(neighbor.status, 200);
  const other = (await neighbor.json()).holidays;
  assert(other.some(row => row.date === '2026-04-06') && !rows.some(row => row.date === '2026-04-06'));
  assert(!other.some(row => row.id === added.id));
  for (const [handler, endpoint, extra] of endpoints) {
    const response = await handler(request(endpoint, scotland, extra + '&scope=all'), env);
    assert.equal(response.status, 503);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
  }
});

test('reviewed regional endpoints reject missing and forged overlays or malformed ledger', async () => {
  for (const mutate of [data => delete data.officialPublication,
    data => { data.officialPublication.scopes.find(scope => scope.path === scotland).publicRows.pop(); },
    data => { data.regionalLedger.recordCount++; }]) {
    const data = fixture(); mutate(data);
    const env = datasetEnv([data]);
    for (const [handler, endpoint, extra] of endpoints) {
      const response = await handler(request(endpoint, scotland, extra), env);
      assert.equal(response.status, 503);
      assert.match(response.headers.get('Cache-Control'), /no-store/);
      assert.doesNotMatch(await response.text(), /BEGIN:VCALENDAR/);
    }
  }
});

test('H2.6A browsing cannot bypass the official regional extended-scope gate', async () => {
  const env = datasetEnv([fixture()]);
  const strict = await handleHolidays(request('holidays', scotland, '&scope=all'), env);
  const browse = await handleHolidays(request('holidays', scotland, '&scope=all&regionCoverage=available'), env);
  assert.equal(strict.status, 503);
  assert.equal(browse.status, 503);
  assert.deepEqual(await browse.json(), await strict.json());
});

test('explicit reviewed basis binds API, search and ICS and never falls back', async () => {
  const env = datasetEnv([fixture()]);
  const explicit = '&scope=public&calendarBasis=regional-bank';
  const response = await handleHolidays(request('holidays', scotland, explicit), env);
  assert.equal(response.status, 200);
  const payload = await response.json();
  const automatic = await (await handleHolidays(request('holidays', scotland), env)).json();
  assert.equal(payload.calendarBasis, 'regional-bank');
  assert.deepEqual(payload.holidays, automatic.holidays);
  const found = await handleHolidaySearch(request('holidays/search', scotland, '&q=World%20Cup' + explicit), env);
  assert.equal(found.status, 200);
  assert.equal((await found.json()).calendarBasis, 'regional-bank');
  const feed = await handleIcsFeed(request('holidays.ics', scotland, '&years=1' + explicit), env);
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get('Content-Disposition'), /regional-bank\.ics/);
  assert(unfold(await feed.text()).includes('GB/SCT\\, regional-bank) holidays'));
  for (const [handler, endpoint, extra] of endpoints) {
    const wrong = await handler(request(endpoint, scotland, extra + '&calendarBasis=regional-statutory'), env);
    assert.equal(wrong.status, 503);
    assert.match(wrong.headers.get('Cache-Control'), /no-store/);
    const missing = await handler(new Request(request(endpoint, scotland, extra + '&calendarBasis=regional-bank').url.replace('year=2026','year=2028')), env);
    assert.equal(missing.status, 503);
    for (const invalid of ['&calendarBasis=regional-legal-definition','&calendarBasis=regional-bank&calendarBasis=regional-bank','&scope=all&calendarBasis=regional-bank']) {
      const result = await handler(request(endpoint, scotland, extra + invalid), env);
      assert.equal(result.status, 400);
      assert.match(result.headers.get('Cache-Control'), /no-store/);
    }
  }
});


// Reconstruct a minimal valid shard from all exact reviewed before-tuples.
// Region-only ev1 UIDs are new ledger variants, not historical public rows.
// National dataset-* tuples retain their legacy UID with an unresolved v3
// identity and a separate exact-path candidate, as required by the ledger.
function nhFixture(year, additionalPaths=[], code='US') {
  const plans=officialPlans(code,year), records=new Map();
  const inventory=[...new Set([code,...plans.map(plan=>plan.path),...additionalPaths])].sort();
  const rows=[],decisions=[];
  for(const plan of plans)for(const before of [...plan.events.filter(e=>e.before).map(e=>e.before),...plan.exclusions.map(e=>e.before)]){
    const unresolved=before.id.startsWith('dataset-');
    if(unresolved)assert.equal(plan.path,code);
    const id=unresolved?'ev1-'+createHash('sha256').update(before.id).digest('hex'):before.id;
    const icsUid=unresolved?id+'@global-holiday-calendar':before.icsUid;
    const entry=records.get(before.id)??{...before,id,icsUid,candidateId:id,
      holidayKey:'hk1-'+id.slice(4),occurrenceId:'oc1-'+id.slice(4),slot:1,
      source:'date-holidays',sourceVersion:'3.40.1',sourceKey:'fixture:'+before.id,localName:before.name,
      providerType:'public',type:'public',legalNature:'statutory',verification:'rule-predicted',
      applicability:'exact-engine-paths',allocation:icsUid===id+'@global-holiday-calendar'?'new':'retained',
      paths:[],labels:[],reviewReasons:[],legacyIds:[]};
    if(!entry.paths.includes(plan.path))entry.paths.push(plan.path);
    let label=entry.labels.find(item=>item.name===before.name);
    if(!label){label={name:before.name,localName:before.name,paths:[]};entry.labels.push(label);}
    if(!label.paths.includes(plan.path))label.paths.push(plan.path);
    if(unresolved&&!records.has(before.id)){
      const legacyId=before.id, reasons=['fixture-unresolved-national-identity'];
      entry.legacyIds.push(legacyId);
      entry.reviewReasons.push(...reasons);
      rows.push(holiday(before.date,before.name,{id:legacyId,legacyId,icsUid:before.icsUid,
        global:true,scope:'public',jurisdictions:[code],providerType:'public',
        substitute:before.role==='substitute',identity:{status:'needs-review',candidateIds:[id],reasons}}));
      decisions.push({legacyId,publishedUid:before.icsUid,action:'retain-legacy-separate-variants',
        variantIds:[id],candidateIds:[id],reasons});
    }
    records.set(before.id,entry);
  }
  // Without a federal plan, one root-only claim leaves an ancestor gap in every state.
  const federal=plans.some(plan=>plan.path===code);
  if(!federal){
    const id='ev1-'+'f'.repeat(64),date=year+'-02-01',name='Fixture ancestor claim';
    records.set(id,{id,date,name,role:'nominal',icsUid:legacySubscriptionUid({date,name,countryCode:code}),candidateId:id,
      holidayKey:'hk1-'+id.slice(4),occurrenceId:'oc1-'+id.slice(4),slot:1,source:'date-holidays',sourceVersion:'3.40.1',
      sourceKey:'fixture:'+id,localName:name,providerType:'public',type:'public',legalNature:'statutory',verification:'rule-predicted',
      applicability:'exact-engine-paths',allocation:'retained',paths:[code],labels:[{name,localName:name,paths:[code]}],reviewReasons:[],legacyIds:[]});
  }
  for(const record of records.values()){
    if(record.allocation==='new')continue;
    const name=record.labels.find(label=>label.paths.includes(code))?.name??record.name;
    const legacyId='dataset-'+record.date+'-'+encodeURIComponent(name)+'-'+code;
    const global=record.paths.includes(code);
    record.legacyIds.push(legacyId);
    rows.push(holiday(record.date,name,{id:record.id,icsUid:record.icsUid,legacyId,global,
      scope:global?'public':'extended',jurisdictions:global?[code]:[...record.paths],providerType:'public',
      substitute:record.role==='substitute',identity:{status:'adopted',holidayKey:record.holidayKey,
        occurrenceId:record.occurrenceId,role:record.role,slot:1}}));
    decisions.push({legacyId,publishedUid:record.icsUid,action:'retain-adopted-uid',
      variantIds:[record.id],candidateIds:[record.candidateId],reasons:[]});
  }
  const data=shard(code,year,rows,code==='US'?'United States':'United Kingdom',inventory);
  data.regionalLedger={schema:REGIONAL_SCHEMA,country:code,year,records:[...records.values()],
    recordCount:records.size,sourceClaims:[...records.values()].reduce((sum,row)=>sum+row.paths.length,0),
    calculatedClaims:0,legacyDecisions:decisions,reviewedDecisions:[]};
  validateRows(data.holidays.map(row=>({...row,countryCode:code})),code,year,inventory);
  assert(validPublicIdentityRows(data.holidays,code));
  assert(validRegionalLedger(data.regionalLedger,code,year,inventory,data.holidays));
  // The real federal plan includes unresolved national rows. They must keep
  // the historical UID and link to a separate, valid exact-path candidate.
  const unresolvedRows=data.holidays.filter(row=>row.identity.status==='needs-review');
  assert.equal(unresolvedRows.length>0,federal);
  for(const row of unresolvedRows){
    const candidate=data.regionalLedger.records.find(record=>record.id===row.identity.candidateIds[0]);
    assert.equal(row.id,row.legacyId);
    assert.equal(row.icsUid,legacySubscriptionUid({...row,countryCode:code}));
    assert.equal(candidate?.allocation,'new');
    assert.deepEqual(candidate?.paths,[code]);
    assert.notEqual(candidate?.icsUid,row.icsUid);
  }
  data.officialPublication=buildOfficialPublication(data);
  return data;
}
const nhRequest=(endpoint,extra='',year=2026)=>new Request('https://example.test/api/'+endpoint+
  '?country=US&year='+year+'&jurisdiction=US%2FNH&regionMode=rule-predicted'+extra);
test('New Hampshire real registry exposes both choices and separates API, search and rolling subscriptions',async()=>{
  const env=datasetEnv([nhFixture(2026),nhFixture(2027)]);
  const legal='regional-statutory',leave='regional-state-employee';
  const autoResponse=await handleHolidays(nhRequest('holidays'),env);
  assert.equal(autoResponse.status,200);
  const auto=await autoResponse.json();
  assert.deepEqual(auto.qualityByCountry.US.officialScopes.map(entry=>entry.basis),[legal,leave]);
  assert.equal(auto.qualityByCountry.US.officialScope.basis,legal);
  for(const basis of [legal,leave]){
    const query='&calendarBasis='+basis;
    const response=await handleHolidays(nhRequest('holidays',query),env);
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.qualityByCountry.US.officialScope.basis,basis);
    assert.equal(data.holidays.length,basis===legal?11:10);
    assert(data.holidays.every(row=>row.officialEvidence.basis===basis));
    if(basis===legal)assert.deepEqual(data.holidays,auto.holidays);
    const found=await handleHolidaySearch(nhRequest('holidays/search','&q=Columbus'+query),env);
    assert.equal(found.status,200);
    assert.equal((await found.json()).results.length,basis===legal?1:0);
    const feed=await handleIcsFeed(nhRequest('holidays.ics','&years=2'+query),env);
    assert.equal(feed.status,200);
    const text=unfold(await feed.text());
    assert.equal((text.match(/BEGIN:VEVENT/g)||[]).length,basis===legal?22:21);
    assert(text.includes('X-HOLIDAY-BASIS:'+basis+'\r\n'));
    assert(!text.includes('X-HOLIDAY-BASIS:'+(basis===legal?leave:legal)+'\r\n'));
    assert.equal(text.includes('SUMMARY:Columbus Day'),basis===legal);
    assert.equal((await handleIcsFeed(nhRequest('holidays.ics','&years=2'+query,2027),env)).status,503);
  }
  const unavailable=await handleHolidays(nhRequest('holidays','&calendarBasis=regional-bank'),env);
  assert.equal(unavailable.status,503);
  const error=await unavailable.json();
  assert.deepEqual(error.qualityByCountry.US.officialScopes.map(entry=>entry.basis),[legal,leave]);
  assert(!error.holidays);
  assert.equal((await handleIcsFeed(nhRequest('holidays.ics','&years=2'),env)).status,400);
  const national=await handleHolidays(new Request('https://example.test/api/holidays?country=US&year=2026&scope=all'),env);
  assert.equal(national.status,200);
  assert(!(await national.json()).holidays.some(row=>row.officialEvidence?.path==='US/NH'));
});

test('California 2026 employee publication returns named dates and original UIDs without legal or court fallback',async()=>{
 const data=nhFixture(2026),env=datasetEnv([data]);
 const basis='regional-state-employee',base='https://example.test/api/';
 const req=(endpoint,extra='')=>new Request(base+endpoint+'?country=US&year=2026&jurisdiction=US%2FCA&regionMode=rule-predicted'+extra);
 const query='&calendarBasis='+basis;
 const response=await handleHolidays(req('holidays',query),env);assert.equal(response.status,200);
 const body=await response.json(),rows=body.holidays;
 assert.deepEqual(body.qualityByCountry.US.officialScopes.map(s=>s.basis),[basis]);assert.equal(rows.length,11);
 const plan=officialPlans('US',2026).find(p=>p.path==='US/CA');
 const farm=rows.find(r=>r.name==='Farmworkers Day');assert.equal(farm.date,'2026-03-31');
 assert.equal(farm.icsUid,plan.events.find(e=>e.key==='farmworkers').before.icsUid);
 assert(rows.some(r=>r.date==='2026-07-04'));assert(!rows.some(r=>['2026-07-03','2026-06-19'].includes(r.date)));
 const search=await handleHolidaySearch(req('holidays/search',query+'&q=Farmworkers'),env);
 assert.equal(search.status,200);assert.deepEqual((await search.json()).results.map(r=>r.id),[farm.id]);
 const ics=await handleIcsFeed(req('holidays.ics',query+'&years=1'),env);
 assert.equal(ics.status,200);const text=unfold(await ics.text());
 assert(text.includes('UID:'+farm.icsUid+'\r\n'));assert(text.includes('SUMMARY:Farmworkers Day'));
 assert(text.includes('X-HOLIDAY-BASIS:'+basis+'\r\n'));assert(text.includes('DTSTART;VALUE=DATE:20260704'));
 assert(!text.includes('DTSTART;VALUE=DATE:20260703'));
 const unreviewed=await handleHolidays(req('holidays','&calendarBasis=regional-statutory'),env);
 assert.equal(unreviewed.status,503);assert(!(await unreviewed.json()).holidays);
 const feed=await handleIcsFeed(req('holidays.ics',query+'&years=2'),env);
 assert.equal(feed.status,503);assert(!unfold(await feed.text()).includes('BEGIN:VCALENDAR'));
 const national=await handleHolidays(new Request(base+'holidays?country=US&year=2026&scope=all'),env);
 assert.equal(national.status,200);assert(!(await national.json()).holidays.some(r=>r.officialEvidence?.path==='US/CA'));
});

test('Delaware DHR exact basis serves both reviewed years, searches local dates and preserves rolling ICS UIDs',async()=>{
 const env=datasetEnv([nhFixture(2026),nhFixture(2027)]),basis='regional-state-employee',base='https://example.test/api/';
 const req=(endpoint,year,extra='')=>new Request(base+endpoint+'?country=US&year='+year+'&jurisdiction=US%2FDE&regionMode=rule-predicted'+extra);
 const query='&calendarBasis='+basis;
 for(const year of [2026,2027]){
  const res=await handleHolidays(req('holidays',year,query),env);assert.equal(res.status,200);
  const body=await res.json(),rows=body.holidays,plan=officialPlans('US',year).find(p=>p.path==='US/DE');
  assert.deepEqual(body.qualityByCountry.US.officialScopes.map(s=>s.basis),[basis]);
  assert.equal(rows.length,12);assert(rows.every(r=>r.officialEvidence?.basis===basis));
  for(const e of plan.events)assert(rows.some(r=>r.id===e.before.id&&r.icsUid===e.before.icsUid));
  const good=await handleHolidaySearch(req('holidays/search',year,query+'&q=Good%20Friday'),env);
  assert.equal(good.status,200);assert.deepEqual((await good.json()).results.map(r=>r.id),[plan.events.find(e=>e.key==='good-friday').before.id]);
  const election=await handleHolidaySearch(req('holidays/search',year,query+'&q=Election'),env);
  assert.equal(election.status,200);assert.equal((await election.json()).results.length,year===2026?1:0);
  for(const unreviewed of ['regional-statutory','regional-bank']){
   const reject=await handleHolidays(req('holidays',year,'&calendarBasis='+unreviewed),env);
   assert.equal(reject.status,503);assert(!(await reject.json()).holidays);
  }
 }
 const feed=await handleIcsFeed(req('holidays.ics',2026,query+'&years=2'),env);
 assert.equal(feed.status,200);const ics=unfold(await feed.text());assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,24);
 assert(ics.includes('DTSTART;VALUE=DATE:20271231'));assert(ics.includes("SUMMARY:New Year's Day (2028) Observed"));
 assert(ics.includes('X-HOLIDAY-SCOPE:US/DE'));assert(!ics.includes('X-HOLIDAY-SCOPE:US/CA'));
 for(const year of [2026,2027])for(const e of officialPlans('US',year).find(p=>p.path==='US/DE').events)assert(ics.includes('UID:'+e.before.icsUid+'\r\n'));
 assert(!ics.includes('DTSTART;VALUE=DATE:20270704'));assert(!ics.includes('SUMMARY:Return Day'));
 const missing=await handleIcsFeed(req('holidays.ics',2027,query+'&years=2'),env);assert.equal(missing.status,503);assert(!unfold(await missing.text()).includes('BEGIN:VCALENDAR'));
 const national=await handleHolidays(new Request(base+'holidays?country=US&year=2026&scope=all'),env);
 assert.equal(national.status,200);assert(!(await national.json()).holidays.some(r=>r.officialEvidence?.path==='US/DE'));
});

test('Alabama two bases select independently and refuse unsupported years or employee scope',async()=>{
 const env=datasetEnv([nhFixture(2026),nhFixture(2027)]),path='US/AL',legal='regional-statutory',bank='regional-bank',base='https://example.test/api/';
 const req=(endpoint,year,extra='')=>new Request(base+endpoint+'?country=US&year='+year+'&jurisdiction=US%2FAL&regionMode=rule-predicted'+extra);
 const auto=await handleHolidays(req('holidays',2026),env);assert.equal(auto.status,200);
 const data=await auto.json();assert.deepEqual(data.qualityByCountry.US.officialScopes.map(s=>s.basis),[legal,bank]);assert.equal(data.qualityByCountry.US.officialScope.basis,legal);
 for(const basis of [legal,bank]){
  const q='&calendarBasis='+basis,r=await handleHolidays(req('holidays',2026,q),env);assert.equal(r.status,200);
  const rows=(await r.json()).holidays,plan=officialPlans('US',2026).find(p=>p.path===path&&p.basis===basis);
  const count=basis===bank?14:13,uid=e=>e.before?.icsUid??e.newIdentity.id+'@global-holiday-calendar';
  assert.equal(rows.length,count);assert(rows.every(r=>r.officialEvidence.basis===basis));
  for(const e of plan.events)assert(rows.some(r=>r.id===(e.before??e.newIdentity).id&&r.icsUid===uid(e)));
  // The Governor's one-off November 27, 2026 is a bank date only.
  assert.equal(rows.filter(r=>r.date==='2026-11-27').length,basis===bank?1:0);
  const search=await handleHolidaySearch(req('holidays/search',2026,q+'&q=Fraternal'),env);
  assert.equal(search.status,200);assert.equal((await search.json()).results.length,basis===legal?1:0);
  const feed=await handleIcsFeed(req('holidays.ics',2026,q+'&years=1'),env);assert.equal(feed.status,200);
  const ics=unfold(await feed.text());assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,count);assert(ics.includes('X-HOLIDAY-BASIS:'+basis+'\r\n'));assert(ics.includes('DTSTART;VALUE=DATE:20260703'));assert.equal(ics.includes('DTSTART;VALUE=DATE:20261127'),basis===bank);assert(!ics.includes('DTSTART;VALUE=DATE:20260704'));
  for(const e of plan.events)assert(ics.includes('UID:'+uid(e)+'\r\n'));
  // 2027 publishes the statutory basis only. The bank basis never borrows it.
  const rolling=await handleIcsFeed(req('holidays.ics',2026,q+'&years=2'),env),next=await handleHolidays(req('holidays',2027,q),env);
  if(basis===bank){
   assert.equal(rolling.status,200);const only=unfold(await rolling.text());
   assert.equal((only.match(/BEGIN:VEVENT/g)||[]).length,14);assert(!only.includes('DTSTART;VALUE=DATE:2027'));
   assert(only.includes('X-HOLIDAY-COVERED-THROUGH:2026\r\n'));assert(!only.includes('X-HOLIDAY-BASIS:'+legal));
   assert.equal(next.status,503);assert(!(await next.json()).holidays);continue;
  }
  assert.equal(rolling.status,200);const two=unfold(await rolling.text());
  assert.equal((two.match(/BEGIN:VEVENT/g)||[]).length,27);assert(!two.includes('X-HOLIDAY-COVERED-THROUGH'));assert(!two.includes('X-WR-CALDESC'));
  for(const date of ['20270618','20270705','20271125','20271224','20271231'])assert(two.includes('DTSTART;VALUE=DATE:'+date));
  for(const date of ['20270619','20270704','20271126','20271225'])assert(!two.includes('DTSTART;VALUE=DATE:'+date));
  assert.equal(next.status,200);const later=await next.json();
  assert.equal(later.holidays.length,14);assert(later.holidays.every(r=>r.officialEvidence.basis===legal&&r.verification==='official-rule-derived'));
  assert.deepEqual(later.qualityByCountry.US.officialScopes.map(s=>s.basis),[legal]);
  const after=await handleHolidays(req('holidays',2028,q),env);assert.notEqual(after.status,200);
 }
 assert.equal((await handleHolidays(req('holidays',2026,'&calendarBasis=regional-state-employee'),env)).status,503);
 const national=await handleHolidays(new Request(base+'holidays?country=US&year=2026&scope=all'),env);assert.equal(national.status,200);assert(!(await national.json()).holidays.some(r=>r.officialEvidence?.path===path));
});

// The verified 2028 shard publishes Delaware and three calculated states, and lists Alabama without a calendar.
const HELD_PATHS=['US/AL'];
const held2028=(paths=HELD_PATHS)=>nhFixture(2028,paths);
const usFeed=(path,year,extra='',years=2)=>new Request('https://example.test/api/holidays.ics?country=US&year='+year+'&years='+years+'&jurisdiction='+encodeURIComponent(path)+'&regionMode=rule-predicted'+extra);
const refusedFeed=async(response,label)=>{
 assert.equal(response.status,503,label);assert.match(response.headers.get('Cache-Control'),/no-store/);
 assert.doesNotMatch(await response.text(),/BEGIN:VCALENDAR/);
};

test('on 1 January official rolling feeds keep serving the published year and say where they end',async()=>{
 const env=datasetEnv([nhFixture(2027),held2028()]);
 for(const [path,basis] of [['US/AL','regional-statutory'],['US/AL',null]]){
  const plan=officialPlans('US',2027).find(p=>p.path===path&&(!basis||p.basis===basis)),label=path+' '+basis;
  const response=await handleIcsFeed(usFeed(path,2027,basis?'&calendarBasis='+basis:''),env);
  assert.equal(response.status,200,label);const text=unfold(await response.text());
  assert.equal((text.match(/BEGIN:VEVENT/g)||[]).length,plan.events.length,label);
  for(const e of plan.events)assert(text.includes('UID:'+officialUid(e)+'\r\n'),label+' '+e.key);
  assert.equal((text.match(/DTSTART;VALUE=DATE:2027/g)||[]).length,plan.events.length,label);
  assert.equal((text.match(/X-HOLIDAY-COVERED-THROUGH:2027\r\n/g)||[]).length,1,label);
  assert(text.includes('X-WR-CALDESC:Covers dates through 2027. 2028 will be added once its official dates are reviewed.\r\n'),label);
 }
 // Two authorities still need an explicit choice; an unpublished one is never replaced.
 assert.equal((await handleIcsFeed(usFeed('US/NH',2027),env)).status,400);
 await refusedFeed(await handleIcsFeed(usFeed('US/AL',2027,'&calendarBasis=regional-bank'),env),'first year unpublished');
 await refusedFeed(await handleIcsFeed(usFeed('US/AL',2027,'&scope=all'),env),'extended scope');
});

test('on 1 January a next year calculated from the rules completes the feed as tentative dates',async()=>{
 const us=datasetEnv([nhFixture(2027),held2028()]),au=datasetEnv([nhFixture(2027,[],'AU'),nhFixture(2028,[],'AU')]);
 const employee='regional-state-employee',legal='regional-statutory';
 // [region, basis, explicit choice, calculated years, a calculated date, a day off that is not observed]
 for(const [path,basis,explicit,years,present,absent] of [['US/NH',legal,true,[2028],'20280101','20281110'],['US/NH',employee,true,[2028],'20281110','20280101'],
  ['US/MD',employee,true,[2028],'20281110','20280101'],['US/MD',employee,false,[2028],'20281107','20281111'],
  ['US/CA',employee,true,[2027,2028],'20270705','20270704'],['US/CA',employee,false,[2027,2028],'20280101','20271231'],
  ['AU/NSW',legal,true,[2028],'20280103','20280807']]){
  const code=path.slice(0,2),label=path+' '+basis+' '+explicit;
  const url='https://example.test/api/holidays.ics?country='+code+'&year=2027&years=2&jurisdiction='+encodeURIComponent(path)+'&regionMode=rule-predicted'+(explicit?'&calendarBasis='+basis:'');
  const response=await handleIcsFeed(new Request(url),code==='US'?us:au);assert.equal(response.status,200,label);
  const text=unfold(await response.text()),events=text.split('BEGIN:VEVENT').slice(1);
  const plans=[2027,2028].map(y=>officialPlans(code,y).find(p=>p.path===path&&p.basis===basis));
  assert.equal(events.length,plans.flatMap(p=>p.events).length,label);
  for(const plan of plans)for(const e of plan.events){
   const event=events.find(v=>v.includes('UID:'+officialUid(e)+'\r\n')),calculated=years.includes(plan.year);
   assert(event,label+' '+e.date);assert.equal(event.includes('STATUS:TENTATIVE'),calculated,label);
   assert.equal(event.includes('X-HOLIDAY-VERIFICATION:rule-projected\r\n'),calculated,label);
   assert.equal(event.includes('await official confirmation'),calculated,label);
  }
  assert(text.includes('DTSTART;VALUE=DATE:'+present),label);assert(!text.includes('DTSTART;VALUE=DATE:'+absent),label);
  assert(text.includes('X-WR-CALDESC:Dates for '+years.join(' and ')+' are calculated from the holiday rules and await official confirmation. They may change.\r\n'),label);
  assert.doesNotMatch(text,/COVERED-THROUGH/,label);
 }
 // New Hampshire has two calendars in both years, so an address must still name one.
 assert.equal((await handleIcsFeed(usFeed('US/NH',2027),us)).status,400);
});

test('the API and search mark calculated calendars, and the country list ignores them',async()=>{
 const env=datasetEnv([held2028()]),query='?country=US&year=2028&jurisdiction=US%2FMD&regionMode=rule-predicted';
 for(const [handler,endpoint] of [[handleHolidays,'holidays'],[handleHolidaySearch,'holidays/search']]){
  const response=await handler(new Request('https://example.test/api/'+endpoint+query+'&q=day'),env);assert.equal(response.status,200);
  const data=await response.json(),rows=data.holidays??data.results,scope=data.qualityByCountry.US.officialScope;
  assert.equal(scope.projected,true);assert.deepEqual(data.qualityByCountry.US.officialScopes,[scope]);
  assert(rows.length>0&&rows.every(r=>r.verification==='rule-projected'&&r.officialEvidence.status==='rule-projected'&&r.source!=='official-evidence'));
 }
 const official=await (await handleHolidays(new Request('https://example.test/api/holidays'+query.replace('MD','DE')),env)).json();
 assert.equal('projected' in official.qualityByCountry.US.officialScope,false);
 const national=await (await handleHolidays(new Request('https://example.test/api/holidays?country=US&year=2028&scope=all'),env)).json();
 assert(!national.holidays.some(r=>r.verification==='rule-projected'||r.officialEvidence?.status==='rule-projected'));
});

test('on 1 January a region with a published next year keeps a complete two-year feed',async()=>{
 const complete=async(response,plans,label)=>{
  assert.equal(response.status,200,label);const text=unfold(await response.text()),events=plans.flatMap(p=>p.events);
  assert.equal((text.match(/BEGIN:VEVENT/g)||[]).length,events.length,label);
  for(const e of events)assert(text.includes('UID:'+officialUid(e)+'\r\n'),label+' '+e.key);
  assert.doesNotMatch(text,/COVERED-THROUGH|X-WR-CALDESC/,label);return text;
 };
 const us=datasetEnv([nhFixture(2027),held2028()]),gb=datasetEnv([nhFixture(2027,[],'GB'),nhFixture(2028,[],'GB')]);
 const plansFor=(code,path)=>[2027,2028].map(y=>officialPlans(code,y).find(p=>p.path===path));
 for(const extra of ['','&calendarBasis=regional-state-employee']){
  const text=await complete(await handleIcsFeed(usFeed('US/DE',2027,extra),us),plansFor('US','US/DE'),'US/DE'+extra);
  assert(text.includes('DTSTART;VALUE=DATE:20281110'));assert(!text.includes('DTSTART;VALUE=DATE:20281111'));assert(!text.includes('DTSTART;VALUE=DATE:20280101'));
 }
 for(const path of ['GB/ENG','GB/WLS','GB/NIR',scotland])for(const extra of ['','&calendarBasis=regional-bank']){
  const url='https://example.test/api/holidays.ics?country=GB&year=2027&years=2&jurisdiction='+encodeURIComponent(path)+'&regionMode=rule-predicted'+extra;
  const text=await complete(await handleIcsFeed(new Request(url),gb),plansFor('GB',path),path+extra);
  assert(!text.includes('DTSTART;VALUE=DATE:20280101'));
  if(path===scotland){
   const event=date=>text.split('BEGIN:VEVENT').find(part=>part.includes('DTSTART;VALUE=DATE:'+date));
   assert(event('20280103').includes("SUMMARY:New Year's Day (substitute day)"));assert(event('20280104').includes('SUMMARY:2nd January (substitute day)'));
  }
 }
});

test('an official rolling feed is never shortened by a failed, forged or missing year, or across a gap',async()=>{
 const statutory='&calendarBasis=regional-statutory',bank='&calendarBasis=regional-bank',first=nhFixture(2026),second=nhFixture(2027);
 const forged=held2028();forged.officialPublication={revision:'forged',scopes:[]};
 const corrupt=held2028();corrupt.regionalLedger.recordCount++;
 const elsewhere=held2028(['US/CA','US/NY']);
 for(const [label,env] of Object.entries({missing:datasetEnv([second]),failing:datasetEnv([second,held2028()],{failing:['US/2028']}),
  throwing:datasetEnv([second,held2028()],{throwing:['US/2028']}),forged:datasetEnv([second,forged]),corrupt:datasetEnv([second,corrupt]),
  'region not listed':datasetEnv([second,elsewhere])}))
  for(const extra of [statutory,''])await refusedFeed(await handleIcsFeed(usFeed('US/AL',2027,extra),env),label+extra);
 // The first year fails: nothing to serve. Three years: trailing unpublished years go, anything else fails.
 await refusedFeed(await handleIcsFeed(usFeed('US/AL',2027,statutory),datasetEnv([second,held2028()],{failing:['US/2027']})),'first year failing');
 const three=(options,extra)=>handleIcsFeed(usFeed('US/AL',2026,extra,3),datasetEnv([first,second,held2028()],options));
 await refusedFeed(await three({failing:['US/2027']},bank),'failed year before an unpublished one');
 await refusedFeed(await three({failing:['US/2028']},bank),'failed year after an unpublished one');
 const both=await three({},bank);assert.equal(both.status,200);
 const text=unfold(await both.text());assert.equal((text.match(/BEGIN:VEVENT/g)||[]).length,14);assert(text.includes('X-HOLIDAY-COVERED-THROUGH:2026\r\n'));
 const through2027=unfold(await (await three({},statutory)).text());
 assert.equal((through2027.match(/BEGIN:VEVENT/g)||[]).length,27);assert(through2027.includes('X-HOLIDAY-COVERED-THROUGH:2027\r\n'));
});

test('the internal unpublished marker never reaches API or search responses',async()=>{
 const env=datasetEnv([held2028()]),query='?country=US&year=2028&jurisdiction=US%2FAL&regionMode=rule-predicted';
 for(const extra of ['','&calendarBasis=regional-statutory'])for(const [handler,endpoint] of [[handleHolidays,'holidays'],[handleHolidaySearch,'holidays/search']]){
  const response=await handler(new Request('https://example.test/api/'+endpoint+query+extra+'&q=day'),env);
  assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/unpublished/);
 }
});
