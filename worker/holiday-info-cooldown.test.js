import assert from 'node:assert/strict';
import { test } from 'vitest';
import worker from './index.js';
import { handleHolidayInfo } from './holiday-info.js';
import { aiText, datasetEnv, holiday, inPromptLanguage, shard } from './test-helpers.js';

const US = shard('US', 2024, [holiday('2024-01-01', 'New Year')], 'United States');
const request = (language = 'en') => new Request('https://example.com/api/holiday-info', {
  method: 'POST', body: JSON.stringify({ holiday: 'New Year', country: 'US', countryCode: 'US', date: '2024-01-01', language })
});
const PRIMARY = '@cf/zai-org/glm-4.7-flash';
// Short test strings stand for answers in the required format.
const fmt = text => (typeof text === 'string' && text ? aiText(text) : text);
const chat = (content, finish_reason = 'stop') => ({ choices: [{ message: { content: fmt(content) }, finish_reason }] });
const native = response => ({ response: fmt(response), usage: { completion_tokens: 100 } });
const fail = message => { throw new Error(message); };
const json = async response => (await response.json()).background;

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
    AI: { run: async (model, inputs) => {
      const which = model === PRIMARY ? 'primary' : 'fallback';
      calls.push(which);
      return inPromptLanguage(await responder(which), inputs);
    } },
    HOLIDAY_INFO_RATE_LIMITER: { limit: async () => ({ success: true }) }
  } });
  const install = next => { responder = next; };
  try {
    await run({ env, install, calls, writes, advance: ms => { now += ms; }, at: ms => { now = ms; } });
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
    assert.equal(await json(cached), aiText('fallback'));
    const next = await handleHolidayInfo(request('fr'), env);
    assert.equal(next.status, 200);
    assert.equal(await json(next), aiText('fallback', 'fr'));
    assert.deepEqual(calls, ['primary', 'fallback', 'fallback']);
    assert.equal(writes.filter(url => url.includes('/ai-budget')).length, 3);
    install(which => which === 'primary' ? chat('recovered') : native('unexpected'));
    advance(61000);
    assert.equal(await json(await handleHolidayInfo(request('de'), env)), aiText('recovered', 'de'));
    assert.deepEqual(calls, ['primary', 'fallback', 'fallback', 'primary']);
  });
});

test('two failed models cool independently; no attempts or spend while both cool, calendar remains available', async () => {
  await withModels(async ({ env, install, calls, writes, advance }) => {
    install(which => fail(which === 'primary' ? '3040: Capacity temporarily exceeded' : '5000: fake-private-text'));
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
    assert.equal(await json(await handleHolidayInfo(request('ja'), env)), aiText('fallback recovered', 'ja'));
    assert.deepEqual(calls, ['primary', 'fallback', 'fallback']);
  });
});

test('content filtering, truncation and malformed answers are not model-wide failures', async () => {
  await withModels(async ({ env, install, calls, writes }) => {
    install(() => chat('filtered', 'content_filter'));
    assert.equal((await handleHolidayInfo(request(), env)).status, 502);
    assert.deepEqual(calls, ['primary']);
    assert.equal(writes.filter(url => url.includes('/ai-cooldown')).length, 0);
    install(which => which === 'primary' ? chat('partial', 'length') : native('complete'));
    assert.equal(await json(await handleHolidayInfo(request('fr'), env)), aiText('complete', 'fr'));
    assert.deepEqual(calls, ['primary', 'primary', 'fallback']);
    install(which => which === 'primary'
      ? { choices: [{ message: { content: 'One sentence with no sections.' }, finish_reason: 'stop' }] }
      : native('formatted'));
    assert.equal(await json(await handleHolidayInfo(request('es'), env)), aiText('formatted', 'es'));
    assert.deepEqual(calls, ['primary', 'primary', 'fallback', 'primary', 'fallback']);
    assert.equal(writes.filter(url => url.includes('/ai-cooldown')).length, 0);
  });
});

test('binding-reported timeouts and aborts do not cool the model', async () => {
  await withModels(async ({ env, install, calls, writes }) => {
    install(which => which === 'primary' ? fail('3007: Request timeout') : fail('3008: Request was aborted'));
    assert.equal((await handleHolidayInfo(request(), env)).status, 502);
    assert.equal(writes.filter(url => url.includes('/ai-cooldown')).length, 0);
    install(() => chat('next visitor'));
    assert.equal(await json(await handleHolidayInfo(request('fr'), env)), aiText('next visitor', 'fr'));
    assert.deepEqual(calls, ['primary', 'fallback', 'primary']);
  });
});

test('an exhausted daily allocation (3036) is account-wide: no fallback, no model calls until 00:00 UTC, stored answers still served', async () => {
  await withModels(async ({ env, install, calls, writes, at }) => {
    at(Date.UTC(2026, 11, 15, 22, 0, 0));
    install(which => which === 'primary' ? chat('stored before') : native('unexpected'));
    assert.equal((await handleHolidayInfo(request(), env)).status, 200);
    install(() => fail('3036: You have used up your daily free allocation of 10,000 neurons'));
    const exhausted = await handleHolidayInfo(request('fr'), env);
    assert.equal(exhausted.status, 503);
    assert.equal(exhausted.headers.get('Retry-After'), String(2 * 60 * 60));
    assert.deepEqual(calls, ['primary', 'primary']);
    // Other models and languages are not tried while the marker holds.
    const later = await handleHolidayInfo(request('de'), env);
    assert.equal(later.status, 503);
    assert.deepEqual(calls, ['primary', 'primary']);
    assert.equal(writes.filter(url => url.includes('/ai-budget')).length, 2);
    // Cached answers keep working.
    assert.equal(await json(await handleHolidayInfo(request(), env)), aiText('stored before'));
    // After the reset, models are called again.
    at(Date.UTC(2026, 11, 16, 0, 0, 1));
    install(() => chat('new day'));
    assert.equal(await json(await handleHolidayInfo(request('de'), env)), aiText('new day', 'de'));
  });
});
