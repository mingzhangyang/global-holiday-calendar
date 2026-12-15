import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleHolidayInfo } from './holiday-info.js';
import { aiText, datasetEnv, holiday, shard } from './test-helpers.js';

const IN_2026 = shard('IN', 2026, [holiday('2026-08-15', 'Independence Day')], 'India');
const PRIMARY = '@cf/zai-org/glm-4.7-flash';
const partial = 'Non-empty background cut off mid-section';
// Short test strings stand for answers in the required format.
const fmt = text => (typeof text === 'string' && text ? aiText(text) : text);
const chat = (finish_reason, content = partial) => ({ choices: [{ finish_reason, message: { content: fmt(content) } }] });
const native = (completion_tokens, response = partial) => ({ response: fmt(response), usage: { completion_tokens } });
const request = () => new Request('https://example.com/api/holiday-info', {
  method: 'POST',
  body: JSON.stringify({ holiday: 'Diwali (Deepavali)', country: 'India', countryCode: 'IN', date: '2026-11-08', language: 'en' })
});

function makeEnv(run, extra = {}) {
  return datasetEnv([IN_2026], { extra: {
    HOLIDAY_INFO_RATE_LIMITER: { limit: vi.fn().mockResolvedValue({ success: true }) },
    AI: { run: vi.fn(run) },
    ...extra
  } });
}

describe('AI token limit regression', () => {
  let cache;
  const backgroundWrites = () => cache.put.mock.calls.filter(([key]) => key.url.includes('/cache-v5'));
  const budgetWrites = () => cache.put.mock.calls.filter(([key]) => key.url.includes('/ai-budget'));

  beforeEach(() => {
    const entries = new Map();
    cache = {
      match: vi.fn(async key => entries.get(key.url)?.clone()),
      put: vi.fn(async (key, response) => { entries.set(key.url, response.clone()); })
    };
    vi.stubGlobal('caches', { default: cache });
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['GLM finish_reason length', PRIMARY, () => chat('length')],
    ['Llama output at the token cap', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', () => native(4096)]
  ])('rejects %s partial text without caching it', async (_name, model, result) => {
    const env = makeEnv(async () => result(), { WORKERS_AI_MODEL: model, WORKERS_AI_FALLBACK_MODEL: '' });
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await handleHolidayInfo(request(), env);
      expect(response.status).toBe(502);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ error: 'Holiday background is temporarily unavailable.' });
    }
    expect(env.AI.run).toHaveBeenCalledTimes(2);
    expect(backgroundWrites()).toHaveLength(0);
    expect(budgetWrites()).toHaveLength(2);
  });

  it('rejects both truncated models while metering both attempts', async () => {
    const env = makeEnv(async model => model === PRIMARY ? chat('length') : native(4096));
    const response = await handleHolidayInfo(request(), env);
    expect(response.status).toBe(502);
    expect(env.AI.run).toHaveBeenCalledTimes(2);
    expect(backgroundWrites()).toHaveLength(0);
    expect(budgetWrites()).toHaveLength(2);
  });

  it('caches only a completed fallback, after charging both attempts', async () => {
    const env = makeEnv(async model => model === PRIMARY ? chat('length') : native(600, 'complete fallback'));
    const response = await handleHolidayInfo(request(), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ background: aiText('complete fallback') });
    expect(backgroundWrites()).toHaveLength(1);
    expect(await backgroundWrites()[0][1].json()).toEqual({ background: aiText('complete fallback') });
    expect(budgetWrites()).toHaveLength(2);
    expect(env.HOLIDAY_INFO_RATE_LIMITER.limit.mock.calls.map(([arg]) => arg.key)).toEqual([
      'holiday-info:ip:unknown', 'holiday-info:provider-attempts', 'holiday-info:provider-attempts'
    ]);
    const cached = await handleHolidayInfo(request(), env);
    expect(cached.headers.get('X-Cache-Hit')).toBe('true');
    expect(await cached.json()).toEqual({ background: aiText('complete fallback') });
    expect(env.AI.run).toHaveBeenCalledTimes(2);
  });

  it('does not bypass the budget limit after truncation', async () => {
    const match = cache.match;
    let initial = true;
    cache.match = vi.fn(async key => {
      if (initial && key.url.includes('/ai-budget')) { initial = false; return new Response('399'); }
      return match(key);
    });
    const env = makeEnv(async () => chat('length'));
    const response = await handleHolidayInfo(request(), env);
    expect(response.status).toBe(429);
    expect(env.AI.run).toHaveBeenCalledTimes(1);
    expect(backgroundWrites()).toHaveLength(0);
    expect(budgetWrites()).toHaveLength(1);
  });

  it('still accepts a normally completed GLM background', async () => {
    const env = makeEnv(async () => chat('stop', 'complete GLM'));
    const response = await handleHolidayInfo(request(), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ background: aiText('complete GLM') });
    expect(backgroundWrites()).toHaveLength(1);
  });
});
