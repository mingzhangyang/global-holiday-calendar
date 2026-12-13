import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import worker from './index.js';
import { getCountryHolidayData } from './holidays.js';
import { matchCountryYearPath } from './annual-pages.js';
import { handleSitemap, SITE_ORIGIN } from './pages.js';
import { annualDiscoveryPaths, injectAnnualDiscovery } from '../shared/seo-annual.js';

// Keep routing and rendering real; synthetic data isolates the SEO contract
// from the real-date/official-publication gates already covered by H2.
vi.mock('./holidays.js', async importOriginal => ({
  ...await importOriginal(), getCountryHolidayData: vi.fn()
}));

const env = { ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) } };
const call = (path, method = 'GET') => worker.fetch(new Request(new URL(path, SITE_ORIGIN), { method }), env, {});
const row = (date, name, extra = {}) => ({
  id: `${date}-${name}`, date, name, localName: name, scope: 'public',
  type: 'public', legalNature: 'statutory', global: true, ...extra
});
const data = (holidays, officialScope, jurisdictionInventory) => ({
  holidays, jurisdictionInventory, quality: { status: 'complete', ...(officialScope ? { officialScope } : {}) }
});
function setup(fn) {
  getCountryHolidayData.mockReset();
  getCountryHolidayData.mockImplementation(fn);
}
function bankData(path, date) {
  const basis = 'regional-bank';
  const officialEvidence = { path, basis, status: 'official-confirmed', scopeNote: 'Regional bank dates only.',
    references: [{ authority: 'UK Government', url: 'https://www.gov.uk/bank-holidays' }] };
  return data([row(date, `${path} holiday`, { jurisdiction: path, scope: 'extended', legalNature: 'bank', global: false,
    verification: 'official-confirmed', officialEvidence })], { path, basis });
}
const dates = { 'GB/ENG': '2027-01-01', 'GB/WLS': '2027-03-26', 'GB/SCT': '2027-01-04', 'GB/NIR': '2027-07-12' };
const jsonLd = html => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);

test('annual route is limited to five countries and the supported year range', async () => {
  for (const code of ['US', 'GB', 'FR', 'JP', 'CN']) {
    assert.deepEqual(matchCountryYearPath(`/${code}/2027/`), { code, year: 2027 });
  }
  for (const path of ['/de/2027', '/zz/2027', '/us/2014', '/us/2036', '/us/27', '/us/2027-01', '/fr/us/2027']) {
    assert.equal(matchCountryYearPath(path), null, path);
  }
  setup(() => { throw new Error('No dataset read expected'); });
  for (const path of ['/de/2027', '/zz/2027', '/us/2014', '/us/2036', '/us/27', '/fr/us/2027']) {
    assert.equal((await call(path)).status, 404, path);
  }
  assert.equal(getCountryHolidayData.mock.calls.length, 0);
});

test('annual redirects normalize host, case, slash and ignored parameters in one hop', async () => {
  setup(() => { throw new Error('No dataset read expected'); });
  for (const path of ['/US/2027/?lang=fr', 'https://holiday.orangely.xyz/US/2027/?region=US-CA', 'http://holidays.orangely.xyz/us/2027']) {
    const response = await call(path);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('Location'), `${SITE_ORIGIN}/us/2027`);
  }
  const write = await call('/us/2027', 'POST');
  assert.equal(write.status, 405);
  assert.equal(write.headers.get('Allow'), 'GET, HEAD');
  assert.equal(getCountryHolidayData.mock.calls.length, 0);
});

