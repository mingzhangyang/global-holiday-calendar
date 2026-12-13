// Shared, atomic language state for every React consumer.
import { useState, useCallback, useSyncExternalStore } from 'react';
import {
  getCurrentLanguage,
  getInitialLanguageFromUrl,
  updateCurrentLanguage,
  detectUserLanguage,
  getSupportedLanguages,
  getLanguageDisplayName,
  SUPPORTED_LANGUAGES
} from '../services/i18nService';
import { createLanguageStore } from '../services/languageStore';
import { t, getTranslations, loadLanguage, isLanguageLoaded } from '../locales/translations';
import type { TranslationValue } from '../locales/translations';

const languageStore = createLanguageStore({
  isSupported: language => Object.hasOwn(SUPPORTED_LANGUAGES, language),
  isLoaded: isLanguageLoaded,
  load: loadLanguage,
  persist: updateCurrentLanguage
});

// Capture the original URL before the app begins synchronizing filter state.
// On a cold start, English is the committed language until the requested
// pack is ready. React always receives a different committed locale on success.
const initialUrlLanguage = getInitialLanguageFromUrl();
void languageStore.requestLanguage(
  initialUrlLanguage ?? getCurrentLanguage(),
  initialUrlLanguage ? 'explicit' : 'initial'
);

function useLanguageState() {
  return useSyncExternalStore(
    languageStore.subscribe,
    languageStore.getSnapshot,
    languageStore.getSnapshot
  );
}

async function detectLanguage(countryCode: string | null = null): Promise<string> {
  try {
    const detected = await detectUserLanguage(countryCode);
    await languageStore.requestLanguage(detected, 'automatic');
  } catch (error) {
    console.error('Error detecting language:', error);
  }
  return languageStore.getSnapshot().language;
}

export function useTranslation() {
  const { language, pendingLanguage, failedLanguage } = useLanguageState();
  const translate = useCallback(
    (key: string, params: Record<string, string | number> = {}): TranslationValue =>
      t(key, params, language),
    [language]
  );
  return {
    t: translate,
    language,
    pendingLanguage,
    failedLanguage,
    translations: getTranslations(language)
  };
}

export function useI18n() {
  const { t: translate, language, pendingLanguage, failedLanguage, translations } = useTranslation();
  return {
    language,
    isLoading: pendingLanguage !== null,
    pendingLanguage,
    failedLanguage,
    translate,
    changeLanguage: languageStore.requestLanguage,
    detectLanguage,
    translations,
    supportedLanguages: getSupportedLanguages(),
    getLanguageDisplayName
  };
}

export function useLanguageSelector() {
  const { language, changeLanguage, isLoading, failedLanguage, supportedLanguages, getLanguageDisplayName } = useI18n();
  const [isOpen, setIsOpen] = useState(false);

  const handleLanguageSelect = useCallback(async (selectedLanguage: string) => {
    // Keep the menu available for retry or another choice when loading fails.
    if (await changeLanguage(selectedLanguage)) setIsOpen(false);
  }, [changeLanguage]);

  const toggleSelector = useCallback(() => setIsOpen(previous => !previous), []);
  const closeSelector = useCallback(() => setIsOpen(false), []);

  return {
    currentLanguage: language,
    isOpen,
    isLoading,
    failedLanguage,
    supportedLanguages,
    getLanguageDisplayName,
    handleLanguageSelect,
    toggleSelector,
    closeSelector
  };
}
