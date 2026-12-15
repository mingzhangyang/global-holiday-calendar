import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import worker from './index.js';
import { SECURITY_HEADERS } from './http.js';
import { parseYear } from './holidays.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

// These fixture years do not require the reviewed annual publication overlays.
const US = shard('US', 2024, [holiday('2024-01-01', 'New Year')], 'United States');
const JP = shard('JP', 2024, [holiday('2024-01-01', 'New Year')], 'Japan');
const call = (path, env, method = 'GET') => worker.fetch(new Request(`https://example.com${path}`, { method }), env, {});
const readPaths = ['/api/holidays', '/api/holidays/search', '/api/holidays.ics', '/api/holidays/legal-review', '/api/countries', '/api/geo'];

function security(response) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) assert.equal(response.headers.get(key), value);
}

function uncached(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  security(response);
}

test('read-only APIs reject write methods before any dataset work and keep preflight', async () => {
  const env = datasetEnv([US]);
  for (const path of readPaths) {
    const response = await call(path, env, 'POST');
    uncached(response, 405);
    assert.equal(response.headers.get('Allow'), 'GET, HEAD, OPTIONS');
    const preflight = await call(path, env, 'OPTIONS');
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET, HEAD, OPTIONS');
    assert.equal(await preflight.text(), '');
    security(preflight);
  }
  assert.equal(env.ASSETS.fetch.mock.calls.length, 0);
});

test('unknown API paths never fall through to static assets or SPA', async () => {
  const env = datasetEnv([US]);
  for (const path of ['/api', '/api/no-such-route', '/api/holiday-info/cache-v2', '/api/holiday-info/cache-v3', '/api/holiday-info/cache-v4']) {
    const response = await call(path, env);
    uncached(response, 404);
    assert.deepEqual(await response.json(), { error: 'API endpoint not found.' });
  }
  assert.equal(env.ASSETS.fetch.mock.calls.length, 0);
});

test('year and subscription inputs are canonical and within the dataset range', async () => {
  for (const value of ['2024junk', '2024.5', '2024\n', ' 2024', '20240', '', '2036']) {
    assert.equal(parseYear(value), null, JSON.stringify(value));
  }
  assert.equal(parseYear('2024'), 2024);
  const env = datasetEnv([US]);
  for (const query of ['year=2024junk', 'year=2024.5', 'year=2024%0A', 'year=', 'year=2024&year=2025']) {
    for (const path of ['/api/holidays?', '/api/holidays/search?q=new&', '/api/holidays.ics?years=1&']) {
      uncached(await call(`${path}country=US&${query}`, env), 400);
    }
  }
  for (const query of ['year=2024&years=4', 'year=2024&years=0', 'year=2024&years=2junk', 'year=2024&years=2%0A', 'year=2024&years=', 'year=2024&years=1&years=2', 'year=2035&years=2']) {
    uncached(await call(`/api/holidays.ics?country=US&${query}`, env), 400);
  }
  assert.equal(env.ASSETS.fetch.mock.calls.length, 0);
});

test('search and country limits reject oversized or ambiguous inputs before reading shards', async () => {
  const env = datasetEnv([US]);
  const codes = 'US,GB,JP,CN,DE,FR,CA,AU,IN,KR,BR,MX,ES,IT,NL,SE,NO,FI,DK,IE,PT';
  for (const [path, limit] of [['/api/holidays?year=2024', 12], ['/api/holidays/search?q=new&year=2024', 20], ['/api/holidays.ics?year=2024&years=1', 5]]) {
    for (const query of ['country=', 'country=US&country=JP', 'country=US&countries=JP', 'countries=US,invalid', 'country=__proto__', `countries=${codes.split(',').slice(0, limit + 1).join(',')}`]) {
      uncached(await call(`${path}&${query}`, env), 400);
    }
  }
  for (const query of ['q=' + 'x'.repeat(151), 'q=new&q=year']) {
    uncached(await call(`/api/holidays/search?year=2024&country=US&${query}`, env), 400);
  }
  uncached(await call('/api/holidays?ignored=' + 'x'.repeat(4096), env), 414);
  assert.equal(env.ASSETS.fetch.mock.calls.length, 0);
});