test('four national pilot calendars show chronological projected rows, canonical metadata and all months', async () => {
  setup((year, code) => data([
    row(`${year}-12-25`, `${code} December`),
    row(`${year}-01-01`, `${code} January`),
    row(`${year}-02-03`, 'Extended only', { scope: 'extended' })
  ]));
  for (const code of ['US', 'FR', 'JP', 'CN']) {
    const path = `/${code.toLowerCase()}/2027`;
    const response = await call(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /text\/html/);
    const html = await response.text();
    assert.ok(html.indexOf(`${code} January`) < html.indexOf(`${code} December`));
    assert.match(html, /<time datetime="2027-12-25">/);
    assert.doesNotMatch(html, /Extended only/);
    assert.match(html, /Rule-based calendar dates, not an official guarantee/);
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_ORIGIN}${path}">`));
    assert.ok(html.includes(`<meta property="og:url" content="${SITE_ORIGIN}${path}">`));
    assert.match(html, /<meta name="robots" content="index, follow">/);
    assert.equal(jsonLd(html).url, SITE_ORIGIN + path);
    assert.equal(jsonLd(html)['@type'], 'WebPage');
    for (let month = 1; month <= 12; month++) assert.ok(html.includes(`href="${path}-${String(month).padStart(2, '0')}"`));
    assert.ok(html.includes(`href="/?countries=${code}&amp;month=2027-01&amp;category=public"`));
    assert.match(html, /href="\/">Global Holiday Calendar/);
    assert.match(html, /href="\/[a-z]{2}\/2026"/);
    assert.match(html, /href="\/[a-z]{2}\/2028"/);
    if (code === 'CN') assert.match(html, /not the full annual rest blocks or adjusted working days/);
  }
  assert.equal(getCountryHolidayData.mock.calls.length, 4);
});

test('reviewed US federal observed rows retain exact scope and safe source references', async () => {
  const evidence = { path: 'US', basis: 'federal-observed', status: 'official-confirmed', scopeNote: 'Federal observed workdays; not state law.',
    references: [{ authority: 'OPM <official>', url: 'https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/' },
      { authority: 'Invalid', url: 'javascript:alert(1)' }] };
  setup(() => data([
    row('2027-12-24', 'Christmas Day (observed)', { officialEvidence: evidence }),
    row('2027-12-31', '<script>test</script>', { officialEvidence: evidence }),
    row('2027-12-25', 'Nominal only', { scope: 'extended' })
  ], { path: 'US', basis: 'federal-observed' }));
  const response = await call('/us/2027');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /United States \(US\) federal observed holidays 2027/);
  assert.match(html, /Reviewed official scope/);
  assert.match(html, /Federal observed workdays; not state law/);
  assert.match(html, /OPM &lt;official&gt;/);
  assert.equal((html.match(/href="https:\/\/www\.opm\.gov\//g) || []).length, 1);
  assert.doesNotMatch(html, /javascript:alert|<script>test<\/script>|Nominal only/);
  assert.match(html, /&lt;script&gt;test&lt;\/script&gt;/);
});

test('reviewed UK year uses four exact regional bank projections, not a national fallback', async () => {
  setup((year, code, _env, options) => {
    assert.equal(year, 2027);
    assert.equal(code, 'GB');
    assert.equal(options.scope, 'public');
    return bankData(options.jurisdiction, dates[options.jurisdiction]);
  });
  const response = await call('/gb/2027');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /United Kingdom \(UK\) bank holidays 2027/);
  for (const [name, path] of [['England', 'GB/ENG'], ['Wales', 'GB/WLS'], ['Scotland', 'GB/SCT'], ['Northern Ireland', 'GB/NIR']]) {
    assert.ok(html.includes(`<h2>${name}</h2>`));
    assert.ok(html.includes(`${path} holiday`));
    assert.ok(html.includes(`jurisdiction=${encodeURIComponent(path)}&amp;regionMode=rule-predicted`));
  }
  assert.equal((html.match(/Regional bank holiday<\/span>/g) || []).length, 4);
  assert.match(html, /Bank holidays differ by region/);
  assert.match(html, /Country-level monthly calendars/);
  assert.equal(getCountryHolidayData.mock.calls.length, 4);
  assert.deepEqual(new Set(getCountryHolidayData.mock.calls.map(call => call[3].jurisdiction)), new Set(Object.keys(dates)));
});

test('partial, missing or mismatched reviewed UK scopes fail closed instead of publishing a national list', async () => {
  for (const bad of [
    () => ({ quality: { status: 'unavailable' }, holidays: [] }),
    () => bankData('GB/ENG', '2027-01-01'),
    () => data([row('2027-07-12', 'Unreviewed')], { path: 'GB/NIR', basis: 'regional-bank' }),
    () => {
      const wrong = bankData('GB/NIR', '2027-07-12');
      wrong.holidays[0].officialEvidence.basis = 'regional-statutory';
      return wrong;
    }
  ]) {
    setup((year, code, _env, options) => options.jurisdiction === 'GB/NIR' ? bad() : bankData(options.jurisdiction, dates[options.jurisdiction]));
    const response = await call('/gb/2027');
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Retry-After'), '3600');
    assert.doesNotMatch(await response.text(), /England|bank holidays 2027/);
  }
});

test('a UK year without all four reviewed scopes is explicitly country-default', async () => {
  // 2023 has only the reviewed England scope in the pinned registry.
  setup((year, code, _env, options) => {
    assert.equal(options, undefined);
    return data([row(`${year}-01-01`, 'Country-default date')], undefined, ['GB', 'GB/ENG']);
  });
  const response = await call('/gb/2023');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /country-default calendar, not a complete bank holiday schedule/);
  assert.doesNotMatch(html, /United Kingdom \(UK\) bank holidays 2023/);
  assert.match(html, /England calendar/);
  assert.doesNotMatch(html, /Scotland calendar<\/a>/);
  assert.equal(getCountryHolidayData.mock.calls.length, 1);
});

