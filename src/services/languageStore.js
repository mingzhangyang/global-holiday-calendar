// @ts-check
// H6.1: the external store publishes a locale only after its pack is available.

/** @typedef {{language: string, pendingLanguage: string | null, failedLanguage: string | null}} LanguageSnapshot */
/**
 * @param {{isSupported: (language: string) => boolean,
 * isLoaded: (language: string) => boolean,
 * load: (language: string) => Promise<unknown>,
 * persist: (language: string) => unknown}} dependencies
 */
export function createLanguageStore({isSupported, isLoaded, load, persist}) {
  /** @type {LanguageSnapshot} */
  let snapshot = { language: 'en', pendingLanguage: null, failedLanguage: null };
  /** @type {Set<() => void>} */
  const listeners = new Set();
  let sequence = 0;
  let explicitSelection = false;

  /** @param {LanguageSnapshot} next */
  function publish(next) {
    if (next.language === snapshot.language &&
        next.pendingLanguage === snapshot.pendingLanguage &&
        next.failedLanguage === snapshot.failedLanguage) return;
    snapshot = next;
    listeners.forEach(listener => listener());
  }

  /**
   * Only the most recent valid request may commit. A manual choice (including
   * a shared URL) outranks any later automatic detection, even when storage
   * is blocked or the manual pack fails to load.
   * @param {string} language
   * @param {'explicit' | 'initial' | 'automatic'} source
   * @returns {Promise<boolean>}
   */
  async function requestLanguage(language, source = 'explicit') {
    if (!isSupported(language)) return false;
    if (source === 'explicit') explicitSelection = true;
    else if (explicitSelection) return false;
    const request = ++sequence;

    if (!isLoaded(language)) {
      publish({ ...snapshot, pendingLanguage: language, failedLanguage: null });
      try {
        await load(language);
      } catch {
        // The loader may reject, or return its English fallback. Check the
        // actual loaded-pack registry before accepting either outcome.
      }
    }
    if (request !== sequence) return false;
    if (!isLoaded(language)) {
      publish({ ...snapshot, pendingLanguage: null, failedLanguage: language });
      return false;
    }

    if (source === 'explicit' || (source === 'automatic' && language !== snapshot.language)) {
      persist(language);
    }
    publish({ language, pendingLanguage: null, failedLanguage: null });
    return true;
  }

  return {
    getSnapshot: () => snapshot,
    /** @param {() => void} listener */
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    requestLanguage
  };
}
