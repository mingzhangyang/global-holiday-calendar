import { useCallback, useEffect, useMemo } from 'react';
import { setRegionParams } from '../services/regionalCalendar';
import type { CalendarBasis } from '../types';

interface UrlState {
  language: string | null;
  languageUnsettled?: boolean;
  currentView: string;
  currentMonthKey: string;
  selectedCountries: string[];
  category?: string;
  jurisdiction?: string | null;
  calendarBasis?: CalendarBasis | null;
  invalidRegion?: boolean;
}

function createStateSearchParams({ language, currentView, currentMonthKey, selectedCountries, category, jurisdiction, calendarBasis }: UrlState): URLSearchParams {
  const params = new URLSearchParams();
  if (language) params.set('lang', language);
  params.set('view', currentView);
  params.set('month', currentMonthKey);

  if (selectedCountries.length > 0) {
    params.set('countries', selectedCountries.join(','));
  }

  if (category && category !== 'public') {
    params.set('category', category);
  }

  setRegionParams(params, jurisdiction, selectedCountries[0] ?? '', calendarBasis);
  return params;
}

/**
 * Keep the address bar in step with what is on screen, and construct state
 * URLs for sharing. These are not SEO canonical or hreflang URLs.
 */
export function useUrlStateSync({ language, languageUnsettled = false, currentView, currentMonthKey, selectedCountries, category, jurisdiction, calendarBasis, invalidRegion }: UrlState) {
  useEffect(() => {
    if (typeof window === 'undefined' || invalidRegion) return;

    // Preserve a startup URL preference (or its absence) during a pending
    // or failed pack load. Do not replace it with a temporary English fallback.
    const params = createStateSearchParams({
      language: languageUnsettled ? new URLSearchParams(window.location.search).get('lang') : language,
      currentView,
      currentMonthKey,
      selectedCountries,
      category,
      jurisdiction,
      calendarBasis
    });

    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
  }, [category, currentMonthKey, currentView, language, languageUnsettled, selectedCountries, jurisdiction, calendarBasis, invalidRegion]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://holidays.orangely.xyz';

  const canonicalUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://holidays.orangely.xyz/';
    return `${window.location.origin}${window.location.pathname}`;
  }, []);

  const buildLocalizedUrl = useCallback((langCode: string) => {
    const params = createStateSearchParams({
      language: langCode,
      currentView,
      currentMonthKey,
      selectedCountries,
      category,
      jurisdiction,
      calendarBasis
    });

    return `${origin}/?${params.toString()}`;
  }, [category, currentMonthKey, currentView, origin, selectedCountries, jurisdiction, calendarBasis]);

  return {
    canonicalUrl,
    buildLocalizedUrl
  };
}
