import assert from 'node:assert/strict';
import { afterEach, test } from 'vitest';
import { handleHolidayInfo } from './holiday-info.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

// Georgia observes its own "Washington's Birthday" on 24 December; the
// national day with the same name is in February.
const STATES = ['AK', 'AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'IA', 'ID'].map(code => `US/${code}`);
const MANY = Array.from({ length: 61 }, (_, i) => `US/R${String(i).padStart(2, '0')}`);
const US = shard('US', 2024, [
  holiday('2024-02-19', "Washington's Birthday"),
  holiday('2024-12-24', "Washington's Birthday", { global: false, jurisdictions: ['US/GA'] }),
  // Same name and same jurisdiction set on two dates in one year.
  holiday('2024-03-01', 'Repeated Day', { global: false, jurisdictions: ['US/GA'] }),
  holiday('2024-09-01', 'Repeated Day', { global: false, jurisdictions: ['US/GA'] }),
  holiday('2024-05-01', 'Wide Day', { global: false, jurisdictions: STATES }),
  holiday('2024-06-01', 'Very Wide Day', { global: false, jurisdictions: MANY })
], 'United States', ['US', ...STATES, ...MANY].sort());

const request = (name, date) => new Request('https://example.com/api/holiday-info', {
  method: 'POST',
  body: JSON.stringify({ holiday: name, country: 'United States', countryCode: 'US', date, language: 'en' })
});

const originalFetch = globalThis.fetch;
const originalCaches = globalThis.caches;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
});

// A cache that stores and replays, so a wrong shared key shows up as a hit.
function setup() {
  const prompts = [];
  const entries = new Map();
  globalThis.caches = { default: {
    match: async key => entries.get(key.url)?.clone(),
    put: async (key, response) => { entries.set(key.url, response.clone()); }
  } };
  globalThis.fetch = async (url, options) => {
    const prompt = JSON.parse(options.body).contents[0].parts[0].text;
    prompts.push(prompt);
    return Response.json({ candidates: [{ content: { parts: [{ text: `answer ${prompts.length}` }] } }] });
  };
  const env = datasetEnv([US], { extra: {
    GEMINI_API_KEY: 'fake-gemini-key',
    HOLIDAY_INFO_RATE_LIMITER: { limit: async () => ({ success: true }) }
  } });
  const infoKeys = () => [...entries.keys()].filter(url => url.includes('/api/holiday-info/cache-v3'));
  return { env, prompts, infoKeys };
}

const background = async (env, name, date) => (await (await handleHolidayInfo(request(name, date), env)).json()).background;

test('a regional entry tells the model its date and subdivisions and does not reuse the national answer', async () => {
  const { env, prompts, infoKeys } = setup();
  assert.equal(await background(env, "Washington's Birthday", '2024-02-19'), 'answer 1');
  assert.doesNotMatch(prompts[0], /subdivisions/);
  assert.match(prompts[0], /Keep the whole answer concise/);
  assert.equal(await background(env, "Washington's Birthday", '2024-12-24'), 'answer 2');
  assert.match(prompts[1], /2024-12-24/);
  assert.match(prompts[1], /only in these subdivisions of United States: US\/GA\./);
  // Reopening each one serves its own cached answer.
  assert.equal(await background(env, "Washington's Birthday", '2024-02-19'), 'answer 1');
  assert.equal(await background(env, "Washington's Birthday", '2024-12-24'), 'answer 2');
  assert.equal(prompts.length, 2);
  const regional = infoKeys().map(url => new URL(url).searchParams).find(params => params.get('date') === '2024-12-24');
  assert.equal(regional.get('regions'), 'US/GA');
});

test('same name and regions on two dates get separate cache entries', async () => {
  const { env, prompts, infoKeys } = setup();
  assert.equal(await background(env, 'Repeated Day', '2024-03-01'), 'answer 1');
  assert.equal(await background(env, 'Repeated Day', '2024-09-01'), 'answer 2');
  assert.equal(await background(env, 'Repeated Day', '2024-03-01'), 'answer 1');
  assert.match(prompts[1], /2024-09-01/);
  assert.deepEqual(infoKeys().map(url => new URL(url).searchParams.get('date')).sort(), ['2024-03-01', '2024-09-01']);
});

test('more than twelve subdivisions are all kept in the identity and the prompt claims no false exclusivity', async () => {
  const { env, prompts, infoKeys } = setup();
  assert.equal((await handleHolidayInfo(request('Wide Day', '2024-05-01'), env)).status, 200);
  assert.equal(new URL(infoKeys()[0]).searchParams.get('regions'), STATES.join(','));
  assert.match(prompts[0], /US\/ID/);
  assert.match(prompts[0], /only in these subdivisions/);
});

test('a bounded prompt list is marked partial while the cache identity keeps every subdivision', async () => {
  const { env, prompts, infoKeys } = setup();
  assert.equal((await handleHolidayInfo(request('Very Wide Day', '2024-06-01'), env)).status, 200);
  assert.equal(new URL(infoKeys()[0]).searchParams.get('regions'), MANY.join(','));
  assert.match(prompts[0], /observed in 61 subdivisions of United States, not nationwide/);
  assert.match(prompts[0], /\(partial list\)/);
  assert.doesNotMatch(prompts[0], /only in these subdivisions/);
  assert.doesNotMatch(prompts[0], /US\/R60/);
});
