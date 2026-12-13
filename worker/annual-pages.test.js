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
    } else assert.match(html, /href="\/calendars"/);
  }
});

const translated = [
  { code: 'FR', language: 'fr', path: '/fr/fr/2027', local: 'Jour de l’an', title: 'Jours fériés en France en 2027', warning: 'ne garantissent pas un jour de congé' },
  { code: 'JP', language: 'ja', path: '/ja/jp/2027', local: '元日', title: '2027年 日本の祝日カレンダー', warning: '個別の休暇制度とは異なります' },
  { code: 'CN', language: 'zh-CN', path: '/zh-cn/cn/2027', local: '元旦', title: '2027年中国法定节假日一览', warning: '不是完整放假调休安排' }
];

test('localized annual routes have self canonicals, reciprocal alternates, real localized body and identical dates', async () => {
  for (const { code, language, path, local, title, warning } of translated) {
    setup(() => data([row('2027-01-01', 'New Year', { localName: local }), row('2027-01-02', 'English only', { localName: '' }), row('2027-02-01', 'Extended', { scope: 'extended' })]));
    const englishPath = `/${code.toLowerCase()}/2027`;
    const english = await (await call(englishPath)).text();
    const res = await call(path);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes(`<html lang="${language}">`));
    assert.ok(html.includes(`<h1>${title}</h1>`));
    assert.ok(html.includes(`<strong>${local}</strong>`));
    assert.ok(html.includes('<strong lang="en">English only</strong>'));
    assert.ok(html.includes(warning));
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_ORIGIN}${path}">`));
    assert.equal(jsonLd(html).inLanguage, language);
    assert.equal(jsonLd(html).url, SITE_ORIGIN + path);
    for (const document of [english, html]) {
      assert.ok(document.includes(`<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}${englishPath}">`));
      assert.ok(document.includes(`<link rel="alternate" hreflang="${language}" href="${SITE_ORIGIN}${path}">`));
      assert.ok(document.includes(`href="${path}" lang="${language}" hreflang="${language}"`));
      assert.ok(document.includes(`href="${englishPath}" lang="en" hreflang="en"`));
      assert.equal((document.match(/<link rel="alternate"/g) || []).length, 2);
      assert.doesNotMatch(document, /hreflang="x-default"|Extended/);
    }
    const dateList = document => [...document.matchAll(/<time datetime="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(dateList(html), dateList(english));
    assert.equal(dateList(html).length, 2);
    assert.ok(html.includes(`lang=${language}"`));
    assert.ok(html.includes(`href="${englishPath}-01" hreflang="en"`));
    assert.ok(html.includes(`href="${path.replace('2027', '2028')}"`));
    const head = await call(path, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
  }
});

test('only real localized pairs exist; noncanonical aliases redirect without loading data', async () => {
  setup(() => { throw new Error('unexpected dataset read'); });
  for (const path of ['/de/fr/2027', '/fr/us/2027', '/ja/fr/2027', '/zh-tw/cn/2027', '/ko/jp/2027', '/fr/fr/2027-01', '/ja/jp/2036']) {
    assert.equal((await call(path)).status, 404, path);
  }
  for (const [input, target] of [
    ['https://holiday.orangely.xyz/FR/FR/2027/?lang=en', '/fr/fr/2027'],
    ['/ZH-CN/CN/2027/?foo=bar', '/zh-cn/cn/2027'],
    ['/JA/JP/2027/', '/ja/jp/2027']
  ]) {
    const res = await call(input);
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('Location'), SITE_ORIGIN + target);
  }
  assert.equal((await call('/ja/jp/2027', 'POST')).status, 405);
  assert.equal(getCountryHolidayData.mock.calls.length, 0);
  setup(() => ({ quality: { status: 'unavailable' }, holidays: [] }));
  const failed = await call('/ja/jp/2027');
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get('Cache-Control'), 'no-store');
});

