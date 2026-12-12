import { afterEach, describe, expect, it, vi } from 'vitest';
import { getUserCountryFromLocation, getUserDefaultCountry } from './locationService';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('bounded default-country detection', () => {
  it('uses a successful geo response and clears its deadline', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ country: 'jp' }) });
    vi.stubGlobal('fetch', fetchMock);
    await expect(getUserCountryFromLocation()).resolves.toBe('JP');
    expect(fetchMock).toHaveBeenCalledWith('/api/geo', { signal: expect.any(AbortSignal) });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('falls back to browser language after an HTTP failure', async () => {
    vi.stubGlobal('navigator', { language: 'en-GB' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(getUserDefaultCountry()).resolves.toBe('GB');
  });

  it('aborts a stalled geo request at 2500 ms and falls back', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { language: 'fr-CA' });
    let aborted = false;
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      const signal = init?.signal;
      if (!signal) throw new Error('Expected a bounded request');
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        }, { once: true });
      });
    }));
    const result = getUserDefaultCountry();
    await vi.advanceTimersByTimeAsync(2499);
    expect(aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe('CA');
    expect(aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the same deadline while reading the response body', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { language: 'ja-JP' });
    let reading = false;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: () => new Promise((_resolve, reject) => {
        reading = true;
        const signal = init?.signal;
        if (!signal) throw new Error('Expected a bounded request');
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      })
    })));
    const result = getUserDefaultCountry();
    await vi.advanceTimersByTimeAsync(1);
    expect(reading).toBe(true);
    await vi.advanceTimersByTimeAsync(2499);
    await expect(result).resolves.toBe('JP');
    expect(vi.getTimerCount()).toBe(0);
  });
});
