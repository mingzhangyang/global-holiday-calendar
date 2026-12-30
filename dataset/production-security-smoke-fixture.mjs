// Local-only regression fixture for the H3-C smoke script. No external requests.
// Run: node dataset/production-security-smoke-fixture.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const countryCount = JSON.parse(readFileSync(new URL('./config/countries.json', import.meta.url), 'utf8')).ruleCountries.split(' ').length;
const script = process.argv[2] || fileURLToPath(new URL('./production-security-smoke.mjs', import.meta.url));
const secret = 'SYNTHETIC_PRIVATE_MARKER_98423';
const readMethods = 'GET, HEAD, OPTIONS';
const aiMethods = 'OPTIONS, POST';
const api = '/api/holidays';
const info = '/api/holiday-info';
const holiday = { scope: 'public', icsUid: 'fixture-cn', date: '2027-02-06', countryCode: 'CN' };
const quality = (...codes) => Object.fromEntries(codes.map(code => [code, { status: 'complete' }]));

async function fixture(mode) {
  let requests = 0;
  const aiPosts = [];
  const server = createServer(async (req, res) => {
    requests++;
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname, q = url.searchParams;
    const headers = {
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
      'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=86400'
    };
    const send = (status, body, type = 'application/json', extra = {}) => {
      res.writeHead(status, { ...headers, 'Content-Type': type, ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const json = (value, cache = 'public, max-age=86400') => send(200, JSON.stringify(value), 'application/json', { 'Cache-Control': cache });
    const error = (status, extra = {}) => send(status, JSON.stringify({ error: 'fixture' }), 'application/json', { 'Cache-Control': 'no-store', ...extra });
    if (req.method === 'OPTIONS') {
      assert.equal(req.headers['access-control-request-headers'], 'content-type');
      const allowHeaders = (mode === 'missing-ai' && p === info) || (mode === 'missing-read' && p === api)
        ? {} : { 'Access-Control-Allow-Headers': mode === 'wrong-token' && p === info ? 'x-content-type, authorization' : 'X-Example, CoNtEnT-TyPe' };
      return send(204, '', 'text/plain', { 'Access-Control-Allow-Methods': p === info ? aiMethods : readMethods, ...allowHeaders });
    }
    if (p === info) {
      if (req.method !== 'POST') return error(405, { Allow: aiMethods });
      let body = '';
      for await (const chunk of req) body += chunk;
      aiPosts.push(body);
      assert(['{}', ' '.repeat(4097)].includes(body), 'Unexpected AI payload');
      return error(body.length > 4096 ? 413 : 400);
    }
    if (req.method === 'POST') return error(405, { Allow: readMethods });
    if (p === '/') return send(200, `${mode === 'secret-body' ? secret : '<html>'}<script src="/assets/test.js"></script>`, 'text/html');
    if (p === '/assets/test.js') return send(200, 'export {};', 'application/javascript', mode === 'secret-header' ? { 'X-Content-Type-Options': secret } : {});
    if (p === '/data/manifest.json') return mode === 'secret-json' ? send(200, secret) : json({ schema: 'fixture' });
    if (p === '/cn/2027-02') return send(200, '<html>2027-02-06</html>', 'text/html');
    if (p === '/sitemap.xml') return send(200, '<urlset></urlset>', 'application/xml');
    if (p === '/api/countries') return json({ total: countryCount, countries: Array(countryCount).fill('fixture') });
    if (p === '/api/geo') return json({ country: null }, 'no-store');
    if (url.search.length > 4096) return error(414);
    if (p === `${api}.ics`) {
      if (q.get('year') === '2035') return error(400);
      return send(200, 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:fixture-cn\r\nDTSTART;VALUE=DATE:20270206\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', 'text/calendar', { 'Content-Disposition': 'attachment; filename="holidays-cn.ics"' });
    }
    if (p === `${api}/search`) {
      if (q.get('q').length > 150) return error(400);
      if (q.get('q') === 'x') return json({ results: [] }, 'no-store');
      return json({ qualityByCountry: quality('CN'), results: [holiday] });
    }
    if (p === api) {
      if (q.get('year') === '2027junk' || q.getAll('country').length > 1) return error(400);
      if (q.has('countries')) return json({ qualityByCountry: quality('US', 'JP', 'GB'), countries: { US: [holiday], JP: [holiday], GB: [holiday] } });
      if (q.get('country') === 'AU') return json({ qualityByCountry: quality('AU'), holidays: [{ date: '2027-04-26' }] });
      return json({ qualityByCountry: quality('CN'), holidays: [holiday] });
    }
    return error(404);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    let output;
    try { output = { ...await exec(process.execPath, [script, origin], { timeout: 15000 }), code: 0 }; }
    catch (e) { output = e; }
    assert.equal(output.stderr, '');
    const report = JSON.parse(output.stdout);
    assert.equal(report.checks.length, 18);
    assert.equal(report.requests, requests);
    assert.deepEqual(aiPosts, ['{}', ' '.repeat(4097)]);
    assert(!output.stdout.includes(secret), 'Raw response data leaked into report');
    return { report, code: output.code };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

for (const [mode, group, diagnostic] of [
  ['positive', null, null],
  ['missing-ai', 'CORS preflight for read and AI endpoints', 'CORS_CONTENT_TYPE_NOT_ALLOWED'],
  ['missing-read', 'CORS preflight for read and AI endpoints', 'CORS_CONTENT_TYPE_NOT_ALLOWED'],
  ['wrong-token', 'CORS preflight for read and AI endpoints', 'CORS_CONTENT_TYPE_NOT_ALLOWED'],
  ['secret-body', 'SPA: HTML and security headers', 'ASSERTION_FAILED'],
  ['secret-header', 'Actual frontend JS asset: MIME and security headers', 'ASSERTION_FAILED'],
  ['secret-json', 'Generated dataset asset: JSON and security headers', 'INVALID_JSON']
]) {
  const { report, code } = await fixture(mode);
  assert.equal(code, group ? 1 : 0, mode);
  assert.equal(report.result, group ? 'FAIL' : 'PASS', mode);
  assert.equal(report.passed, group ? 17 : 18, mode);
  assert.deepEqual(report.checks.filter(c => c.status === 'FAIL').map(c => [c.name, c.error]), group ? [[group, diagnostic]] : [], mode);
  console.log(`${mode}: ${report.passed}/18 groups passed, expected exit ${code}, ${report.requests} requests, no raw response data`);
}
