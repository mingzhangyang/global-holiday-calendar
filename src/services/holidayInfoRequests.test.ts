import assert from 'node:assert/strict';
import { test } from 'vitest';
import { fetchHolidayInfo } from './holidayApi';

const identity = { countryCode: 'US', date: '2024-01-01' };

test('identical concurrent AI requests share one browser fetch and release after success', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  let finish!: (response: Response) => void;
  globalThis.fetch = () => {
    calls++;
    return new Promise<Response>(resolve => { finish = resolve; });
  };
  try {
    const first = fetchHolidayInfo('New Year', 'United States', 'en', identity);
    const second = fetchHolidayInfo('New Year', 'United States', 'en', identity);
    assert.equal(calls, 1);
    finish(Response.json({ background: 'background' }));
    assert.deepEqual(await Promise.all([first, second]), ['background', 'background']);
    const third = fetchHolidayInfo('New Year', 'United States', 'en', identity);
    assert.equal(calls, 2);
    finish(Response.json({ background: 'updated' }));
    assert.equal(await third, 'updated');
  } finally {
    globalThis.fetch = original;
  }
});

test('distinct AI date, language and country identities are not coalesced', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => Response.json({ background: String(++calls) });
  try {
    const results = await Promise.all([
      fetchHolidayInfo('New Year', 'United States', 'en', identity),
      fetchHolidayInfo('New Year', 'United States', 'en', { ...identity, date: '2025-01-01' }),
      fetchHolidayInfo('New Year', 'United States', 'fr', identity),
      fetchHolidayInfo('New Year', 'United States', 'en', { ...identity, countryCode: 'JP' })
    ]);
    assert.deepEqual(results, ['1', '2', '3', '4']);
  } finally {
    globalThis.fetch = original;
  }
});

test('failed requests release the in-flight slot so the visitor can retry', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => ++calls === 1 ? new Response('unavailable', { status: 503 }) : Response.json({ background: 'recovered' });
  try {
    const first = fetchHolidayInfo('New Year', 'United States', 'en', identity);
    const second = fetchHolidayInfo('New Year', 'United States', 'en', identity);
    assert.deepEqual(await Promise.all([first, second]), [null, null]);
    assert.equal(calls, 1);
    assert.equal(await fetchHolidayInfo('New Year', 'United States', 'en', identity), 'recovered');
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('browser deadline aborts the fetch and permits retry', async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  let sawDeadline = false;
  let signal: AbortSignal | null | undefined;
  // Accelerate only the application's exact 35-second deadline, not other timers.
  globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay === 35000) sawDeadline = true;
    return originalTimeout(callback, delay === 35000 ? 1 : delay, ...args);
  }) as typeof setTimeout;
  globalThis.fetch = (input, options) => {
    assert.equal(input, '/api/holiday-info');
    signal = options?.signal;
    return new Promise<Response>((resolve, reject) => {
      assert.ok(signal);
      signal.addEventListener('abort', () => reject(new Error('simulated abort')), { once: true });
      void resolve;
    });
  };
  try {
    assert.equal(await fetchHolidayInfo('New Year', 'United States', 'en', identity), null);
    assert.equal(sawDeadline, true);
    assert.ok(signal?.aborted);
    globalThis.fetch = async () => Response.json({ background: 'recovered' });
    assert.equal(await fetchHolidayInfo('New Year', 'United States', 'en', identity), 'recovered');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalTimeout;
  }
});
