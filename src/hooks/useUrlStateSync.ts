import { useCallback, useEffect, useMemo } from 'react';
import { setRegionParams } from '../services/regionalCalendar';

interface UrlState {
  language: string;
  currentView: string;
  currentMonthKey: string;
  selectedCountries: string[];
  category?: string;
  jurisdiction?: string | null;
  invalidRegion?: boolean;
}

function createStateSearchParams({ language, currentView, currentMonthKey, selectedCountries, category, jurisdiction }: UrlState): URLSearchParams {
  const params = new URLSearchParams();
  params.set('lang', language);
  params.set('view', currentView);
  params.set('month', currentMonthKey);

  if (selectedCountries.length > 0) {
    params.set('countries', selectedCountries.join(','));
  }

  if (category && category !== 'public') {
    params.set('category', category);
  }

  setRegionParams(params, jurisdiction, selectedCountries[0] ?? '');
  return params;
}

/**
 * Keep the address bar in step with what is on screen, and construct state
 * URLs for sharing. These are not SEO canonical or hreflang URLs.
 */
export function useUrlStateSync({ language, currentView, currentMonthKey, selectedCountries, category, jurisdiction, invalidRegion }: UrlState) {
  useEffect(() => {
    if (typeof window === 'undefined' || invalidRegion) return;

    const params = createStateSearchParams({
      language,
      currentView,
      currentMonthKey,
      selectedCountries,
      category,
      jurisdiction
    });

    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
  }, [category, currentMonthKey, currentView, language, selectedCountries, jurisdiction, invalidRegion]);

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
      jurisdiction
    });

    return `${origin}/?${params.toString()}`;
  }, [category, currentMonthKey, currentView, origin, selectedCountries, jurisdiction]);

  return {
    canonicalUrl,
    buildLocalizedUrl
  };
}