test('reviewed localized evidence keeps source links and scope caveats; no injected markup', async () => {
  const officialEvidence = { path: 'CN', basis: 'national-statutory', status: 'official-rule-derived', scopeNote: 'Official scope note.',
    references: [{ authority: 'Official <authority>', url: 'https://example.org/official' }, { authority: 'Bad', url: 'javascript:alert(1)' }] };
  setup(() => data([row('2027-01-01', 'New Year', { localName: '<script>元旦</script>', officialEvidence })], { path: 'CN', basis: 'national-statutory' }));
  const html = await (await call('/zh-cn/cn/2027')).text();
  assert.match(html, /已按所列官方证据的适用范围核对/);
  assert.match(html, /Official &lt;authority&gt;/);
  assert.match(html, /&lt;script&gt;元旦&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>元旦|javascript:alert/);
});

test('directory is crawlable, advances with UTC, uses covered routes and does not read shards', async () => {
  const { handleCalendarDirectory } = await import('./calendar-directory.js');
  const { POPULAR_COUNTRY_CODES } = await import('./countries.js');
  const { matchCountryMonthPath } = await import('./pages.js');
  setup(() => { throw new Error('unexpected dataset read'); });
  const request = new Request(SITE_ORIGIN + '/calendars');
  const december = await handleCalendarDirectory(request, new Date('2026-12-31T23:59:59Z')).text();
  const january = await handleCalendarDirectory(request, new Date('2027-01-01T00:00:00Z')).text();
  assert.match(december, /<h1>Holiday calendars by country<\/h1>/);
  assert.ok(december.includes(`href="${SITE_ORIGIN}/calendars"`));
  assert.doesNotMatch(december, /\/api\/holidays\.ics\?country=/);
  for (const code of POPULAR_COUNTRY_CODES) {
    assert.ok(december.includes(`href="/${code.toLowerCase()}/2026-12"`));
    assert.ok(january.includes(`href="/${code.toLowerCase()}/2027-01"`));
  }
  const paths = [...december.matchAll(/href="(\/[^"?]+)"/g)].map(match => match[1]);
  for (const path of paths.filter(path => !['/calendars', '/logo.svg', '/data/ATTRIBUTION.txt'].includes(path))) {
    assert.ok(matchCountryYearPath(path) || matchCountryMonthPath(path), path);
  }
  for (const { path } of translated) assert.ok(december.includes(`href="${path}"`));
  const redirect = await call('https://holiday.orangely.xyz/CALENDARS/?x=1');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('Location'), SITE_ORIGIN + '/calendars');
  assert.equal((await call('/calendars', 'POST')).status, 405);
  assert.equal((await call('/calendars')).status, 200);
  const head = await call('/calendars', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(getCountryHolidayData.mock.calls.length, 0);
});

