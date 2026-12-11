import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { classifyQuality, handleHolidays } from './holidays.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { handleCountryMonthPage } from './pages.js';
import { TEST_CONTEXT, stubEmptyCache } from './test-helpers.js';

const origin = 'https://example.com';
const env = { CALENDARIFIC_API_KEY: 'test-only' };
const publicHoliday = { date: '2026-01-01', name: 'New Year', localName: 'New Year', types: ['Public'] };
const request = path => new Request(origin + path);

beforeEach(stubEmptyCache);
afterEach(() => vi.unstubAllGlobals());

function upstream(nager, calendarific) {
  const mock = vi.fn(async url => String(url).includes('date.nager.at') ? nager() : calendarific());
  vi.stubGlobal('fetch', mock);
  return mock;
}
const nagerOk = () => Response.json([publicHoliday]);
const nagerMissing = () => new Response(null, { status: 204 });
const broken = () => new Response('down', { status: 503 });
const secondaryOk = () => Response.json({ response: { holidays: [{ name: 'Holiday', date: { iso: '2026-01-01' }, primary_type: 'National holiday' }] } });

describe('H1 data quality', () => {
  it('distinguishes complete, partial, unsupported and unavailable', () => {
    expect(classifyQuality({ nager: 'ok', calendarific: 'disabled' }, false)).toBe('complete');
    expect(classifyQuality({ nager: 'ok', calendarific: 'unavailable' }, false)).toBe('partial');
    expect(classifyQuality({ nager: 'unsupported', calendarific: 'disabled' }, false)).toBe('unsupported');
    expect(classifyQuality({ nager: 'unsupported', calendarific: 'ok' }, true)).toBe('complete');
    expect(classifyQuality({ nager: 'unsupported', calendarific: 'ok' }, false)).toBe('partial');
    expect(classifyQuality({ nager: 'unavailable', calendarific: 'ok' }, true)).toBe('partial');
    expect(classifyQuality({ nager: 'unavailable', calendarific: 'unavailable' }, false)).toBe('unavailable');
  });

  it('retains primary data but never caches incomplete results', async () => {
    const mock = upstream(nagerOk, broken);
    for (let i = 0; i < 2; i++) {
      const response = await handleHolidays(request('/api/holidays?year=2026&countries=US'), env, TEST_CONTEXT);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const body = await response.json();
      expect(body.countries.US).toHaveLength(1);
      expect(body.qualityByCountry.US.status).toBe('partial');
    }
    expect(mock).toHaveBeenCalledTimes(4);
    expect(caches.default.put).not.toHaveBeenCalled();
  });

  it('allows secondary statutory coverage when Nager does not cover a country', async () => {
    upstream(nagerMissing, secondaryOk);
    const response = await handleHolidays(request('/api/holidays?year=2026&country=IN'), env, TEST_CONTEXT);
    const body = await response.json();
    expect(body.qualityByCountry.IN.status).toBe('complete');
    expect(body.holidays).toHaveLength(1);
  });

  it('does not mistake malformed 200 responses for empty holiday data', async () => {
    upstream(() => Response.json({ error: 'bad shape' }), broken);
    const response = await handleHolidays(request('/api/holidays?year=2026&country=US'), {}, TEST_CONTEXT);
    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(caches.default.put).not.toHaveBeenCalled();
  });

  it.each([undefined, [], 'Public', {}, ['Unknown'], ['Public', {}]].map(types => ({ types })))(
    'rejects Nager records with invalid classification $types', async ({ types }) => {
      upstream(() => Response.json([{ ...publicHoliday, types }]), broken);
      const response = await handleHolidays(request('/api/holidays?year=2026&country=US'), {}, TEST_CONTEXT);
      expect(response.status).toBe(502);
      expect((await response.json()).qualityByCountry.US.status).toBe('unavailable');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(caches.default.put).not.toHaveBeenCalled();
    }
  );

  it.each([{}, { type: [] }, { type: ['Unknown'] }, { type: [{}] }, { primary_type: 'Unknown' }])(
    'downgrades malformed Calendarific classification %j without discarding Nager', async fields => {
      upstream(nagerOk, () => Response.json({ response: { holidays: [
        { name: 'Unverified', date: { iso: '2026-01-02' }, ...fields }
      ] } }));
      const response = await handleHolidays(request('/api/holidays?year=2026&country=US&scope=all'), env, TEST_CONTEXT);
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body.qualityByCountry.US.status).toBe('partial');
      expect(body.holidays.map(holiday => holiday.name)).toContain('New Year');
      expect(body.holidays.map(holiday => holiday.name)).not.toContain('Unverified');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(caches.default.put).not.toHaveBeenCalled();
    }
  );

  it('accepts genuine empty provider arrays as complete', async () => {
    upstream(() => Response.json([]), () => Response.json({ response: { holidays: [] } }));
    const response = await handleHolidays(request('/api/holidays?year=2026&country=US'), env, TEST_CONTEXT);
    const body = await response.json();
    expect(body.qualityByCountry.US.status).toBe('complete');
    expect(body.holidays).toEqual([]);
    expect(caches.default.put).toHaveBeenCalled();
  });

  it('accepts recognized Calendarific type arrays without primary_type', async () => {
    upstream(nagerMissing, () => Response.json({ response: { holidays: [
      { name: 'Holiday', date: { iso: '2026-01-01' }, type: ['National holiday', 'Christian'] }
    ] } }));
    const response = await handleHolidays(request('/api/holidays?year=2026&country=IN'), env, TEST_CONTEXT);
    const body = await response.json();
    expect(body.qualityByCountry.IN.status).toBe('complete');
    expect(body.holidays).toHaveLength(1);
  });

  it('makes degraded search results explicit and non-cacheable', async () => {
    upstream(nagerOk, broken);
    const response = await handleHolidaySearch(request('/api/holidays/search?year=2026&countries=US&q=New'), env, TEST_CONTEXT);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.json();
    expect(body.results).toHaveLength(1);
    expect(body.qualityByCountry.US.status).toBe('partial');
    expect(caches.default.put).not.toHaveBeenCalled();
  });

  it('rejects a degraded subscription and SEO page', async () => {
    upstream(nagerOk, broken);
    const responses = await Promise.all([
      handleIcsFeed(request('/api/holidays.ics?year=2026&years=1&country=US'), env, TEST_CONTEXT),
      handleCountryMonthPage({ code: 'US', year: 2026, month: 1 }, request('/us/2026-01'), env, TEST_CONTEXT)
    ]);
    for (const response of responses) {
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.text()).not.toContain('BEGIN:VCALENDAR');
    }
  });
});
