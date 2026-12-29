import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import worker from './index.js';
import { handleSitemap, matchCountryMonthPath, SITE_ORIGIN } from './pages.js';
import { POPULAR_COUNTRY_CODES } from './countries.js';
import { matchCountryYearPath } from './annual-pages.js';
import { DIRECTORY_PATH, localizedAnnualDiscovery } from '../shared/seo-locales.js';
import { annualDiscoveryPaths } from '../shared/seo-annual.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

// The SSR contract is tested with synthetic dataset rows, not legal-date claims.
vi.mock('../dataset/config/official-publication.json', () => ({ default: { revision: 'seo-fixture', scopes: [], sources: {} } }));
vi.mock('../dataset/config/rule-projections.json', () => ({ default: { scopes: [], defaultScopes: {}, sources: {} } }));

const ROOT_HTML = '<!doctype html><html><head><link rel="canonical" href="https://holidays.orangely.xyz/"></head><body>Calendar app</body></html>';
const call = (path, env = {}, method = 'GET') => worker.fetch(new Request(new URL(path, SITE_ORIGIN), { method }), env, {});
const fixture = () => datasetEnv([
  shard('DE', 2026, [holiday('2026-01-01', 'New Year'), holiday('2026-02-01', 'February only')], 'Germany'),
  // Keep boundary months empty without violating the annual shard contract.
  shard('DE', 2015, [holiday('2015-02-01', 'February only')], 'Germany'),
  shard('DE', 2035, [holiday('2035-11-01', 'November only')], 'Germany')
]);
const staticEnv = () => ({ ASSETS: { fetch: async request => {
  const path = new URL(request.url).pathname;
  if (path === '/') return new Response(ROOT_HTML, { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=0' } });
  if (path === '/assets/entry.js') return new Response('export {};', { headers: { 'Content-Type': 'text/javascript' } });
  return new Response('Not found', { status: 404 });
} } });

function urls(xml) {
  return Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), match => match[1]);
}

function jsonLd(html) {
  return JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
}

test('bare homepage is indexable; share and personalized entries are noindex before JS', async () => {
  const env = staticEnv();
  const home = await call('/', env);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('X-Robots-Tag'), null);
  assert.equal(await home.text(), ROOT_HTML);
  for (const query of ['?lang=fr', '?countries=US,GB&month=2027-01&view=list', '?region=US-CA', '?holiday=New%20Year&date=2027-01-01', '?month=9999-13', '?utm_source=search']) {
    const state = await call('/' + query, env);
    assert.equal(state.status, 200);
    assert.equal(state.headers.get('X-Robots-Tag'), 'noindex, follow');
    assert.equal(state.headers.get('Cache-Control'), 'no-store');
    assert.equal(await state.text(), ROOT_HTML);
  }
  const again = await call('/', env);
  assert.equal(again.headers.get('X-Robots-Tag'), null);
});

test('invalid month paths, unsupported countries and missing assets stay HTTP 404', async () => {
  const env = staticEnv();
  for (const path of ['/us/2027-00', '/us/2027-13', '/us/2027-1', '/us/2014-12', '/us/2036-01', '/zz/2027-01', '/usa/2027-01', '/fr/us/2027-01', '/unknown', '/assets/missing.js']) {
    const response = await call(path, env);
    assert.equal(response.status, 404, path);
    assert.doesNotMatch(await response.text(), /Calendar app/);
  }
  assert.equal((await call('/assets/entry.js', env)).status, 200);
});

test('known alternate host redirects in one hop and preserves interactive share parameters', async () => {
  const cases = [
    ['https://holiday.orangely.xyz/', SITE_ORIGIN + '/'],
    ['https://holiday.orangely.xyz/?lang=ja&countries=JP&month=2027-01', SITE_ORIGIN + '/?lang=ja&countries=JP&month=2027-01'],
    ['https://holiday.orangely.xyz/DE/2026-01/?lang=fr', SITE_ORIGIN + '/de/2026-01'],
    ['https://holiday.orangely.xyz/index.html?lang=de', SITE_ORIGIN + '/?lang=de'],
    ['https://holiday.orangely.xyz/sitemap.xml?x=1', SITE_ORIGIN + '/sitemap.xml'],
    ['https://holiday.orangely.xyz/robots.txt', SITE_ORIGIN + '/robots.txt'],
    ['https://holiday.orangely.xyz//other.example/path', SITE_ORIGIN + '//other.example/path'],
    ['http://holidays.orangely.xyz/DE/2026-01/', SITE_ORIGIN + '/de/2026-01']
  ];
  for (const [input, target] of cases) {
    // No asset or holiday lookup is needed before redirecting a document.
    const response = await call(input);
    assert.equal(response.status, 301, input);
    assert.equal(response.headers.get('Location'), target, input);
  }
});

test('canonical host normalizes ignored SSR queries and index.html without changing app state URLs', async () => {
  for (const [path, target] of [['/DE/2026-01/', '/de/2026-01'], ['/de/2026-01?lang=ja&region=DE-BE', '/de/2026-01'], ['/index.html?lang=fr', '/?lang=fr'], ['/sitemap.xml?x=1', '/sitemap.xml']]) {
    const response = await call(path);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('Location'), SITE_ORIGIN + target);
  }
});

