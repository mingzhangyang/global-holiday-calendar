import assert from 'node:assert/strict';
import { test } from 'vitest';
import worker from './index.js';
import { handleHolidayInfo } from './holiday-info.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

const US = shard('US', 2024, [holiday('2024-01-01', 'New Year')], 'United States');
const request = (language = 'en') => new Request('https://example.com/api/holiday-info', {
  method: 'POST', body: JSON.stringify({ holiday: 'New Year', country: 'US', countryCode: 'US', date: '2024-01-01', language })
});
const gemini = content => Response.json({ candidates: [{ content: { parts: [{ text: content }] } }] });
const zhipu = content => Response.json({ choices: [{ message: { content } }] });

// Sequential cache replay, not a model of cross-location atomicity.
async function withProviders(run) {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const originalNow = Date.now;
  const entries = new Map();
  const calls = [];
  const writes = [];
  const cache = {
    match: async key => entries.get(key.url)?.clone(),
    put: async (key, response) => { entries.set(key.url, response.clone()); writes.push(key.url); }
  };
  let now = originalNow();
  Date.now = () => now;
  globalThis.caches = { default: cache };
  const env = datasetEnv([US], { extra: {
    GEMINI_API_KEY: 'fake-gemini-key', ZHIPU_API_KEY: 'fake-id.fake-secret',
    HOLIDAY_INFO_RATE_LIMITER: { limit: async () => ({ success: true }) }
  } });
  const install = responder => { globalThis.fetch = async url => {
    const provider = String(url).includes('googleapis.com') ? 'gemini' : 'zhipu';
    calls.push(provider);
    return responder(provider);
  }; };
  try {
    await run({ env, install, calls, writes, advance: ms => { now += ms; } });
  } finally {
    Date.now = originalNow;
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
}

test('429 cooldown skips the primary without spending its budget; cached content remains available', async () => {
  await withProviders(async ({ env, install, calls, writes, advance }) => {
    install(provider => provider === 'gemini' ? new Response('fake-private-text', { status: 429 }) : zhipu('fallback'));
    assert.equal((await handleHolidayInfo(request(), env)).status, 200);
    assert.deepEqual(calls, ['gemini', 'zhipu']);
    const cached = await handleHolidayInfo(request(), env);
    assert.equal(cached.headers.get('X-Cache-Hit'), 'true');
    assert.deepEqual(await cached.json(), { background: 'fallback' });
    const next = await handleHolidayInfo(request('fr'), env);
    assert.equal(next.status, 200);
    assert.deepEqual(calls, ['gemini', 'zhipu', 'zhipu']);
    assert.equal(writes.filter(url => url.includes('/ai-budget')).length, 3);
    install(provider => provider === 'gemini' ? gemini('recovered') : zhipu('unexpected'));
    advance(61000);
    assert.deepEqual(await (await handleHolidayInfo(request('de'), env)).json(), { background: 'recovered' });
    assert.deepEqual(calls, ['gemini', 'zhipu', 'zhipu', 'gemini']);
  });
});

test('two failed providers cool independently; no attempts or spend while both cool, calendar remains available', async () => {
  await withProviders(async ({ env, install, calls, writes, advance }) => {
    install(provider => new Response('fake-private-text', { status: provider === 'gemini' ? 429 : 503 }));
    assert.equal((await handleHolidayInfo(request(), env)).status, 502);
    assert.deepEqual(calls, ['gemini', 'zhipu']);
    const denied = await handleHolidayInfo(request('fr'), env);
    assert.equal(denied.status, 503);
    assert.equal(denied.headers.get('Retry-After'), '30');
    assert.equal(denied.headers.get('Cache-Control'), 'no-store');
    assert.doesNotMatch(await denied.text(), /fake-private-text/);
    assert.equal(calls.length, 2);
    assert.equal(writes.filter(url => url.includes('/ai-budget')).length, 2);
    const ordinary = await worker.fetch(new Request('https://example.com/api/holidays?country=US&year=2024'), env, {});
    assert.equal(ordinary.status, 200);
    assert.equal(calls.length, 2);
    advance(31000);
    install(provider => provider === 'zhipu' ? zhipu('fallback recovered') : gemini('unexpected'));
    assert.deepEqual(await (await handleHolidayInfo(request('ja'), env)).json(), { background: 'fallback recovered' });
    assert.deepEqual(calls, ['gemini', 'zhipu', 'zhipu']);
  });
});

test('content safety and token truncation are not provider-wide failures', async () => {
  await withProviders(async ({ env, install, calls, writes }) => {
    install(() => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }));
    assert.equal((await handleHolidayInfo(request(), env)).status, 502);
    assert.deepEqual(calls, ['gemini']);
    assert.equal(writes.filter(url => url.includes('/ai-cooldown')).length, 0);
    install(provider => provider === 'gemini'
      ? Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'partial' }] } }] })
      : zhipu('complete'));
    assert.deepEqual(await (await handleHolidayInfo(request('fr'), env)).json(), { background: 'complete' });
    assert.deepEqual(calls, ['gemini', 'gemini', 'zhipu']);
    assert.equal(writes.filter(url => url.includes('/ai-cooldown')).length, 0);
  });
});