test('production smoke checks real route output, exact sitemap membership and rejects canonical/index drift', async () => {
  const { runSeoSmoke, expectedSitemap, verifySitemap } = await import('../scripts/seo-smoke.mjs');
  const { handleCalendarDirectory } = await import('./calendar-directory.js');
  const today = new Date('2026-12-15T12:00:00Z');
  const template = `<html lang="en"><head><link rel="canonical" href="${SITE_ORIGIN}/"><meta name="robots" content="max-snippet:-1"></head><body><div id="root"></div></body></html>`;
  const assets = { ASSETS: { fetch: async request => {
    const path = new URL(request.url).pathname;
    if (path === '/') return new Response(injectAnnualDiscovery(template, today), { headers: { 'Content-Type': 'text/html' } });
    if (path === '/robots.txt') return new Response(`User-agent: *\nAllow: /\nSitemap: ${SITE_ORIGIN}/sitemap.xml`);
    return new Response('Not found', { status: 404 });
  } } };
  setup((year, code, _env, options) => {
    if (code === 'GB' && options?.jurisdiction) return bankData(options.jurisdiction, dates[options.jurisdiction]);
    const localName = { FR: 'Jour de l’an', JP: '元日', CN: '元旦' }[code] || 'New Year';
    return data([row(`${year}-01-01`, 'New Year', { localName })]);
  });
  const fixtureFetch = async (url, init) => {
    const request = new Request(url, { method: init.method });
    const parsed = new URL(url);
    if (url === SITE_ORIGIN + '/sitemap.xml') return handleSitemap(today);
    if (url === SITE_ORIGIN + '/calendars') return handleCalendarDirectory(request, today);
    if (parsed.origin === SITE_ORIGIN || parsed.hostname === 'holiday.orangely.xyz') return worker.fetch(request, assets, {});
    throw new Error('Unexpected external request');
  };
  const good = await runSeoSmoke({ fetchImpl: fixtureFetch, today });
  assert.equal(good.checks.filter(check => check.status !== 'PASS').length, 0, JSON.stringify(good.checks));
  assert.equal(good.browser, 'NOT_RUN');
  assert.match(good.searchConsole, /NOT_RUN/);
  assert.ok(good.requests.length < 60);
  const xml = await handleSitemap(today).text();
  assert.equal(verifySitemap(xml, today).count, expectedSitemap(today).length);
  assert.throws(() => verifySitemap(xml.replace('/us/2027</loc>', '/us/2036</loc>'), today), /noncanonical sitemap/);
  assert.throws(() => verifySitemap(xml.replace('</urlset>', `<url><loc>${SITE_ORIGIN}/</loc></url></urlset>`), today), /Duplicate/);
  for (const variant of [
    { header: 'noindex' },
    { header: 'none' },
    { header: 'Googlebot: none' },
    { meta: '<meta name="robots" content="none">' },
    { meta: '<meta name="robots" content="index"><meta name="robots" content="noindex">' },
    { meta: '<meta name="googlebot" content="noindex">' },
  ]) {
    const broken = await runSeoSmoke({ today, fetchImpl: async (url, init) => {
      const response = await fixtureFetch(url, init);
      if ([SITE_ORIGIN + '/', SITE_ORIGIN + '/ja/jp/2027'].includes(url) && init.method === 'GET') {
        const headers = new Headers(response.headers);
        if (variant.header) headers.set('X-Robots-Tag', variant.header);
        const html = await response.text();
        return new Response(variant.meta ? html.replace('</head>', variant.meta + '</head>') : html, { status: response.status, headers });
      }
      return response;
    } });
    assert.equal(broken.checks.find(check => check.name === 'Root HTTP and static discovery').status, 'FAIL', JSON.stringify(variant));
    assert.equal(broken.checks.find(check => check.name.startsWith('Annual JP')).status, 'FAIL', JSON.stringify(variant));
  }
  for (const header of ['bingbot: nofollow, noindex', 'bingbot: noindex, follow', 'googlebot: noindex, follow', 'none', null]) {
    const broken = await runSeoSmoke({ today, fetchImpl: async (url, init) => {
      const response = await fixtureFetch(url, init);
      if (url === SITE_ORIGIN + '/?lang=en' && init.method === 'GET') {
        const headers = new Headers(response.headers);
        if (header === null) headers.delete('X-Robots-Tag');
        else headers.set('X-Robots-Tag', header);
        return new Response(response.body, { status: response.status, headers });
      }
      return response;
    } });
    const queryCheck = broken.checks.find(check => check.name.startsWith('Eight interactive languages'));
    assert.equal(queryCheck.status, 'FAIL', String(header));
    assert.match(queryCheck.error, /Root query HTTP robots policy mismatch: \?lang=en/);
    assert.equal(broken.checks.find(check => check.name === 'Root HTTP and static discovery').status, 'PASS');
  }
  const unreachable = await runSeoSmoke({ today, fetchImpl: async () => { throw new Error('DNS unavailable'); } });
  assert.equal(unreachable.requests.length, 1);
  assert.equal(unreachable.checks[0].status, 'FAIL');
  assert.match(unreachable.browser, /unreachable/);
});
