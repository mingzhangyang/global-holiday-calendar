// Read-only release acceptance. No deploy, credentials, provider calls, CI
// dispatch, index submission or mass crawl. Run after H5 is deployed.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { annualDiscoveryPaths, validSeoYear } from '../shared/seo-annual.js';
import { annualAlternates, DIRECTORY_PATH, localizedAnnualDiscovery } from '../shared/seo-locales.js';
import { POPULAR_COUNTRY_CODES } from '../worker/countries.js';
import { isCoveredCountry } from '../worker/coverage.js';

const ORIGIN = 'https://holidays.orangely.xyz';
const ALIAS = 'https://holiday.orangely.xyz';
const LANGUAGES = ['en', 'de', 'es', 'fr', 'ja', 'ko', 'zh-CN', 'zh-TW'];
const decode = value => value.replaceAll('&amp;', '&');
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(match => [match[1].toLowerCase(), decode(match[2])]));
const tags = (html, tag) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'gi'))].map(match => attrs(match[0]));
const links = (html, rel) => tags(html, 'link').filter(a => a.rel === rel);
const meta = (html, field, key) => tags(html, 'meta').find(a => a[field] === key)?.content;
const hrefs = html => new Set(tags(html, 'a').map(a => a.href));
const dates = html => tags(html, 'time').map(a => a.datetime);
const equalSet = (a, b) => a.length === b.length && new Set(a).size === a.length && a.every(value => b.includes(value));
const require = (condition, message) => { if (!condition) throw new Error(message); };
const monthPath = (code, year, month) => `/${code.toLowerCase()}/${year}-${String(month).padStart(2, '0')}`;
const canonical = path => ORIGIN + path;
const annualCohort = today => annualDiscoveryPaths(today).filter(({ code }) => isCoveredCountry(code));

export function expectedSitemap(today) {
  const annual = annualCohort(today);
  const paths = ['/', DIRECTORY_PATH, ...annual.map(item => item.path), ...localizedAnnualDiscovery(annual).map(item => item.path)];
  const index = today.getUTCFullYear() * 12 + today.getUTCMonth();
  for (const code of POPULAR_COUNTRY_CODES.filter(isCoveredCountry)) {
    for (let offset = -6; offset <= 18; offset++) {
      const n = index + offset;
      const year = Math.floor(n / 12);
      if (validSeoYear(year)) paths.push(monthPath(code, year, n % 12 + 1));
    }
  }
  return paths.map(canonical);
}

export function verifySitemap(xml, today) {
  require(/<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(xml) && /<\/urlset>\s*$/.test(xml), 'Invalid sitemap envelope');
  const entries = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => decode(match[1]));
  require(entries.length === (xml.match(/<url>/g) || []).length && entries.length <= 50000, 'Invalid sitemap entry count');
  require(new Set(entries).size === entries.length, 'Duplicate sitemap locations');
  require(!/<(?:lastmod|changefreq|priority)>/.test(xml), 'Unexpected freshness/frequency metadata');
  if (equalSet(entries, expectedSitemap(today))) return { count: entries.length, rolloverCache: false };
  // A valid preceding UTC cohort may be served from the 24h sitemap cache.
  const previousDay = new Date(today.getTime() - 86400000);
  require(equalSet(entries, expectedSitemap(previousDay)), 'Unexpected, missing or noncanonical sitemap URLs');
  return { count: entries.length, rolloverCache: true };
}

function verifyDocument(html, response, path, language = 'en', alternates = [], calendar = true) {
  require(response.status === 200, `Expected 200, received ${response.status}`);
  require(/text\/html/i.test(response.headers.get('Content-Type') || ''), 'Expected HTML');
  require(!/noindex/i.test(response.headers.get('X-Robots-Tag') || ''), 'Unexpected HTTP noindex');
  require(!/noindex/i.test(meta(html, 'name', 'robots') || ''), 'Unexpected HTML noindex');
  require(links(html, 'canonical').length === 1 && links(html, 'canonical')[0].href === canonical(path), 'Invalid self canonical');
  require(meta(html, 'property', 'og:url') === canonical(path), 'Open Graph URL mismatch');
  require(Boolean(meta(html, 'name', 'description')) && /<title>[^<]+<\/title>/i.test(html), 'Missing document metadata');
  require(tags(html, 'html')[0]?.lang === language, 'HTML language mismatch');
  require(/<h1>[^<]+<\/h1>/.test(html), 'Missing readable H1');
  const schemaText = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  const schema = JSON.parse(schemaText || 'null');
  require(schema?.['@type'] === 'WebPage' && schema.url === canonical(path) && schema.inLanguage === language, 'WebPage structured data mismatch');
  const actual = links(html, 'alternate').filter(item => item.hreflang).map(item => `${item.hreflang} ${item.href}`);
  require(equalSet(actual, alternates.map(item => `${item.language} ${canonical(item.path)}`)), 'Wrong alternate cluster');
  const visible = hrefs(html);
  for (const alternate of alternates) require(visible.has(alternate.path), 'Missing visible language-switch link');
  if (calendar) {
    const actualDates = dates(html);
    require(actualDates.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)), 'Invalid visible date');
    require(actualDates.length || /No [^<]+holidays/i.test(html), 'Missing calendar content');
    require(visible.has('/'), 'Missing home link');
    require(visible.has(DIRECTORY_PATH), 'Missing directory link');
  }
}