test('national batches, search and GET/HEAD ICS keep complete success caching', async () => {
  const env = datasetEnv([US, JP]);
  const batch = await call('/api/holidays?year=2024&countries=us,JP,US', env);
  assert.equal(batch.status, 200);
  security(batch);
  assert.match(batch.headers.get('Cache-Control'), /public/);
  assert.equal(batch.headers.get('Access-Control-Allow-Origin'), '*');
  const body = await batch.json();
  assert.deepEqual(Object.keys(body.countries).sort(), ['JP', 'US']);
  const search = await call('/api/holidays/search?year=2024&countries=US,JP&q=new', env);
  assert.equal(search.status, 200);
  assert.equal((await search.json()).results.length, 2);
  const url = '/api/holidays.ics?year=2024&years=1&country=US';
  const feed = await call(url, env);
  assert.equal(feed.status, 200);
  security(feed);
  assert.match(feed.headers.get('Content-Type'), /text\/calendar/);
  assert.match(await feed.text(), /BEGIN:VCALENDAR/);
  const head = await call(url, env, 'HEAD');
  assert.equal(head.status, 200);
  for (const name of ['Content-Type', 'Content-Disposition', 'Cache-Control']) assert.equal(head.headers.get(name), feed.headers.get(name));
  assert.equal(await head.text(), '');
});

test('partial batches and search are not cached; ICS never succeeds with missing years', async () => {
  const env = datasetEnv([US]);
  for (const path of ['/api/holidays?year=2024&countries=US,JP', '/api/holidays/search?year=2024&countries=US,JP&q=new']) {
    const response = await call(path, env);
    uncached(response, 200);
    assert.equal((await response.json()).qualityByCountry.JP.status, 'unavailable');
  }
  const feed = await call('/api/holidays.ics?year=2024&years=2&country=US', env);
  uncached(feed, 503);
  assert.doesNotMatch(await feed.text(), /BEGIN:VCALENDAR/);
});

test('short valid search stays cheap and malformed region selection is still rejected', async () => {
  const env = datasetEnv([US]);
  const short = await call('/api/holidays/search?year=2024&country=US&q=n', env);
  uncached(short, 200);
  assert.equal((await short.json()).total, 0);
  uncached(await call('/api/holidays/search?year=2024&country=US&q=n&regionMode=invalid', env), 400);
  assert.equal(env.ASSETS.fetch.mock.calls.length, 0);
});

test('security headers cover the root and real 404s, and static rules match the Worker policy', async () => {
  const requests = [];
  const env = { ASSETS: { fetch: async request => {
    requests.push(request.method);
    return new URL(request.url).pathname === '/'
      ? new Response('<html>App</html>', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=0' } })
      : new Response('missing', { status: 404 });
  } } };
  const response = await call('/', env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '<html>App</html>');
  security(response);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=0');
  const missing = await call('/shared-calendar', env);
  assert.equal(missing.status, 404);
  security(missing);
  const post = await call('/missing', env, 'POST');
  assert.equal(post.status, 404);
  assert.deepEqual(requests, ['GET', 'GET', 'POST']);
  const staticPolicy = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) assert.ok(staticPolicy.includes(`  ${key}: ${value}\n`));
});

test('geo remains non-cacheable and unexpected route exceptions never leak details', async () => {
  const req = new Request('https://example.com/api/geo');
  Object.defineProperty(req, 'cf', { value: { country: 'JP' } });
  const response = await worker.fetch(req, {}, {});
  uncached(response, 200);
  assert.deepEqual(await response.json(), { country: 'JP' });
  const bad = new Request('https://example.com/api/geo');
  Object.defineProperty(bad, 'cf', { get() { throw new Error('fake-secret'); } });
  const failed = await worker.fetch(bad, {}, {});
  uncached(failed, 503);
  assert.doesNotMatch(await failed.text(), /fake-secret/);
});
