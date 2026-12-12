import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleHolidayInfo } from './holiday-info.js';
import { datasetEnv, holiday, shard } from './test-helpers.js';

const IN_2026 = shard('IN', 2026, [holiday('2026-08-15', 'Independence Day')], 'India');
const gemini = { GEMINI_API_KEY: 'test-key' };
const zhipu = { ZHIPU_API_KEY: 'id.secret' };
const partial = 'Non-empty background cut off mid-section';
const geminiResult = (finishReason, text = partial) => Response.json({
  candidates: [{ finishReason, content: { parts: [{ text }] } }]
});
const zhipuResult = (finish_reason, content = partial) => Response.json({
  choices: [{ finish_reason, message: { content } }]
});
const request = () => new Request('https://example.com/api/holiday-info', {
  method: 'POST',
  body: JSON.stringify({ holiday: 'Diwali (Deepavali)', country: 'India', countryCode: 'IN', date: '2026-11-08', language: 'en' })
});

function makeEnv(secrets) {
  return datasetEnv([IN_2026], { extra: {
    HOLIDAY_INFO_RATE_LIMITER: { limit: vi.fn().mockResolvedValue({ success: true }) },
    ...secrets
  } });
}

describe('AI token limit regression', () => {
  let cache, fetchMock;
  const backgroundWrites = () => cache.put.mock.calls.filter(([key]) => key.url.includes('/cache-v2'));
  const budgetWrites = () => cache.put.mock.calls.filter(([key]) => key.url.includes('/ai-budget'));

  beforeEach(() => {
    const entries = new Map();
    cache = {
      match: vi.fn(async key => entries.get(key.url)?.clone()),
      put: vi.fn(async (key, response) => { entries.set(key.url, response.clone()); })
    };
    vi.stubGlobal('caches', { default: cache });
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['Gemini MAX_TOKENS', gemini, () => geminiResult('MAX_TOKENS')],
    ['Zhipu length', zhipu, () => zhipuResult('length')]
  ])('rejects %s partial text without caching it', async (_name, secrets, result) => {
    fetchMock.mockImplementation(async () => result());
    const env = makeEnv(secrets);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await handleHolidayInfo(request(), env);
      expect(response.status).toBe(502);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ error: 'Holiday background is temporarily unavailable.' });
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(backgroundWrites()).toHaveLength(0);
    expect(budgetWrites()).toHaveLength(2);
  });

  it('rejects both truncated providers while metering both attempts', async () => {
    fetchMock.mockImplementation(async url => String(url).includes('googleapis.com')
      ? geminiResult('MAX_TOKENS') : zhipuResult('length'));
    const response = await handleHolidayInfo(request(), makeEnv({ ...gemini, ...zhipu }));
    expect(response.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(backgroundWrites()).toHaveLength(0);
    expect(budgetWrites()).toHaveLength(2);
  });

  it('caches only a completed fallback, after charging both attempts', async () => {
    fetchMock.mockImplementation(async url => String(url).includes('googleapis.com')
      ? geminiResult('MAX_TOKENS') : zhipuResult('stop', 'complete fallback'));
    const env = makeEnv({ ...gemini, ...zhipu });
    const response = await handleHolidayInfo(request(), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ background: 'complete fallback' });
    expect(backgroundWrites()).toHaveLength(1);
    expect(await backgroundWrites()[0][1].json()).toEqual({ background: 'complete fallback' });
    expect(budgetWrites()).toHaveLength(2);
    expect(env.HOLIDAY_INFO_RATE_LIMITER.limit.mock.calls.map(([arg]) => arg.key)).toEqual([
      'holiday-info:ip:unknown', 'holiday-info:provider-attempts', 'holiday-info:provider-attempts'
    ]);
    const cached = await handleHolidayInfo(request(), env);
    expect(cached.headers.get('X-Cache-Hit')).toBe('true');
    expect(await cached.json()).toEqual({ background: 'complete fallback' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not bypass the budget limit after truncation', async () => {
    const match = cache.match;
    let initial = true;
    cache.match = vi.fn(async key => {
      if (initial && key.url.includes('/ai-budget')) { initial = false; return new Response('399'); }
      return match(key);
    });
    fetchMock.mockImplementation(async () => geminiResult('MAX_TOKENS'));
    const response = await handleHolidayInfo(request(), makeEnv({ ...gemini, ...zhipu }));
    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(backgroundWrites()).toHaveLength(0);
    expect(budgetWrites()).toHaveLength(1);
  });

  it('gives safety blocks precedence over a simultaneous token limit', async () => {
    fetchMock.mockImplementation(async () => Response.json({
      promptFeedback: { blockReason: 'SAFETY' },
      candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: partial }] } }]
    }));
    const response = await handleHolidayInfo(request(), makeEnv({ ...gemini, ...zhipu }));
    expect(response.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(backgroundWrites()).toHaveLength(0);
  });

  it('still accepts a normally completed Gemini background', async () => {
    fetchMock.mockImplementation(async () => geminiResult('STOP', 'complete Gemini'));
    const response = await handleHolidayInfo(request(), makeEnv(gemini));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ background: 'complete Gemini' });
    expect(backgroundWrites()).toHaveLength(1);
  });
});
