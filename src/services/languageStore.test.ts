import { describe, expect, it, vi } from 'vitest';
import { createLanguageStore } from './languageStore';

function deferred() {
  let resolve!: () => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function fixture() {
  const loaded = new Set(['en']);
  const requests = new Map<string, ReturnType<typeof deferred>>();
  const persist = vi.fn();
  const store = createLanguageStore({
    isSupported: language => ['en', 'zh-CN', 'zh-TW', 'ja', 'fr'].includes(language),
    isLoaded: language => loaded.has(language),
    load: language => {
      const request = deferred();
      requests.set(language, request);
      return request.promise;
    },
    persist
  });
  function complete(language: string) {
    loaded.add(language);
    requests.get(language)!.resolve();
  }
  return { store, requests, persist, complete };
}

describe('H6.1 committed language store', () => {
  it('publishes a new committed snapshot after a saved pack loads, including to late subscribers', async () => {
    const { store, complete, persist } = fixture();
    const initial = store.getSnapshot();
    const loading = store.requestLanguage('zh-CN', 'initial');
    expect(store.getSnapshot()).toEqual({ language: 'en', pendingLanguage: 'zh-CN', failedLanguage: null });
    const changed = vi.fn();
    const unsubscribe = store.subscribe(changed);
    complete('zh-CN');
    await expect(loading).resolves.toBe(true);
    expect(store.getSnapshot()).not.toBe(initial);
    expect(store.getSnapshot()).toEqual({ language: 'zh-CN', pendingLanguage: null, failedLanguage: null });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(persist).not.toHaveBeenCalled();
    unsubscribe();
    await store.requestLanguage('en');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('does not commit or persist a resolved English fallback and allows retry', async () => {
    const { store, requests, complete, persist } = fixture();
    const first = store.requestLanguage('zh-CN');
    requests.get('zh-CN')!.resolve();
    await expect(first).resolves.toBe(false);
    expect(store.getSnapshot()).toEqual({ language: 'en', pendingLanguage: null, failedLanguage: 'zh-CN' });
    expect(persist).not.toHaveBeenCalled();
    const retry = store.requestLanguage('zh-CN');
    complete('zh-CN');
    await expect(retry).resolves.toBe(true);
    expect(store.getSnapshot().language).toBe('zh-CN');
    expect(store.getSnapshot().failedLanguage).toBeNull();
    expect(persist).toHaveBeenCalledExactlyOnceWith('zh-CN');
  });

  it('keeps the previous localized pack on a rejected request', async () => {
    const { store, requests, complete, persist } = fixture();
    const first = store.requestLanguage('zh-TW');
    complete('zh-TW');
    await first;
    const second = store.requestLanguage('ja');
    requests.get('ja')!.reject(new Error('offline'));
    await expect(second).resolves.toBe(false);
    expect(store.getSnapshot()).toEqual({ language: 'zh-TW', pendingLanguage: null, failedLanguage: 'ja' });
    expect(persist.mock.calls).toEqual([['zh-TW']]);
  });

  it('does not allow a slow older selection to overwrite a newer successful selection', async () => {
    const { store, complete, persist } = fixture();
    const older = store.requestLanguage('zh-CN');
    const newer = store.requestLanguage('ja');
    complete('ja');
    await expect(newer).resolves.toBe(true);
    complete('zh-CN');
    await expect(older).resolves.toBe(false);
    expect(store.getSnapshot().language).toBe('ja');
    expect(persist.mock.calls).toEqual([['ja']]);
  });

  it('does not resurrect a stale request when the newer choice fails', async () => {
    const { store, requests, complete, persist } = fixture();
    const older = store.requestLanguage('zh-CN');
    const newer = store.requestLanguage('ja');
    requests.get('ja')!.reject(new Error('offline'));
    await newer;
    complete('zh-CN');
    await older;
    expect(store.getSnapshot()).toEqual({ language: 'en', pendingLanguage: null, failedLanguage: 'ja' });
    expect(persist).not.toHaveBeenCalled();
  });

  it('choosing the committed language cancels a pending switch', async () => {
    const { store, complete, persist } = fixture();
    const older = store.requestLanguage('zh-CN');
    await expect(store.requestLanguage('en')).resolves.toBe(true);
    complete('zh-CN');
    await expect(older).resolves.toBe(false);
    expect(store.getSnapshot()).toEqual({ language: 'en', pendingLanguage: null, failedLanguage: null });
    expect(persist.mock.calls).toEqual([['en']]);
  });

  it('blocks late automatic detection after an explicit choice, even before it is loaded', async () => {
    const { store, complete, requests, persist } = fixture();
    const manual = store.requestLanguage('zh-CN');
    await expect(store.requestLanguage('fr', 'automatic')).resolves.toBe(false);
    expect(requests.has('fr')).toBe(false);
    complete('zh-CN');
    await manual;
    await expect(store.requestLanguage('fr', 'automatic')).resolves.toBe(false);
    expect(persist.mock.calls).toEqual([['zh-CN']]);
  });

  it('allows automatic detection to supersede an initial locale without overriding an explicit URL', async () => {
    const { store, complete, persist } = fixture();
    const initial = store.requestLanguage('zh-CN', 'initial');
    const automatic = store.requestLanguage('fr', 'automatic');
    complete('fr');
    await automatic;
    complete('zh-CN');
    await initial;
    expect(store.getSnapshot().language).toBe('fr');
    expect(persist.mock.calls).toEqual([['fr']]);
    await expect(store.requestLanguage('__proto__')).resolves.toBe(false);
  });
});
