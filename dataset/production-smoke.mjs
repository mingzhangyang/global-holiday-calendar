// Read-only, bounded checks against the deployed Worker. No write or deploy.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const origin = process.argv.slice(2).find(value => !value.startsWith('--')) || 'https://holidays.orangely.xyz';
const expectH24 = process.argv.includes('--expect-h24');
const base = new URL(origin);
assert(['http:', 'https:'].includes(base.protocol) && !base.username && !base.password, 'Invalid origin');
const results = [];
async function check(label, fn) {
  const start = performance.now();
  try {
    await fn();
    results.push({check: label, result: 'PASS', ms: Math.round(performance.now() - start)});
  } catch (error) {
    results.push({check: label, result: 'FAIL', ms: Math.round(performance.now() - start), error: error.message, cause: error.cause?.code});
  }
}
async function get(path) {
  const response = await fetch(new URL(path, base), {signal: AbortSignal.timeout(15000), headers: {'Cache-Control': 'no-cache'}});
  assert.equal(response.status, 200, `${path}: HTTP ${response.status}`);
  return response;
}
async function json(path) {
  const response = await get(path);
  assert.match(response.headers.get('content-type') || '', /json/i);
  return response.json();
}
function calendar(body) {
  const lines = body.replace(/\r\n[ \t]/g, '').split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-2), 'END:VCALENDAR');
  const events = [];
  let event = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { assert(!event); event = {}; continue; }
    if (line === 'END:VEVENT') { assert(event); events.push(event); event = null; continue; }
    if (event) { const i = line.indexOf(':'); assert(i > 0); event[line.slice(0,i)] = line.slice(i+1); }
  }
  assert(!event && events.length);
  assert.equal(new Set(events.map(e => e.UID)).size, events.length);
  for (const event of events) {
    assert.match(event.UID, /@global-holiday-calendar$/);
    assert.match(event['DTSTART;VALUE=DATE'], /^\d{8}$/);
    assert.match(event['DTEND;VALUE=DATE'], /^\d{8}$/);
    const s = event['DTSTART;VALUE=DATE'];
    const start = new Date(`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6)}T00:00:00Z`);
    assert.equal(start.toISOString().slice(0,10).replaceAll('-',''), s);
    start.setUTCDate(start.getUTCDate()+1);
    assert.equal(event['DTEND;VALUE=DATE'], start.toISOString().slice(0,10).replaceAll('-',''));
  }
  return events;
}
const api = '/api/holidays';
await check('SPA homepage', async () => {
  const r = await get('/'); assert.match(r.headers.get('content-type') || '', /html/i);
  assert.match(await r.text(), /<html[\s>]/i);
});
await check('National public / extended and lunar dates', async () => {
  const [pub,all] = await Promise.all([json(`${api}?country=CN&year=2027&scope=public`),json(`${api}?country=CN&year=2027&scope=all`)]);
  assert.equal(pub.qualityByCountry.CN.status,'complete');
  assert.equal(all.qualityByCountry.CN.status,'complete');
  assert(pub.holidays.length && pub.holidays.every(r => r.scope === 'public'));
  assert(all.holidays.some(r => r.scope === 'extended'));
  const ids = new Set(all.holidays.map(r => r.id));
  assert(pub.holidays.every(r => ids.has(r.id)));
  for(const date of ['2027-02-06','2027-04-05','2027-06-09','2027-09-15']) assert(pub.holidays.some(r => r.date === date), `missing public date ${date}`);
});
await check('Multi-country batch', async () => {
  const r = await json(`${api}?countries=US,JP,GB&year=2027&scope=public`);
  for (const c of ['US','JP','GB']) { assert.equal(r.qualityByCountry[c].status,'complete'); assert(r.countries[c].length); }
});
await check('QLD full-day regional calendar', async () => {
  const r = await json(`${api}?country=AU&year=2027&scope=public&jurisdiction=AU%2FQLD&regionMode=rule-predicted`);
  assert.equal(r.qualityByCountry.AU.status,'complete');
  assert(r.holidays.some(h=>h.date==='2027-04-26'));
  assert(!r.holidays.some(h=>h.date==='2027-12-24'));
});
await check('Tasmania Easter Sunday', async () => {
  const r = await json(`${api}?country=AU&year=2027&scope=public&jurisdiction=AU%2FTAS&regionMode=rule-predicted`);
  assert.equal(r.qualityByCountry.AU.status,'complete');
  assert(r.holidays.some(h=>h.date==='2027-03-28'));
});
await check('Search', async () => {
  const r = await json(`${api}/search?country=CN&q=Spring%20Festival&year=2027&scope=public`);
  assert(r.results.some(h=>h.countryCode==='CN' && h.date==='2027-02-06'));
});
await check('Country page / sitemap', async () => {
  const [page,map] = await Promise.all([get('/cn/2027-02'),get('/sitemap.xml')]);
  assert.match(await page.text(), /2027-02-06/);
  assert.match(await map.text(), /<urlset[\s>]/);
});
await check('ICS date and UID agreement with API', async () => {
  const [r,feed] = await Promise.all([json(`${api}?country=CN&year=2027&scope=public`),get(`${api}.ics?country=CN&year=2027&years=1&scope=public`)]);
  assert.match(feed.headers.get('content-type') || '', /text\/calendar/i);
  const events = calendar(await feed.text());
  assert.equal(events.length,r.holidays.length);
  const byUid = new Map(events.map(e => [e.UID,e]));
  for(const h of r.holidays) assert.equal(byUid.get(h.icsUid)?.['DTSTART;VALUE=DATE'], h.date.replaceAll('-',''));
});
if (expectH24) await check('H2.4 corrected date and tentative ICS identity', async () => {
  const [r,feed] = await Promise.all([json(`${api}?country=JP&year=2025&scope=all`),get(`${api}.ics?country=JP&year=2025&years=1&scope=all`)]);
  const h = r.holidays.find(row=>row.source==='japanese-calendar' && /Setsubun/.test(row.name));
  assert(h); assert.equal(h.date,'2025-02-02'); assert.equal(h.verification,'rule-predicted');
  assert(h.icsUid.startsWith('20250203-'));
  const event = calendar(await feed.text()).find(e=>e.UID===h.icsUid);
  assert.equal(event?.['DTSTART;VALUE=DATE'],'20250202'); assert.equal(event?.STATUS,'TENTATIVE');
});
if (expectH24) await check('H2.4 Indian cultural festival scope, search and ICS', async () => {
  const [pub,all,search,feed] = await Promise.all([
    json(`${api}?country=IN&year=2027&scope=public`),
    json(`${api}?country=IN&year=2027&scope=all`),
    json(`${api}/search?country=IN&q=Diwali&year=2027&scope=all`),
    get(`${api}.ics?country=IN&year=2027&years=1&scope=all`)
  ]);
  assert.equal(pub.qualityByCountry.IN.status,'complete'); assert.equal(all.qualityByCountry.IN.status,'complete');
  const dates = [['Holi','2027-03-23'],['Diwali','2027-10-29']];
  const events = calendar(await feed.text());
  for (const [name,date] of dates) {
    const row = all.holidays.find(h=>h.source==='traditional-festival-reference' && typeof h.name==='string' && h.name.includes(name));
    assert(row); assert.equal(row.date,date); assert.equal(row.scope,'extended');
    assert(!pub.holidays.some(h=>h.id===row.id));
    const event = events.find(e=>e.UID===row.icsUid);
    assert(event); assert.equal(event['DTSTART;VALUE=DATE'],date.replaceAll('-','')); assert.equal(event.STATUS,'TENTATIVE');
    if (name==='Diwali') assert(search.results.some(h=>h.id===row.id&&h.icsUid===row.icsUid));
  }
});
await check('Invalid year fails closed', async () => {
  const r = await fetch(new URL(`${api}?country=US&year=2036`,base),{signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,400);
});
console.table(results);
const failures = results.filter(r=>r.result==='FAIL');
console.log(`${results.length-failures.length}/${results.length} checks passed; browser UX and production performance still require separate acceptance.`);
if (failures.length) process.exitCode = 1;
