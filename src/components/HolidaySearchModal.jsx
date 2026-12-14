import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Calendar, MapPin, ArrowRight, Sparkles, Globe, Loader2 } from 'lucide-react';
import { useTranslation } from '../hooks/useI18n';
import { fetchHolidays, searchHolidays } from '../services/holidayApi';
import DataQualityNotice from './DataQualityNotice';
import { parseDateKey } from '../utils/dateUtils';
import { filterLocalHolidays, getSearchResultKey, getSupplementalLocalResults, getLocalSearchScopeLabel } from '../utils/holidaySearch';
import { getLocaleFromLanguage } from '../services/i18nService';
import { getHolidayColor } from '../utils/holidayColors';
import { getHolidayCountryLabel, getHolidayDisplayName } from '../utils/holidayDisplay';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useStableCountries } from '../hooks/useStableCountries';
import { SEARCH_COUNTRY_CODES } from '../../shared/search-countries.js';

// A stable empty array: `selectedCountries || []` would hand a new value to
// the memo below on every render.
const EMPTY_COUNTRIES = [];

/**
 * Search the countries the visitor selected. The wider search covers the
 * common-country list in shared/search-countries.js, not every country.
 */
const HolidaySearchModal = ({ isOpen, onClose, getFallbackFocus, onSelectHoliday, currentYear, selectedCountries, scope, jurisdiction, calendarBasis }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const normalizedTerm = searchTerm.trim().toLowerCase();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [localHolidays, setLocalHolidays] = useState([]);
  const [globalResults, setGlobalResults] = useState(null);
  const [isSearchingGlobally, setIsSearchingGlobally] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localQuality, setLocalQuality] = useState({});
  const [globalQuality, setGlobalQuality] = useState({});
  const [localError, setLocalError] = useState(false);
  const [globalError, setGlobalError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const globalRequest = useRef(null);
  const resultsRef = useRef(null);
  const containerRef = useFocusTrap(isOpen, onClose, getFallbackFocus);
  const { t, language } = useTranslation();
  const locale = getLocaleFromLanguage(language);
  const resultDateFormatter = useMemo(() => isOpen ? new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric'
  }) : null, [isOpen, locale]);

  const countries = useStableCountries(selectedCountries || EMPTY_COUNTRIES);

  useEffect(() => {
    if (!isOpen) return;

    setSearchTerm('');
    setSelectedIndex(0);
    setGlobalResults(null);
    return undefined;
  }, [isOpen]);

  // The focus trap focuses the input on open. Lock background scrolling
  // for this dialog just as for the holiday detail and About dialogs.
  useEffect(() => {
    if (!isOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [isOpen]);

  // The selected countries' year is already cached by the month views, so
  // opening search normally costs no requests at all.
  useEffect(() => {
    if (!isOpen) return undefined;

    if (countries.length === 0) {
      setLocalHolidays([]);
      setLocalQuality({});
      setLocalError(false);
      setLoading(false);
      return undefined;
    }

    let isActive = true;
    setLoading(true);
    setLocalHolidays([]);
    setLocalQuality({});
    setLocalError(false);

    fetchHolidays({ year: currentYear, countries, scope, jurisdiction, calendarBasis })
      .then(({ byCountry, qualityByCountry }) => {
        if (isActive) {
          setLocalHolidays(Object.values(byCountry).flat());
          setLocalQuality(qualityByCountry);
        }
      })
      .catch(error => {
        console.warn('Error loading search index:', error);
        if (isActive) setLocalError(true);
      })
      .finally(() => {
        if (isActive) setLoading(false);
      });

    return () => {
      isActive = false;
    };
  }, [isOpen, currentYear, countries, scope, jurisdiction, calendarBasis, retryToken]);

  // Filtering a cached index is local; only the explicit global action
  // requests the server. Match the current query immediately.
  const filteredHolidays = useMemo(
    () => filterLocalHolidays(localHolidays, normalizedTerm, language),
    [normalizedTerm, localHolidays, language]
  );

  // The Worker searches canonical names only, so a successful wider search
  // may omit local-language aliases and descriptions. Keep those matches
  // after the server results, without duplicating a canonical occurrence.
  const supplemental = useMemo(
    () => getSupplementalLocalResults(globalResults, filteredHolidays),
    [globalResults, filteredHolidays]
  );
  const results = useMemo(
    () => globalResults === null ? filteredHolidays : [...globalResults, ...supplemental],
    [globalResults, filteredHolidays, supplemental]
  );
  const localScopeLabel = getLocalSearchScopeLabel(language);

  const resetGlobalSearch = useCallback(() => {
    globalRequest.current?.abort();
    globalRequest.current = null;
    setSelectedIndex(0);
    setGlobalResults(null);
    setGlobalQuality({});
    setGlobalError(false);
    setIsSearchingGlobally(false);
  }, []);

  useEffect(() => {
    resetGlobalSearch();
    return () => globalRequest.current?.abort();
  }, [currentYear, scope, countries, isOpen, jurisdiction, resetGlobalSearch]);

  const handleSearchChange = (event) => {
    const value = event.target.value;
    // Clear old results/provenance and abort in the input event itself, not
    // a later effect: Enter or a pointer action must use the new query.
    if (value.trim().toLowerCase() !== normalizedTerm) resetGlobalSearch();
    setSearchTerm(value);
  };

  const handleGlobalSearch = useCallback(async () => {
    if (jurisdiction || normalizedTerm.length < 2) return;
    globalRequest.current?.abort();
    const controller = new AbortController();
    globalRequest.current = controller;
    setIsSearchingGlobally(true);
    try {
      const found = await searchHolidays(normalizedTerm, { year: currentYear, scope, signal: controller.signal });
      if (controller.signal.aborted) return;
      setGlobalResults(found.results);
      setGlobalQuality(found.qualityByCountry);
      setGlobalError(false);
      setSelectedIndex(0);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.warn('Global holiday search failed:', error);
      // Preserve the last response and its provenance for this search. On
      // the first failure, globalResults stays null and local matches remain.
      setGlobalError(true);
    } finally {
      if (!controller.signal.aborted) setIsSearchingGlobally(false);
    }
  }, [currentYear, normalizedTerm, scope, jurisdiction]);

  // Localized aliases are searched only in the selected-country index. A
  // successful canonical Worker response cannot certify that local coverage
  // is complete, even when there are no supplemental matches to display.
  const localIncomplete = localError || Object.values(localQuality).some(quality => quality.status !== 'complete');
  const globalIncomplete = globalError || Object.values(globalQuality).some(quality => quality.status !== 'complete');
  const incomplete = localIncomplete || globalIncomplete;
  const hasGlobalSearch = globalResults !== null || globalError;
  const retryLocalSearch = () => {
    setSelectedIndex(0);
    setRetryToken(token => token + 1);
  };
  const showLocalNotice = localIncomplete || Object.values(localQuality).some(quality => quality.officialScope);
  const showGlobalNotice = globalIncomplete || Object.values(globalQuality).some(quality => quality.officialScope);
  const globalScopeLabel = t('search.searchAllCountries', { count: SEARCH_COUNTRY_CODES.length });

  const handleItemClick = useCallback((holiday) => {
    onSelectHoliday({ holiday, date: parseDateKey(holiday.date) });
    onClose();
  }, [onSelectHoliday, onClose]);

  // Only the search input owns result-navigation shortcuts. Focused
  // buttons (including Retry and result rows) retain native activation.
  const handleSearchKeyDown = (event) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex(previous => (previous + 1) % (results.length || 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex(previous => (previous - 1 + results.length) % (results.length || 1));
    } else if (event.key === 'Enter' && results[selectedIndex]) {
      event.preventDefault();
      handleItemClick(results[selectedIndex]);
    }
  };

  useEffect(() => {
    resultsRef.current?.children[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, results]);

  if (!isOpen) return null;

  const canSearchGlobally = !jurisdiction && normalizedTerm.length >= 2 && !hasGlobalSearch;

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] flex max-h-dvh flex-col items-center bg-slate-950/60 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6 sm:pt-16 backdrop-blur-sm animate-fade-in-up"
      onClick={onClose}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('search.searchHolidays')}
        className="surface-card-strong flex min-h-0 max-h-full w-full max-w-xl flex-col overflow-hidden rounded-3xl shadow-2xl border border-slate-200/90 dark:border-slate-700/90"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Search Header Input */}
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-200/80 dark:border-slate-800 p-3 sm:gap-3 sm:p-4">
          <Search size={20} className="text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={searchTerm}
            onChange={handleSearchChange}
            onKeyDown={handleSearchKeyDown}
            placeholder={t('search.placeholder')}
            className="min-w-0 flex-1 bg-transparent text-base sm:text-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
            aria-label={t('search.placeholder')}
          />
          <button
            type="button"
            onClick={onClose}
            className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400"
            aria-label={t('common.close')}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[min(10rem,25dvh)] shrink-0 overflow-y-auto overscroll-contain">
          {showLocalNotice && <div role="group" aria-label={localScopeLabel}>
            {hasGlobalSearch && <p className="px-4 pt-2 text-xs font-semibold">{localScopeLabel}</p>}
            <DataQualityNotice qualityByCountry={localQuality} onRetry={retryLocalSearch} />
            {localError && <div role="alert" className="px-4 py-2 text-sm text-amber-700 dark:text-amber-300">
              {t('errors.holidaysUnavailable')} <button type="button" className="underline" onClick={retryLocalSearch}>{t('errors.retry')}</button>
            </div>}
          </div>}
          {showGlobalNotice && <div role="group" aria-label={globalScopeLabel}>
            <p className="px-4 pt-2 text-xs font-semibold">{globalScopeLabel}</p>
            <DataQualityNotice qualityByCountry={globalQuality} onRetry={handleGlobalSearch} />
            {globalError && <div role="alert" className="px-4 py-2 text-sm text-amber-700 dark:text-amber-300">
              {t('errors.holidaysUnavailable')} <button type="button" className="underline" onClick={handleGlobalSearch}>{t('errors.retry')}</button>
            </div>}
          </div>}
        </div>
        {/* Search Results List */}
        <div
          ref={resultsRef}
          className="min-h-0 max-h-80 overflow-y-auto overscroll-contain p-2 divide-y divide-slate-100 dark:divide-slate-800/60"
        >
          {(loading || isSearchingGlobally) && results.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-sm">
              <div className="animate-spin rounded-full h-6 w-6 border border-teal-500 border-t-transparent mx-auto mb-2" />
              <span>{t('calendar.loading')}</span>
            </div>
          ) : results.length === 0 ? (
            <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-sm">
              <Sparkles size={24} className="mx-auto mb-2 opacity-50 text-teal-500" aria-hidden="true" />
              <p>{t(incomplete ? 'quality.noConfirmedResults' : 'search.noResults')}</p>
            </div>
          ) : (
            results.map((holiday, index) => {
              const isSelected = index === selectedIndex;
              const date = parseDateKey(holiday.date);
              const formatted = Number.isNaN(date.getTime())
                ? date.toLocaleDateString(locale)
                : resultDateFormatter.format(date);

              return (
                <button
                  key={getSearchResultKey(holiday)}
                  type="button"
                  onClick={() => handleItemClick(holiday)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  className={`focus-ring w-full flex items-center justify-between gap-3 p-3 rounded-2xl text-left transition-all ${
                    isSelected
                      ? 'bg-teal-50/90 dark:bg-teal-950/60 text-teal-950 dark:text-teal-100 ring-1 ring-teal-200 dark:ring-teal-800'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: getHolidayColor(holiday) }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {getHolidayDisplayName(holiday, language)}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-1">
                          <MapPin size={12} aria-hidden="true" />
                          <span>{getHolidayCountryLabel(holiday, language)}</span>
                        </span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                          <Calendar size={12} aria-hidden="true" />
                          <span>{formatted}</span>
                        </span>
                        {globalResults !== null && index >= globalResults.length && (
                          <span className="font-medium">{localScopeLabel}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <ArrowRight
                    size={16}
                    className={`shrink-0 transition-transform ${
                      isSelected ? 'translate-x-0.5 text-teal-600 dark:text-teal-400' : 'opacity-0'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })
          )}
        </div>

        {/* Footer: scope hint and the opt-in worldwide search */}
        <div className="border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {canSearchGlobally ? (
            <button
              type="button"
              onClick={handleGlobalSearch}
              disabled={isSearchingGlobally}
              className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-slate-800 px-3 py-1 font-semibold text-teal-700 dark:text-teal-300 ring-1 ring-slate-200 dark:ring-slate-700 hover:bg-teal-50 dark:hover:bg-slate-700 disabled:opacity-60"
            >
              {isSearchingGlobally ? (
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              ) : (
                <Globe size={12} aria-hidden="true" />
              )}
              <span>{globalScopeLabel}</span>
            </button>
          ) : (
            <span>{jurisdiction ? t('region.searchOnly') : t('search.shortcutHint')}</span>
          )}
          <span className="font-semibold text-teal-600 dark:text-teal-400 shrink-0">
            {t('search.resultCount', { count: results.length })}
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default React.memo(HolidaySearchModal);
