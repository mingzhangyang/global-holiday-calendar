import assert from 'node:assert/strict';
import { afterEach, test } from 'vitest';
import { handleHolidayInfo } from './holiday-info.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

// Georgia observes its own "Washington's Birthday" on 24 December; the
// national day with the same name is in February.
const US = shard('US', 2024, [
  holiday('2024-02-19', "Washington's Birthday"),
  holiday('2024-12-24', "Washington's Birthday", { global: false, jurisdictions: ['US/GA'] })
], 'United States', ['US', 'US/GA']);

const request = date => new Request('https://example.com/api/holiday-info', {
  method: 'POST',
  body: JSON.stringify({ holiday: "Washington's Birthday", country: 'United States', countryCode: 'US', date, language: 'en' })
});

const originalFetch = globalThis.fetch;
const originalCaches = globalThis.caches;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
});

function setup() {
  const prompts = [];
  const cacheKeys = [];
  globalThis.caches = { default: {
    match: async () => undefined,
    put: async key => { cacheKeys.push(key.url); }
  } };
  globalThis.fetch = async (url, options) => {
    prompts.push(JSON.parse(options.body).contents[0].parts[0].text);
    return Response.json({ candidates: [{ content: { parts: [{ text: 'background' }] } }] });
  };
  const env = datasetEnv([US], { extra: {
    GEMINI_API_KEY: 'fake-gemini-key',
    HOLIDAY_INFO_RATE_LIMITER: { limit: async () => ({ success: true }) }
  } });
  return { env, prompts, cacheKeys };
}

test('a regional entry tells the model its date and subdivisions and gets its own cache entry', async () => {
  const { env, prompts, cacheKeys } = setup();
  assert.equal((await handleHolidayInfo(request('2024-12-24'), env)).status, 200);
  assert.match(prompts[0], /2024-12-24/);
  assert.match(prompts[0], /only in these subdivisions of United States: US\/GA/);
  const infoKey = cacheKeys.find(url => url.includes('/api/holiday-info/cache-v2'));
  assert.equal(new URL(infoKey).searchParams.get('regions'), 'US/GA');
});

test('the national entry keeps its existing cache key and no regional wording', async () => {
  const { env, prompts, cacheKeys } = setup();
  assert.equal((await handleHolidayInfo(request('2024-02-19'), env)).status, 200);
  assert.doesNotMatch(prompts[0], /subdivisions/);
  assert.match(prompts[0], /Keep the whole answer concise/);
  const infoKey = cacheKeys.find(url => url.includes('/api/holiday-info/cache-v2'));
  assert.equal(new URL(infoKey).searchParams.has('regions'), false);
});