test('SSR month metadata and JSON-LD describe the same readable English calendar', async () => {
  const response = await call('/de/2026-01', fixture());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /text\/html/);
  const html = await response.text();
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<h1>[^<]*Germany[^<]*January 2026<\/h1>/);
  assert.match(html, /<time datetime="2026-01-01">/);
  assert.match(html, /New Year/);
  assert.doesNotMatch(html, /February only/);
  const canonical = SITE_ORIGIN + '/de/2026-01';
  assert.ok(html.includes(`<link rel="canonical" href="${canonical}">`));
  assert.ok(html.includes(`<meta property="og:url" content="${canonical}">`));
  assert.match(html, /<meta name="twitter:card" content="summary">/);
  assert.match(html, /<meta name="robots" content="index, follow">/);
  assert.doesNotMatch(html, /hreflang=/);
  assert.match(html, /href="\/\?countries=DE&amp;month=2026-01&amp;category=public"/);
  assert.match(html, /href="\/">Global Holiday Calendar<\/a>/);
  const schema = jsonLd(html);
  assert.equal(schema['@type'], 'WebPage');
  assert.equal(schema.url, canonical);
  assert.equal(schema.inLanguage, 'en');
  assert.match(schema.description, /New Year/);
  assert.doesNotMatch(JSON.stringify(schema), /EventScheduled|OfflineEventAttendanceMode|"@type":"Event"/);
});

test('complete empty months are informative 200; unavailable covered data is retryable 503', async () => {
  const empty = await call('/de/2015-01', fixture());
  assert.equal(empty.status, 200);
  assert.match(await empty.text(), /No country-level public holidays/);
  const invalidYear = await call('/de/2015-01', datasetEnv([shard('DE', 2015, [], 'Germany')]));
  assert.equal(invalidYear.status, 503);
  assert.equal(invalidYear.headers.get('Cache-Control'), 'no-store');
  assert.ok(invalidYear.headers.get('Retry-After'));
  assert.doesNotMatch(await invalidYear.text(), /No country-level public holidays/);
  const down = await call('/de/2026-01', datasetEnv([], { failing: ['DE/2026'] }));
  assert.equal(down.status, 503);
  assert.equal(down.headers.get('Cache-Control'), 'no-store');
  assert.ok(down.headers.get('Retry-After'));
  assert.doesNotMatch(await down.text(), /No country-level public holidays/);
});

test('SSR navigation never links outside dataset coverage', async () => {
  const earliestResponse = await call('/de/2015-01', fixture());
  assert.equal(earliestResponse.status, 200);
  const earliest = await earliestResponse.text();
  assert.doesNotMatch(earliest, /href="\/de\/2014-12"/);
  assert.match(earliest, /href="\/de\/2015-02"/);
  const latestResponse = await call('/de/2035-12', fixture());
  assert.equal(latestResponse.status, 200);
  const latest = await latestResponse.text();
  assert.doesNotMatch(latest, /href="\/de\/2036-01"/);
  assert.match(latest, /href="\/de\/2035-11"/);
});

test('sitemap is stable within a month, bounded, unique, canonical and next-year aware', async () => {
  const first = await handleSitemap(new Date('2026-12-01T00:00:00Z')).text();
  const later = await handleSitemap(new Date('2026-12-31T23:59:59Z')).text();
  assert.equal(first, later);
  assert.doesNotMatch(first, /<lastmod>|<changefreq>|<priority>/);
  const list = urls(first);
  const annual = annualDiscoveryPaths(new Date('2026-12-01T00:00:00Z'));
  assert.equal(list.length, 2 + POPULAR_COUNTRY_CODES.length * 25 + annual.length + localizedAnnualDiscovery(annual).length);
  assert.equal(new Set(list).size, list.length);
  assert.ok(list.includes(SITE_ORIGIN + '/us/2027-12'));
  for (const loc of list) {
    const url = new URL(loc);
    assert.equal(url.origin, SITE_ORIGIN);
    assert.equal(url.search, '');
    if (url.pathname !== '/' && url.pathname !== DIRECTORY_PATH) assert.ok(matchCountryMonthPath(url.pathname) || matchCountryYearPath(url.pathname), loc);
  }
  for (const date of ['2015-01-01T00:00:00Z', '2035-12-31T23:59:59Z', '2036-12-31T00:00:00Z']) {
    for (const loc of urls(await handleSitemap(new Date(date)).text())) {
      const path = new URL(loc).pathname;
      if (path !== '/' && path !== DIRECTORY_PATH) assert.ok(matchCountryMonthPath(path) || matchCountryYearPath(path), loc);
    }
  }
  const map = await call('/sitemap.xml');
  assert.equal(map.status, 200);
  assert.match(map.headers.get('Content-Type'), /application\/xml/);
});

test('HEAD retains SEO headers, document writes are rejected, API behavior is unchanged', async () => {
  const head = await call('/?lang=de', staticEnv(), 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('X-Robots-Tag'), 'noindex, follow');
  assert.equal(await head.text(), '');
  const page = await call('/de/2026-01', fixture(), 'HEAD');
  assert.equal(page.status, 200);
  assert.equal(await page.text(), '');
  for (const path of ['/', '/de/2026-01', '/sitemap.xml']) {
    const response = await call(path, {}, 'POST');
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('Allow'), 'GET, HEAD');
  }
  assert.equal((await call('/api/unknown')).status, 404);
  const geo = await call('https://holiday.orangely.xyz/api/geo');
  assert.equal(geo.status, 200);
  assert.equal(geo.headers.get('Location'), null);
});
