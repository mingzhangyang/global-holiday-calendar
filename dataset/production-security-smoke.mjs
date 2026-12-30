// H3-C: bounded live HTTP acceptance. No auth, deploy, retries or real AI calls.
// Node 22+. Run explicitly; never add to PR CI.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const countryCount = JSON.parse(readFileSync(new URL('./config/countries.json', import.meta.url), 'utf8')).ruleCountries.split(' ').length;
const base = new URL(process.argv[2] || 'https://holidays.orangely.xyz');
assert(['https:', 'http:'].includes(base.protocol) && !base.username && !base.password &&
  base.pathname === '/' && !base.search && !base.hash, 'Supply a clean HTTP(S) origin');
const expectedHeaders = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin'
};
const csp = ["base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'self'"];
const api = '/api/holidays';
const info = '/api/holiday-info';
const results = [];
let requests = 0;
let home;
let national;
let feed;
const startedAt = new Date().toISOString();

// Never serialize exception messages, actual/expected values, stacks or arbitrary
// cause properties: even assertion and JSON parser errors may include secrets.
class SmokeFailure extends Error {
  constructor(code) { super(code); this.code = code; }
}
const safeFailureCodes = new Set(['RESPONSE_TOO_LARGE', 'INVALID_JSON', 'CORS_CONTENT_TYPE_NOT_ALLOWED']);
const safeTransportCodes = new Set(['EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET',
  'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);
function diagnostic(e) {
  let error = 'REQUEST_OR_CHECK_FAILED';
  if (e instanceof SmokeFailure && safeFailureCodes.has(e.code)) error = e.code;
  else if (e?.code === 'ERR_ASSERTION') error = 'ASSERTION_FAILED';
  else if (e?.name === 'TimeoutError') error = 'TIMEOUT';
  const cause = e?.cause?.code;
  return safeTransportCodes.has(cause) ? { error, cause } : { error };
}

async function request(path, options = {}) {
  const url = new URL(path, base);
  assert.equal(url.origin, base.origin, 'Cross-origin request refused');
  if (url.pathname === info) {
    // Even on pre-H3 code, these payloads contain no holiday identity.
    assert(['GET', 'OPTIONS'].includes(options.method || 'GET') ||
      (options.method === 'POST' && ['{}', ' '.repeat(4097)].includes(options.body)),
      'Refusing a potentially billable AI request');
  }
  requests++;
  assert(requests <= 36, 'Smoke request ceiling exceeded');
  const r = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'Cache-Control': 'no-cache', ...options.headers } });
  // Read bounded response bodies and discard them after checks; never print raw contents.
  const reader = r.body?.getReader();
  let length = 0;
  const decoder = new TextDecoder();
  let body = '';
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 5 * 1024 * 1024) throw new SmokeFailure('RESPONSE_TOO_LARGE');
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } catch (err) { void reader.cancel().catch(() => {}); throw err; }
    finally { reader.releaseLock(); }
  }
  return { status: r.status, headers: r.headers, body, bytes: length };
}
function security(r) {
  for (const [name, value] of Object.entries(expectedHeaders)) assert.equal(r.headers.get(name), value, name);
  const directives = (r.headers.get('content-security-policy') || '').split(';').map(s => s.trim());
  for (const directive of csp) assert(directives.includes(directive), `Missing CSP directive: ${directive}`);
}
function status(r, expected) { assert.equal(r.status, expected, 'HTTP status'); security(r); }
function noStore(r) { assert.match(r.headers.get('cache-control') || '', /(?:^|,\s*)no-store(?:\s*,|$)/i); }
function publicCache(r) {
  const cache = r.headers.get('cache-control') || '';
  assert.match(cache, /\bpublic\b/i);
  assert.match(cache, /\bmax-age=86400\b/i);
  assert.doesNotMatch(cache, /\bno-store\b/i);
}
function cors(r) { assert.equal(r.headers.get('access-control-allow-origin'), '*'); }
function json(r) {
  assert.match(r.headers.get('content-type') || '', /application\/json/i);
  try { return JSON.parse(r.body); }
  catch { throw new SmokeFailure('INVALID_JSON'); }
}
function errorJson(r, expected) { status(r, expected); noStore(r); cors(r); assert.equal(typeof json(r).error, 'string'); }
function feedError(r, expected) { status(r, expected); noStore(r); cors(r); assert.doesNotMatch(r.body, /BEGIN:VCALENDAR/); }
function methods(header) { return (header || '').split(',').map(s => s.trim()).sort(); }
async function check(name, fn) {
  const t = performance.now();
  try { await fn(); results.push({name, status:'PASS', ms:Math.round(performance.now()-t)}); }
  catch (e) { results.push({name, status:'FAIL', ms:Math.round(performance.now()-t), ...diagnostic(e)}); }
}
function finish(blocked = false) {
  const report = {origin:base.origin, startedAt, completedAt:new Date().toISOString(), requests,
    result:blocked?'BLOCKED':results.some(r=>r.status==='FAIL')?'FAIL':'PASS',
    passed:results.filter(r=>r.status==='PASS').length, checks:results};
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = blocked ? 2 : report.result === 'FAIL' ? 1 : 0;
}

