import { describe, it, expect, vi } from 'vitest';
// Synthetic raw-data fixture suite; real official registry is tested separately.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'synthetic-fixtures', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

import { handleCountryMonthPage, handleSitemap, matchCountryMonthPath } from './pages.js';
import { handleIcsFeed } from './ics.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

const DE_2026 = shard('DE', 2026, [
  holiday('2026-01-01', "New Year's Day", { localName: 'Neujahr' }),
  holiday('2026-02-01', 'Later Holiday')
], 'Germany');

describe('country/month page routing', () => {
  it('matches the indexable path shape', () => {
    expect(matchCountryMonthPath('/us/2026-01')).toEqual({ code: 'US', year: 2026, month: 1 });
    expect(matchCountryMonthPath('/JP/2026-12/')).toEqual({ code: 'JP', year: 2026, month: 12 });
  });

  it('ignores paths that are not a country and month', () => {
    expect(matchCountryMonthPath('/')).toBeNull();
    expect(matchCountryMonthPath('/usa/2026-01')).toBeNull();
    expect(matchCountryMonthPath('/us/2026-13')).toBeNull();
    expect(matchCountryMonthPath('/us/1999-01')).toBeNull();
    expect(matchCountryMonthPath('/api/holidays')).toBeNull();
  });
});

describe('rendered country/month page', () => {
  it('serves indexable HTML for the requested month only', async () => {
    const match = matchCountryMonthPath('/de/2026-01');
    const response = await handleCountryMonthPage(
      match,
      new Request('https://example.com/de/2026-01'),
      datasetEnv([DE_2026])
    );
    const html = await response.text();

    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(html).toContain("New Year's Day");
    expect(html).not.toContain('Later Holiday');
    expect(html).toContain('<link rel="canonical" href="https://holidays.orangely.xyz/de/2026-01">');
    expect(html).toContain('"@type":"WebPage"');
    expect(html).not.toContain('"@type":"Event"');
    expect(html).toContain('/de/2025-12');
    expect(html).toContain('/de/2026-02');
  });

  it('redirects a non-canonical spelling', async () => {
    const match = matchCountryMonthPath('/DE/2026-01');
    const response = await handleCountryMonthPage(
      match,
      new Request('https://example.com/DE/2026-01'),
      datasetEnv([DE_2026])
    );

    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('https://example.com/de/2026-01');
  });

  it('escapes dataset text instead of injecting it', async () => {
    const env = datasetEnv([shard('DE', 2026, [holiday('2026-01-05', '<script>alert(1)</script>', { localName: '<script>x</script>' })])]);

    const response = await handleCountryMonthPage(
      matchCountryMonthPath('/de/2026-01'),
      new Request('https://example.com/de/2026-01'),
      env
    );
    const html = await response.text();

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

describe('sitemap', () => {
  it('lists the home page and country/month pages', () => {
    const response = handleSitemap(new Date('2026-12-12T00:00:00Z'));
    return response.text().then(xml => {
      expect(response.headers.get('Content-Type')).toContain('application/xml');
      expect(xml).toContain('<loc>https://holidays.orangely.xyz/</loc>');
      expect(xml).toMatch(/<loc>https:\/\/holidays\.orangely\.xyz\/us\/\d{4}-\d{2}<\/loc>/);
      expect((xml.match(/<url>/g) || []).length).toBeGreaterThan(100);
    });
  });
});

describe('ICS feed', () => {
  it('serves a subscribable calendar', async () => {
    const response = await handleIcsFeed(
      new Request('https://example.com/api/holidays.ics?country=DE&year=2026&years=1'),
      datasetEnv([DE_2026])
    );
    const body = await response.text();

    expect(response.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toContain('holidays-de.ics');
    expect(body).toContain('BEGIN:VCALENDAR');
    expect(body).toContain('SUMMARY:New Year\'s Day (Neujahr)');
    expect(body).toContain('DTSTART;VALUE=DATE:20260101');
    expect(body.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(body).toContain("UID:20260101-New%20Year's%20Day-DE@global-holiday-calendar");
    // RFC 5545 requires CRLF line endings.
    expect(body).toContain('\r\n');
  });

  it('includes extended observances only for scope=all', async () => {
    const env = datasetEnv([shard('DE', 2026, [
      holiday('2026-01-01', "New Year's Day"),
      holiday('2026-02-14', "Valentine's Day", { type: 'observance' })
    ])]);
    const read = async scope => (await handleIcsFeed(new Request(`https://example.com/api/holidays.ics?country=DE&year=2026&years=1&scope=${scope}`), env)).text();

    expect(await read('public')).not.toContain("Valentine's Day");
    expect(await read('all')).toContain("Valentine's Day");
  });

  it('rejects a request without a usable country', async () => {
    const response = await handleIcsFeed(
      new Request('https://example.com/api/holidays.ics?country=zzz1'),
      datasetEnv([DE_2026])
    );

    expect(response.status).toBe(400);
  });
});
