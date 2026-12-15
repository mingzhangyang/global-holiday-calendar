import assert from 'node:assert/strict';
import { test } from 'vitest';
import worker from './index.js';
import { handleHolidayInfo } from './holiday-info.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

const US = shard('US', 2024, [holiday('2024-01-01', 'New Year')], 'United States');
const request = (language = 'en') => new Request('https://example.com/api/holiday-info', {
  method: 'POST', body: JSON.stringify({ holiday: 'New Year', country: 'US', countryCode: 'US', date: '2024-01-01', language })
});
const PRIMARY = '@cf/zai-org/glm-4.7-flash';
const chat = (content, finish_reason = 'stop') => ({ choices: [{ message: { content }, finish_reason }] });
const native = response => ({ response, usage: { completion_tokens: 100 } });
const fail = message => { throw new Error(message); };

// Sequential cache replay, not a model of cross-location atomicity.
async function withModels(run) {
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
  let responder = () => fail('no responder');
  const env = datasetEnv([US], { extra: {
    AI: { run: async model => {
      const which = model === PRIMARY ? 'primary' : 'fallback';
      calls.push(which);
      return responder(which);
    } },
    HOLIDAY_INFO_RATE_LIMITER: { limit: async () => ({ success: true }) }
  } });
  const install = next => { responder = next; };
  try {
    await run({ env, install, calls, writes, advance: ms => { now += ms; } });
  } finally {
    Date.now = originalNow;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
}

test('capacity cooldown skips the primary without spending its budget; cached content remains available', async () => {
  await withModels(async ({ env, install, calls, writes, advance }) => {
    install(which => which === 'primary' ? fail('3040: Capacity temporarily exceeded') : native('fallback'));
    assert.equal((await handleHolidayInfo(request(), env)).status, 200);
    assert.deepEqual(calls, ['primary', 'fallback']);
    const cached = await handleHolidayInfo(request(), env);
    assert.equal(cached.headers.get('X-Cache-Hit'), 'true');
    assert.deepEqual(await cached.json(), { background: 'fallback' });
    const next = await handleHolidayInfo(request('fr'), env);
    assert.equal(next.status, 200);
    assert.deepEqual(calls, ['primary', 'fallback', 'fallback']);
    assert.equal(writes.filter(url => url.includes('/ai-budget')).length, 3);
    install(which => which === 'primary' ? chat('recovered') : native('unexpected'));
    advance(61000);
    assert.deepEqual(await (await handleHolidayInfo(request('de'), env)).json(), { background: 'recovered' });
    assert.deepEqual(calls, ['primary', 'fallback', 'fallback', 'primary']);
  });
});

test('two failed models cool independently; no attempts or spend while both cool, calendar remains available', async () => {
  await withModels(async ({ env, install, calls, writes, advance }) => {
    install(which => fail(which === 'primary' ? '4006: daily free allocation of 10,000 neurons used up' : '5000: fake-private-text'));
    assert.equal((await handleHolidayInfo(request(), env)).status, 502);
    assert.deepEqual(calls, ['primary', 'fallback']);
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
    install(which => which === 'fallback' ? native('fallback recovered') : chat('unexpected'));
    assert.deepEqual(await (await handleHolidayInfo(request('ja'), env)).json(), { background: 'fallback recovered' });
    assert.deepEqual(calls, ['primary', 'fallback', 'fallback']);
  });
});

test('content filtering and token truncation are not model-wide failures', async () => {
  await withModels(async ({ env, install, calls, writes }) => {
    install(() => chat('filtered', 'content_filter'));
    assert.equal((await handleHolidayInfo(request(), env)).status, 502);
    assert.deepEqual(calls, ['primary']);
    assert.equal(writes.filter(url => url.includes('/ai-cooldown')).length, 0);
    install(which => which === 'primary' ? chat('partial', 'length') : native('complete'));
    assert.deepEqual(await (await handleHolidayInfo(request('fr'), env)).json(), { background: 'complete' });
    assert.deepEqual(calls, ['primary', 'primary', 'fallback']);
    assert.equal(writes.filter(url => url.includes('/ai-cooldown')).length, 0);
  });
});