// If the domain is unreachable, stop rather than firing dozens of futile requests.
try { home = await request('/'); }
catch (e) {
  results.push({name:'Transport preflight',status:'BLOCKED',...diagnostic(e)});
  finish(true);
}
if (home) {
  await check('SPA: HTML and security headers', async () => {
    status(home,200); assert.match(home.headers.get('content-type') || '', /text\/html/i);
    assert.match(home.body, /<html[\s>]/i);
  });
  await check('Actual frontend JS asset: MIME and security headers', async () => {
    const src = [...home.body.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)]
      .map(m=>m[1]).find(path=>{const url=new URL(path,base);return url.origin===base.origin && /^\/assets\/[^?#]+\.js$/.test(url.pathname);});
    assert(src, 'No same-origin compiled JS asset found');
    const r=await request(src); status(r,200);
    assert.match(r.headers.get('content-type') || '', /(?:java|ecma)script/i);
    assert(r.bytes>0); assert.doesNotMatch(r.body.slice(0,128), /<html[\s>]/i);
  });
  await check('Generated dataset asset: JSON and security headers', async () => {
    const r=await request('/data/manifest.json'); status(r,200); assert.equal(typeof json(r).schema,'string');
  });
  await check('SSR country month page and sitemap', async () => {
    const r=await request('/cn/2027-02'); status(r,200); assert.match(r.headers.get('content-type') || '', /text\/html/i); assert.match(r.body,/2027-02-06/);
    const map=await request('/sitemap.xml'); status(map,200); assert.match(map.headers.get('content-type') || '', /xml/i); assert.match(map.body,/<urlset[\s>]/);
  });
  await check('Country list and private geo result', async () => {
    const r=await request('/api/countries'); status(r,200); cors(r); publicCache(r); const d=json(r); assert.equal(d.total,countryCount); assert.equal(d.countries.length,countryCount);
    const geo=await request('/api/geo'); status(geo,200); noStore(geo); cors(geo); const country=json(geo).country; assert(country===null || typeof country==='string');
  });
  await check('National calendar and public cache', async () => {
    const r=await request(`${api}?country=CN&year=2027&scope=public`); status(r,200); cors(r); publicCache(r); national=json(r);
    assert.equal(national.qualityByCountry.CN.status,'complete'); assert(national.holidays.length); assert(national.holidays.every(h=>h.scope==='public'&&h.icsUid));
    assert(national.holidays.some(h=>h.date==='2027-02-06'));
  });
  await check('Complete multi-country calendar', async () => {
    const r=await request(`${api}?countries=US,JP,GB&year=2027`); status(r,200); cors(r); publicCache(r); const d=json(r);
    for(const code of ['US','JP','GB']) { assert.equal(d.qualityByCountry[code].status,'complete'); assert(d.countries[code].length); }
  });
  await check('Reviewed regional path still works', async () => {
    const r=await request(`${api}?country=AU&year=2027&scope=public&jurisdiction=AU%2FQLD&regionMode=rule-predicted`); status(r,200); cors(r); publicCache(r); const d=json(r);
    assert.equal(d.qualityByCountry.AU.status,'complete'); assert(d.holidays.some(h=>h.date==='2027-04-26')); assert(!d.holidays.some(h=>h.date==='2027-12-24'));
  });
  await check('Normal search and complete cache', async () => {
    const r=await request(`${api}/search?country=CN&q=Spring%20Festival&year=2027&scope=public`); status(r,200); cors(r); publicCache(r); const d=json(r);
    assert.equal(d.qualityByCountry.CN.status,'complete'); assert(d.results.some(h=>h.countryCode==='CN'&&h.date==='2027-02-06'));
  });
  const feedPath=`${api}.ics?country=CN&year=2027&years=1&scope=public`;
  await check('ICS identities and dates agree with API', async () => {
    assert(national,'National calendar check did not pass');
    feed=await request(feedPath); status(feed,200); cors(feed); publicCache(feed); assert.match(feed.headers.get('content-type')||'',/text\/calendar/i);
    assert.match(feed.headers.get('content-disposition')||'',/filename="holidays-cn\.ics"/i);
    const lines=feed.body.replace(/\r\n[ \t]/g,'').split('\r\n'); assert.equal(lines[0],'BEGIN:VCALENDAR'); assert.equal(lines.at(-2),'END:VCALENDAR');
    const events=new Map(); let event=null;
    for(const line of lines){
      if(line==='BEGIN:VEVENT'){assert(!event);event={};continue;}
      if(line==='END:VEVENT'){assert(event?.UID);assert(!events.has(event.UID));events.set(event.UID,event);event=null;continue;}
      if(event){const sep=line.indexOf(':');assert(sep>0);event[line.slice(0,sep)]=line.slice(sep+1);}
    }
    assert(!event); assert.equal(events.size,national.holidays.length);
    for(const h of national.holidays) assert.equal(events.get(h.icsUid)?.['DTSTART;VALUE=DATE'],h.date.replaceAll('-',''));
  });
  await check('HEAD subscription keeps headers and no body', async () => {
    assert(feed,'GET subscription not available'); const head=await request(feedPath,{method:'HEAD'}); status(head,200); cors(head); assert.equal(head.bytes,0);
    for(const h of ['content-type','content-disposition','cache-control']) assert.equal(head.headers.get(h),feed.headers.get(h));
  });
  await check('Unknown API returns JSON 404, no SPA', async () => { errorJson(await request('/api/h3-c-nonexistent'),404); });
  await check('Read-only method guards', async () => {
    for(const path of [api,`${api}/search`,`${api}.ics`,'/api/countries','/api/geo']) {
      const r=await request(path,{method:'POST'}); errorJson(r,405); assert.deepEqual(methods(r.headers.get('allow')),['GET','HEAD','OPTIONS']);
    }
  });
  await check('CORS preflight for read and AI endpoints', async () => {
    for(const [path,method,expected] of [[api,'GET',['GET','HEAD','OPTIONS']],[info,'POST',['OPTIONS','POST']]]) {
      const r=await request(path,{method:'OPTIONS',headers:{Origin:'https://example.org','Access-Control-Request-Method':method,'Access-Control-Request-Headers':'content-type'}});
      status(r,204);cors(r);assert.equal(r.bytes,0);assert.deepEqual(methods(r.headers.get('access-control-allow-methods')),expected);
      // Match the explicit public HTTP contract, not substrings or a wildcard.
      const allowedHeaders = (r.headers.get('access-control-allow-headers') || '').split(',').map(h => h.trim().toLowerCase());
      if (!allowedHeaders.includes('content-type')) throw new SmokeFailure('CORS_CONTENT_TYPE_NOT_ALLOWED');
    }
  });
  await check('Malformed year, repeated country and invalid subscription span', async () => {
    errorJson(await request(`${api}?country=US&year=2027junk`),400);
    errorJson(await request(`${api}?country=US&country=JP&year=2027`),400);
    feedError(await request(`${api}.ics?country=US&year=2035&years=2`),400);
  });
  await check('Oversized and short search, oversized query string', async () => {
    errorJson(await request(`${api}/search?country=US&year=2027&q=${'x'.repeat(151)}`),400);
    const r=await request(`${api}/search?country=US&year=2027&q=x`);status(r,200);cors(r);noStore(r);assert.deepEqual(json(r).results,[]);
    errorJson(await request(`${api}?ignored=${'x'.repeat(4096)}`),414);
  });
  await check('AI invalid method and empty identity never invoke model', async () => {
    const method=await request(info); errorJson(method,405); assert.deepEqual(methods(method.headers.get('allow')),['OPTIONS','POST']);
    const invalid=await request(info,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});errorJson(invalid,400);
    const oversized=await request(info,{method:'POST',headers:{'Content-Type':'application/json'},body:' '.repeat(4097)});errorJson(oversized,413);
  });
  await check('Base calendar remains available after invalid AI inputs', async () => {
    const r=await request(`${api}?country=CN&year=2027&scope=public`);status(r,200);cors(r);publicCache(r);assert.equal(json(r).qualityByCountry.CN.status,'complete');
  });
  finish();
}