export async function runSeoSmoke({ fetchImpl = fetch, today = new Date(), browser = false } = {}) {
  const report = { at: today.toISOString(), origin: ORIGIN, checks: [], requests: [], browser: 'NOT_RUN', searchConsole: 'NOT_RUN (requires authorized account evidence)' };
  const responseCache = new Map();
  async function request(path, method = 'GET') {
    const url = path.startsWith('https://') ? path : ORIGIN + path;
    const key = `${method} ${url}`;
    if (responseCache.has(key)) return responseCache.get(key);
    const started = performance.now();
    try {
      const response = await fetchImpl(url, { method, redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'GlobalHolidayCalendar-SEO-Smoke/1.0' } });
      const ttfbMs = Math.round(performance.now() - started);
      const html = await response.text();
      report.requests.push({ method, url, status: response.status, ttfbMs, durationMs: Math.round(performance.now() - started), decodedBytes: Buffer.byteLength(html), cacheControl: response.headers.get('Cache-Control'), location: response.headers.get('Location'), cfCacheStatus: response.headers.get('CF-Cache-Status') });
      const result = { response, html };
      responseCache.set(key, result);
      return result;
    } catch (error) {
      report.requests.push({ method, url, error: String(error.cause?.code || error.message) });
      throw error;
    }
  }
  async function check(name, fn) {
    try {
      const detail = await fn();
      report.checks.push({ name, status: detail?.warning ? 'WARN' : 'PASS', ...(detail ? { detail } : {}) });
    } catch (error) { report.checks.push({ name, status: 'FAIL', error: String(error.cause?.code || error.message) }); }
  }
  const annual = annualCohort(today);
  const year = Math.min(2035, Math.max(2015, today.getUTCFullYear() + 1));
  const month = today.getUTCMonth() + 1;
  const currentYear = Math.min(2035, Math.max(2015, today.getUTCFullYear()));
  await check('Root HTTP and static discovery', async () => {
    const { response, html } = await request('/');
    require(response.status === 200, `Root status ${response.status}`);
    require(!/noindex/i.test(response.headers.get('X-Robots-Tag') || '') && !/noindex/i.test(meta(html, 'name', 'robots') || ''), 'Root noindex');
    require(links(html, 'canonical').length === 1 && links(html, 'canonical')[0].href === canonical('/'), 'Root canonical');
    require(links(html, 'alternate').filter(item => item.hreflang).length === 0, 'Root advertises unsupported locales');
    require(hrefs(html).has(DIRECTORY_PATH), 'Missing root directory link');
    const visible = hrefs(html);
    const oldLinks = annual.filter(item => !visible.has(item.path));
    if (oldLinks.length) {
      const previous = new Date(Date.UTC(today.getUTCFullYear() - 1, 11, 31));
      require(annualCohort(previous).length > 0 && annualCohort(previous).every(item => visible.has(item.path)), 'Homepage annual discovery is incomplete or too old');
      return { warning: 'Static homepage discovery is one build year behind UTC cohort; refresh in normal release maintenance', missing: oldLinks.map(item => item.path) };
    }
  });
  // Avoid dozens of redundant requests if DNS/transport to the canonical host fails.
  if (!report.requests.some(item => item.url === canonical('/') && item.status)) {
    report.browser = 'NOT_RUN (canonical host unreachable)';
    return report;
  }
  await check('Robots and sitemap exact rolling cohort', async () => {
    const robots = await request('/robots.txt');
    require(robots.response.status === 200 && robots.html.includes(`Sitemap: ${canonical('/sitemap.xml')}`), 'Invalid robots sitemap reference');
    require(!/^\s*Disallow:\s*\//mi.test(robots.html), 'Unexpected robots exclusion; verify noindex remains crawlable');
    const map = await request('/sitemap.xml');
    require(map.response.status === 200 && /xml/i.test(map.response.headers.get('Content-Type') || ''), 'Invalid sitemap response');
    const result = verifySitemap(map.html, today);
    return result.rolloverCache ? { ...result, warning: 'Previous UTC cohort within 24h cache window; recheck after expiration' } : result;
  });
  await check('Eight interactive languages, filters and tracking stay nonindexable', async () => {
    for (const query of [...LANGUAGES.map(language => `?lang=${language}`), '?countries=US%2CGB&month=2027-01&view=list', '?utm_source=seo-smoke', '?month=9999-13']) {
      const { response, html } = await request('/' + query);
      require(response.status === 200 && /noindex/i.test(response.headers.get('X-Robots-Tag') || ''), `Root query HTTP noindex missing: ${query}`);
      require(/no-store/i.test(response.headers.get('Cache-Control') || ''), `Root query cache policy: ${query}`);
      require(links(html, 'canonical')[0]?.href === canonical('/'), `Root query canonical: ${query}`);
    }
  });
  await check('Canonical host, case, slash and query redirects', async () => {
    for (const [path, target] of [
      [ALIAS + '/?lang=ja&countries=JP', '/?lang=ja&countries=JP'],
      [ALIAS + `/US/${year}/?lang=fr`, `/us/${year}`],
      [ALIAS + `/JA/JP/${year}/?lang=en`, `/ja/jp/${year}`],
      ['/index.html?lang=de', '/?lang=de'], ['/sitemap.xml?x=1', '/sitemap.xml'],
      ['/CALENDARS/?x=1', DIRECTORY_PATH]
    ]) {
      const { response } = await request(path);
      require(response.status === 301 && response.headers.get('Location') === canonical(target), `Wrong redirect: ${path}`);
    }
  });
  await check('Invalid routes and HEAD', async () => {
    for (const path of ['/zz/2027-01', '/us/2036', '/fr/us/2027', '/ja/jp/2027-01', '/zh-tw/cn/2027', '/seo-smoke-not-a-page', '/assets/seo-smoke-missing.js']) {
      require((await request(path)).response.status === 404, `Not a genuine 404: ${path}`);
    }
    const head = await request(`/ja/jp/${year}`, 'HEAD');
    require(head.response.status === 200 && head.html === '' && /text\/html/.test(head.response.headers.get('Content-Type') || ''), 'Localized HEAD failed');
  });
  await check('Directory links to advertised annual variants and all popular countries', async () => {
    const { response, html } = await request(DIRECTORY_PATH);
    verifyDocument(html, response, DIRECTORY_PATH, 'en', [], false);
    const visible = hrefs(html);
    const currentPaths = [...annual, ...localizedAnnualDiscovery(annual)].map(item => item.path);
    const missingAnnual = currentPaths.filter(path => !visible.has(path));
    const rollover = today.getUTCDate() === 1 && today.getUTCHours() === 0;
    if (missingAnnual.length) {
      const previousAnnual = annualCohort(new Date(today.getTime() - 3600000));
      require(rollover && [...previousAnnual, ...localizedAnnualDiscovery(previousAnnual)].every(item => visible.has(item.path)), 'Directory annual links missing or stale');
    }
    for (const code of POPULAR_COUNTRY_CODES.filter(isCoveredCountry)) require([...visible].some(path => new RegExp(`^/${code.toLowerCase()}/\\d{4}-\\d{2}$`).test(path)), `Directory country missing: ${code}`);
    const missingCurrent = POPULAR_COUNTRY_CODES.filter(isCoveredCountry).filter(code => !visible.has(monthPath(code, currentYear, month)));
    if (rollover && (missingCurrent.length || missingAnnual.length)) {
      const previous = new Date(today.getTime() - 3600000);
      require(!missingCurrent.length || POPULAR_COUNTRY_CODES.filter(isCoveredCountry).every(code => visible.has(monthPath(code, previous.getUTCFullYear(), previous.getUTCMonth() + 1))), 'Directory previous month cohort incomplete');
      return { warning: 'Directory cache may be rolling over; recheck after one hour', missing: [...missingCurrent, ...missingAnnual] };
    }
    require(!missingCurrent.length || today.getUTCFullYear() > 2035 || today.getUTCFullYear() < 2015, 'Directory current month cohort stale');
  });
  for (const code of ['US', 'GB', 'FR', 'JP', 'CN']) {
    await check(`Annual ${code} ${year} and real language alternates`, async () => {
      const path = `/${code.toLowerCase()}/${year}`;
      const cluster = annualAlternates(code, year);
      const english = await request(path);
      verifyDocument(english.html, english.response, path, 'en', cluster);
      const visible = hrefs(english.html);
      require(dates(english.html).length > 0, 'Empty annual list');
      for (let m = 1; m <= 12; m++) require(visible.has(monthPath(code, year, m)), `Missing month ${m}`);
      for (const alternate of cluster.filter(item => item.language !== 'en')) {
        const localized = await request(alternate.path);
        verifyDocument(localized.html, localized.response, alternate.path, alternate.language, cluster);
        require(JSON.stringify(dates(localized.html)) === JSON.stringify(dates(english.html)), 'Translated calendar date drift');
        require(/<h1>[^<]+<\/h1>/.exec(localized.html)?.[0] !== /<h1>[^<]+<\/h1>/.exec(english.html)?.[0], 'Untranslated heading');
      }
    });
  }
  for (const code of ['US', 'GB', 'FR', 'JP', 'CN', 'DE', 'KR']) {
    await check(`Monthly ${code} sample`, async () => {
      const path = monthPath(code, year, 1);
      const { response, html } = await request(path);
      verifyDocument(html, response, path);
      if (['US', 'GB', 'FR', 'JP', 'CN'].includes(code)) require(hrefs(html).has(`/${code.toLowerCase()}/${year}`), 'Missing annual back-link');
    });
  }
  if (browser) {
    report.browser = 'RUN';
    await check('Browser DOM in eight interactive languages and localized pages', async () => {
      const { chromium } = await import('@playwright/test');
      const instance = await chromium.launch({ headless: true });
      try {
        const page = await instance.newPage({ viewport: { width: 390, height: 844 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const root = await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
        require(root?.ok(), 'Bare root browser navigation failed');
        await page.waitForFunction(() => document.querySelector('#root')?.children.length > 0, undefined, { timeout: 15000 });
        require(!/noindex/i.test(await page.locator('meta[name="robots"]').getAttribute('content') || ''), 'Bare root becomes noindex after rendering');
        require(await page.locator('link[rel="canonical"]').getAttribute('href') === canonical('/'), 'Bare root canonical drift');
        for (const language of LANGUAGES) {
          const response = await page.goto(`${ORIGIN}/?lang=${language}&countries=US&month=${year}-01`, { waitUntil: 'domcontentloaded', timeout: 20000 });
          require(response?.ok(), `Browser navigation failed: ${language}`);
          await page.waitForFunction(expected => document.documentElement.lang === expected && /noindex/i.test(document.querySelector('meta[name="robots"]')?.getAttribute('content') || ''), language, { timeout: 15000 });
          require(await page.locator('link[rel="canonical"]').getAttribute('href') === canonical('/'), 'Browser canonical drift');
          require(await page.locator('.annual-discovery a[href="/calendars"]').isVisible(), 'Directory link not visible');
        }
        for (const code of ['FR', 'JP', 'CN']) {
          const target = annualAlternates(code, year).find(item => item.language !== 'en');
          await page.goto(canonical(target.path), { waitUntil: 'domcontentloaded', timeout: 20000 });
          require(await page.locator('html').getAttribute('lang') === target.language && await page.locator('h1').isVisible(), 'Localized DOM failed');
          require(await page.locator('main nav a[hreflang="en"]').first().isVisible(), 'Language switch not visible');
        }
        require(!errors.length, `Browser page errors: ${errors.join('; ')}`);
      } finally { await instance.close(); }
    });
  }
  return report;
}

async function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const output = outIndex < 0 ? null : args[outIndex + 1];
  if (outIndex >= 0 && (!output || output.startsWith('--'))) throw new Error('--out requires a filename');
  const report = await runSeoSmoke({ browser: args.includes('--browser') });
  const json = JSON.stringify(report, null, 2) + '\n';
  if (output) await writeFile(output, json);
  process.stdout.write(json);
  process.exitCode = report.checks.some(check => check.status === 'FAIL') ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(error); process.exitCode = 1; });
