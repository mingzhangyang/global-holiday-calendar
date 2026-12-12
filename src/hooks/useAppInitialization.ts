import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toCountryCodes } from '../services/countryService';
import { getUserDefaultCountry } from '../services/locationService';
import { useI18n } from './useI18n';

const SUPPORTED_LANGUAGE_CODES = ['en', 'fr', 'de', 'es', 'zh-CN', 'zh-TW', 'ja', 'ko'];
const SELECTED_COUNTRIES_STORAGE_KEY = 'selectedCountries';

function readQueryParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

function getInitialCountriesFromUrl(): string[] | null {
  const countriesParam = readQueryParam('countries');
  if (!countriesParam) {
    const sharedCountry = readQueryParam('holiday') && readQueryParam('date') ? readQueryParam('country') : null;
    const codes = sharedCountry ? toCountryCodes([sharedCountry]) : [];
    return codes.length ? codes : null;
  }

  const codes = toCountryCodes(countriesParam.split(','));
  return codes.length > 0 ? codes : null;
}

function getInitialLanguageFromUrl(): string | null {
  const langParam = readQueryParam('lang');
  return langParam && SUPPORTED_LANGUAGE_CODES.includes(langParam) ? langParam : null;
}

/**
 * Read stored country preferences, converting the display names written by
 * releases before the ISO-code migration.
 */
function getStoredCountries(): string[] | null {
  if (typeof window === 'undefined') return null;

  try {
    const saved = window.localStorage.getItem(SELECTED_COUNTRIES_STORAGE_KEY);
    if (saved === null) return null;
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return null;

    // An explicit empty selection is a preference, not a first visit.
    const codes = toCountryCodes(parsed);
    return parsed.length === 0 || codes.length > 0 ? codes : null;
  } catch (error) {
    console.error('Error loading saved countries:', error);
    return null;
  }
}

function persistCountries(countries: string[]): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(SELECTED_COUNTRIES_STORAGE_KEY, JSON.stringify(countries));
  } catch (error) {
    console.error('Error saving countries to localStorage:', error);
  }
}

export function useAppInitialization() {
  const initialCountriesFromUrl = useMemo(() => getInitialCountriesFromUrl(), []);
  const initialLanguageFromUrl = useMemo(() => getInitialLanguageFromUrl(), []);
  const hasInitializedDefaults = useRef(false);
  const userSelectedCountries = useRef(false);
  const [initialStoredCountries] = useState(getStoredCountries);
  const hasCountryPreference = initialCountriesFromUrl !== null || initialStoredCountries !== null;
  const { detectLanguage, changeLanguage } = useI18n();

  const [selectedCountries, setSelectedCountries] = useState(
    () => initialCountriesFromUrl ?? initialStoredCountries ?? []
  );
  const [isLoadingLocation, setIsLoadingLocation] = useState(!hasCountryPreference);
  const [locationDetected, setLocationDetected] = useState(false);

  const updateSelectedCountries = useCallback((countries: string[]) => {
    const codes = toCountryCodes(countries);
    userSelectedCountries.current = true;
    setIsLoadingLocation(false);
    setLocationDetected(false);
    setSelectedCountries(codes);
    persistCountries(codes);
  }, []);

  useEffect(() => {
    if (hasInitializedDefaults.current) return;
    hasInitializedDefaults.current = true;

    const applyDetectedCountry = (code: string | null) => {
      // A late geo result must never undo a manual selection, even when
      // storage is blocked or the visitor has deliberately selected nothing.
      if (!code || hasCountryPreference || userSelectedCountries.current) return;
      const codes = toCountryCodes([code]);
      if (!codes.length) return;
      setSelectedCountries(codes);
      persistCountries(codes);
      setLocationDetected(true);
    };

    const initializeDefaults = async () => {
      let defaultCountry: string | null = null;

      try {
        if (initialLanguageFromUrl) {
          await changeLanguage(initialLanguageFromUrl);
          // Explicit language and country preferences need no geolocation.
          if (hasCountryPreference || userSelectedCountries.current) return;
        }

        defaultCountry = await getUserDefaultCountry();

        applyDetectedCountry(defaultCountry);
      } catch (error) {
        console.error('Error initializing defaults:', error);
      } finally {
        setIsLoadingLocation(false);
      }

      if (!initialLanguageFromUrl) {
        await detectLanguage(defaultCountry);
      }
    };

    initializeDefaults();
  }, [changeLanguage, detectLanguage, hasCountryPreference, initialLanguageFromUrl]);

  return {
    selectedCountries,
    updateSelectedCountries,
    isLoadingLocation,
    locationDetected
  };
}
