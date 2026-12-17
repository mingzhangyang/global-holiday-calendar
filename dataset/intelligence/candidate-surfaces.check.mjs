// H2.7F surface consistency gate. Run only by candidate-apply.mjs (and the
// acceptance command) through vitest.candidates.config.mjs, never by
// `npm test`. For every event in the scopes a candidate touches, the same
// event must reach every product surface with one ID, UID and date, read
// from a just-built data directory through the real Worker and the real
// browser services:
//   calendar / list   GET /api/holidays (fetchHolidays, the month and list views' source)
//   countdown         getUpcomingHolidayData (UpcomingHolidayWidget's source)
//   search            GET /api/holidays/search and the browser searchHolidays service
//   share             buildHolidayShareUrl -> resolveSharedHoliday
//   ICS               GET /api/holidays.ics feed and the single-event export
// No product code is changed or mocked; only the static ASSETS binding is
// served from the candidate's data directory.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../../worker/index.js';
import { fetchHolidays, getUpcomingHolidayData, searchHolidays } from '../../src/services/holidayApi.ts';
import { buildHolidayShareUrl, resolveSharedHoliday, generateIcsContent, buildHolidayUid } from '../../src/utils/calendarExport.ts';

const spec = JSON.parse(readFileSync(process.env.H27F_SURFACE_SPEC, 'utf8'));
const ctx = { waitUntil: () => {} };
const env = { ASSETS: { fetch: async request => {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/data/')) return new Response('Not found', { status: 404 });
  try { return new Response(readFileSync(join(spec.dataDir, path.slice('/data/'.length))), { headers: { 'Content-Type': 'application/json' } }); }
  catch { return new Response('Not found', { status: 404 }); }
} } };
const ORIGIN = 'https://holidays.example.test';
globalThis.fetch = async (input, init) => worker.fetch(new Request(new URL(String(input), ORIGIN), init), env, ctx);
const unfold = text => text.replace(/\r\n[ \t]/g, '');
const get = async (path, params) => {
  const response = await worker.fetch(new Request(`${ORIGIN}${path}?${new URLSearchParams(params)}`), env, ctx);
  assert.equal(response.status, 200, `${path} ${new URLSearchParams(params)} answered ${response.status}`);
  return response;
};
// Local noon of the event day in the host timezone: the countdown counts from "today" inclusive.
const localDay = date => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d, 12); };

assert.ok(Array.isArray(spec.events) && spec.events.length > 0, 'surface spec lists no events');
for (const e of spec.events) {
  const regional = e.path !== e.country;
  const selections = regional
    ? [...(e.defaultForPath ? [{ label: 'default basis', params: { jurisdiction: e.path, regionMode: 'rule-predicted' }, basis: null }] : []),
      { label: 'explicit basis', params: { jurisdiction: e.path, regionMode: 'rule-predicted', calendarBasis: e.basis }, basis: e.basis }]
    : [{ label: 'country default', params: {}, basis: null }];
  for (const sel of selections) {
    test(`${e.scopeId} ${e.key ?? e.eventId} ${e.date} (${sel.label}) is one event on every surface`, async () => {
      const base = { country: e.country, year: String(e.year), ...sel.params };
      // Calendar and list: the Worker API.
      const api = await (await get('/api/holidays', base)).json();
      const row = api.holidays.find(r => r.id === e.eventId);
      assert.ok(row, 'event missing from /api/holidays');
      assert.deepEqual([row.icsUid, row.date], [e.icsUid, e.date]);
      assert.equal(api.holidays.filter(r => r.icsUid === e.icsUid).length, 1, 'UID appears twice');
      if (regional) assert.equal(row.officialEvidence?.basis, e.basis, 'row bound to another basis');
      // Calendar and list: the browser service that feeds both views.
      const browser = await fetchHolidays({ year: e.year, countries: [e.country], scope: 'public',
        jurisdiction: regional ? e.path : null, calendarBasis: sel.basis });
      const listed = (browser.byCountry[e.country] ?? []).find(r => r.id === e.eventId);
      assert.ok(listed, 'event missing from the browser calendar/list data');
      assert.deepEqual([listed.icsUid, listed.date, listed.name], [e.icsUid, e.date, row.name]);
      // Countdown: the upcoming-holiday service on the event day.
      const upcoming = await getUpcomingHolidayData({ fromDate: localDay(e.date), countries: [e.country], scope: 'public',
        jurisdiction: regional ? e.path : null, calendarBasis: sel.basis, limit: 40 });
      const next = upcoming.holidays.find(r => r.id === e.eventId);
      assert.ok(next, 'event missing from the countdown');
      assert.deepEqual([next.icsUid, next.date], [e.icsUid, e.date]);
      // Search: Worker endpoint with the same selection, and the browser service for country rows.
      const found = await (await get('/api/holidays/search', { ...base, q: row.name })).json();
      const hit = found.results.find(r => r.id === e.eventId);
      assert.ok(hit, 'event missing from search');
      assert.deepEqual([hit.icsUid, hit.date], [e.icsUid, e.date]);
      if (!regional) {
        const results = (await searchHolidays(row.name, { year: e.year, scope: 'public' })).results;
        assert.ok(results.some(r => r.id === e.eventId && r.icsUid === e.icsUid && r.date === e.date), 'event missing from browser search');
      }
      // Share: the canonical link reopens exactly this event.
      const link = new URL(buildHolidayShareUrl(listed, `${ORIGIN}/`));
      assert.equal(link.searchParams.get('date'), e.date);
      const shared = resolveSharedHoliday(browser.byCountry[e.country], { id: link.searchParams.get('holidayId'), name: link.searchParams.get('holiday'),
        date: link.searchParams.get('date'), jurisdiction: link.searchParams.get('jurisdiction'), basis: link.searchParams.get('calendarBasis') });
      assert.ok(shared, 'share link does not resolve');
      assert.deepEqual([shared.id, shared.icsUid, shared.date], [e.eventId, e.icsUid, e.date]);
      // ICS: subscription feed and single-event export carry the same UID and date.
      if (e.multiBasis && !sel.basis) {
        // A path with several reviewed bases has no implicit subscription: the
        // feed demands an explicit basis (checked in the explicit selection).
        const refused = await worker.fetch(new Request(`${ORIGIN}/api/holidays.ics?${new URLSearchParams({ ...base, years: '1' })}`), env, ctx);
        assert.equal(refused.status, 400);
        return;
      }
      const feed = unfold(await (await get('/api/holidays.ics', { ...base, years: '1' })).text());
      const event = feed.split('BEGIN:VEVENT').find(block => block.includes(`\r\nUID:${e.icsUid}\r\n`));
      assert.ok(event, 'UID missing from the ICS feed');
      assert.ok(event.includes(`DTSTART;VALUE=DATE:${e.date.replaceAll('-', '')}`), 'ICS feed date differs');
      assert.equal(feed.split(`\r\nUID:${e.icsUid}\r\n`).length, 2, 'UID repeated in the ICS feed');
      assert.equal(buildHolidayUid(listed), e.icsUid);
      const single = unfold(generateIcsContent(listed));
      assert.ok(single.includes(`UID:${e.icsUid}`) && single.includes(e.date.replaceAll('-', '')), 'single-event ICS export differs');
    });
  }
}