test('missing or empty annual data returns a retryable 503; HEAD preserves success headers', async () => {
  for (const broken of [{ quality: { status: 'unavailable' }, holidays: [] }, data([]), data([row('2027-01-01', 'Extended', { scope: 'extended' })])]) {
    setup(() => broken);
    const response = await call('/fr/2027');
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Retry-After'), '3600');
  }
  setup(() => data([row('2027-01-01', 'New Year')]));
  const head = await call('/fr/2027', 'HEAD');
  assert.equal(head.status, 200);
  assert.match(head.headers.get('Content-Type'), /text\/html/);
  assert.equal(await head.text(), '');
});

test('annual year links are bounded and pilot month pages link back to their annual calendar', async () => {
  setup((year) => data([row(`${year}-01-01`, 'New Year')]));
  const earliest = await (await call('/jp/2015')).text();
  assert.doesNotMatch(earliest, /href="\/jp\/2014"/);
  assert.match(earliest, /href="\/jp\/2016"/);
  const latest = await (await call('/jp/2035')).text();
  assert.doesNotMatch(latest, /href="\/jp\/2036"/);
  assert.match(latest, /href="\/jp\/2034"/);
  const month = await (await call('/jp/2027-01')).text();
  assert.match(month, /href="\/jp\/2027">2027 annual holiday calendar/);
  const other = await (await call('/de/2027-01')).text();
  assert.doesNotMatch(other, /href="\/de\/2027"/);
});

test('homepage discovery and sitemap use identical bounded current/next-year paths', async () => {
  const template = '<!doctype html><html><head></head><body><div id="root"></div></body></html>';
  for (const [date, count] of [['2026-12-31T23:59:59Z', 10], ['2027-01-01T00:00:00Z', 10], ['2035-12-31T00:00:00Z', 5], ['2036-01-01T00:00:00Z', 0]]) {
    const today = new Date(date);
    const paths = annualDiscoveryPaths(today).map(link => link.path);
    const html = injectAnnualDiscovery(template, today);
    const xml = await handleSitemap(today).text();
    const anchors = [...html.matchAll(/href="(\/[a-z]{2}\/\d{4})"/g)].map(match => match[1]);
    const annualUrls = [...xml.matchAll(/<loc>https:\/\/holidays\.orangely\.xyz(\/[a-z]{2}\/\d{4})<\/loc>/g)].map(match => match[1]);
    assert.equal(paths.length, count);
    assert.deepEqual(anchors, paths);
    assert.deepEqual(annualUrls, paths);
    assert.equal(new Set(paths).size, count);
    assert.ok(paths.every(path => matchCountryYearPath(path)));
    if (count) {
      assert.match(html, /lang="en" aria-label="Annual holiday calendars \(English\)"/);
      assert.match(html, /<\/div><nav|<\/div>\s*<nav/);
      assert.doesNotMatch(html, /<script|<noscript/);
    } else assert.equal(html, template);
  }
});
