import React, { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { Globe, Info, X, Search } from 'lucide-react';
import Calendar from './components/Calendar';
import HolidayListView from './components/HolidayListView';
import CountryFilter from './components/CountryFilter';
import RegionSelector from './components/RegionSelector';
import Legend from './components/Legend';
import LanguageLoadNotice from './components/LanguageLoadNotice';
import { useTheme } from './hooks/useTheme';
import SettingsMenu from './components/SettingsMenu';
import CategoryFilter from './components/CategoryFilter';
import HolidaySearchModal from './components/HolidaySearchModal';
import DataQualityNotice from './components/DataQualityNotice';
import UpcomingHolidayWidget from './components/UpcomingHolidayWidget';
import HolidayBreakdownWidget from './components/HolidayBreakdownWidget';
import CulturalTriviaWidget from './components/CulturalTriviaWidget';
import MobileBottomNav from './components/MobileBottomNav';
import Logo from './components/Logo';
import { useTranslation } from './hooks/useI18n';
import { useAppInitialization } from './hooks/useAppInitialization';
import { useUrlStateSync } from './hooks/useUrlStateSync';
import { useViewState } from './hooks/useViewState';
import { useSeo } from './hooks/useSeo';
import { useCountries } from './hooks/useCountries';
import { useMonthHolidays } from './hooks/useMonthHolidays';
import { useUpcomingHolidays } from './hooks/useUpcomingHolidays';
import { fetchHolidaysForCountry } from './services/holidayApi';
import { getCountryDisplayName, getCountryFlag, toCountryCode } from './services/countryService';
import { getScopeForCategory, matchesCategory } from './utils/categoryUtils';
import { getHolidayType } from './utils/holidayColors';
import { parseDateKey } from './utils/dateUtils';
import { resolveSharedHoliday } from './utils/calendarExport';
import { readRegionSelection, validRegion } from './services/regionalCalendar';

const AboutModal = lazy(() => import('./components/AboutModal'));
const HolidayModal = lazy(() => import('./components/HolidayModal'));

/**
 * Read a shared holiday link once, at module load — before the URL-sync
 * effect rewrites the address bar with the app's own state.
 */
const SHARED_HOLIDAY = (() => {
  if (typeof window === 'undefined') return null;

  const params = new URLSearchParams(window.location.search);
  const name = params.get('holiday')?.trim();
  const date = params.get('date')?.trim();
  const country = toCountryCode(params.get('country')?.trim() || params.get('countries')?.split(',')[0]?.trim());

  if (!name || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !country) {
    return null;
  }

  const region = readRegionSelection(params, params.has('countries') ? params.get('countries').split(',') : [country]);
  return { name, date, country, id: params.get('holidayId'), jurisdiction: region.path, basis: region.basis,
    invalid: region.invalid || (region.path && !validRegion(region.path, country)),
    scope: region.path ? getScopeForCategory(params.get('category') || 'public') : 'all' };
})();

function App() {
  const appearance = useTheme();
  const [classicPostcard, setClassicPostcard] = useState(() => {
    try {
      return window.localStorage.getItem('calendar-postcard') === 'classic';
    } catch {
      return false;
    }
  });

  const changePostcard = classic => {
    setClassicPostcard(classic);
    try {
      window.localStorage.setItem('calendar-postcard', classic ? 'classic' : 'monthly');
    } catch {
      // Keep the in-memory preference when storage is unavailable.
    }
  };

  const {
    selectedCountries,
    updateSelectedCountries,
    isLoadingLocation,
    locationDetected
  } = useAppInitialization();
  const { currentView, changeView, currentDate, setCurrentDate } = useViewState();
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const settingsRef = useRef(null);
  const desktopSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);
  const bottomNavRef = useRef(null);
  const [countryFilterFocusRequest, setCountryFilterFocusRequest] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState(() => {
    if (typeof window === 'undefined') return 'public';
    const category = new URLSearchParams(window.location.search).get('category');
    return ['all', 'public', 'cultural', 'astronomical'].includes(category) ? category : 'public';
  });
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeModalHoliday, setActiveModalHoliday] = useState(null);
  const [region, setRegion] = useState(() => readRegionSelection(new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search), selectedCountries));
  const [shareFailed, setShareFailed] = useState(false);
  const sharedCancelled = useRef(false);
  const invalidRegion = region.invalid || Boolean(region.path && (selectedCountries.length !== 1 || !validRegion(region.path, selectedCountries[0])));
  const jurisdiction = invalidRegion ? null : region.path;
  const calendarBasis = invalidRegion ? null : (region.basis ?? null);
  const dataCountries = invalidRegion ? [] : selectedCountries;
  const changeRegion = useCallback(path => {
    sharedCancelled.current = true;
    setShareFailed(false);
    setActiveModalHoliday(null);
    setIsSearchOpen(false);
    setRegion({ path, invalid: false });
  }, []);
  const changeBasis = useCallback(basis => {
    sharedCancelled.current = true;
    setShareFailed(false);
    setActiveModalHoliday(null);
    setIsSearchOpen(false);
    setRegion(previous => ({ path: previous.path, invalid: previous.invalid, ...(basis ? { basis } : {}) }));
    if (basis) setSelectedCategory('public');
  }, []);
  const changeCountries = useCallback(codes => {
    changeRegion(null);
    updateSelectedCountries(codes);
  }, [changeRegion, updateSelectedCountries]);
  const changeCategory = useCallback(category => {
    sharedCancelled.current = true;
    setShareFailed(false);
    setActiveModalHoliday(null);
    setIsSearchOpen(false);
    setSelectedCategory(category);
    // Extended inventory is not a single official basis. A deliberate
    // category change returns to the automatic regional calendar.
    if (category !== 'public') setRegion(previous => previous.basis ? { path: previous.path, invalid: previous.invalid } : previous);
  }, []);

  const { t, language, pendingLanguage, failedLanguage } = useTranslation();
  const countries = useCountries();

  // Only the categories beyond public holidays need the extended payload.
  const scope = getScopeForCategory(selectedCategory);

  // One month fetch for the whole screen: the calendar, the list and the
  // insight widgets all read this.
  const { holidaysByDate, qualityByCountry, loading, error, retry } = useMonthHolidays({
    year: currentDate.getFullYear(),
    month: currentDate.getMonth(),
    countries: dataCountries,
    scope,
    jurisdiction,
    calendarBasis
  });

  const incomplete = Object.values(qualityByCountry).some(quality => quality.status !== 'complete');
  const regionReviewHold = jurisdiction && selectedCountries.length === 1 && qualityByCountry[selectedCountries[0]]?.regionReview;
  const [qualityReloadToken, setQualityReloadToken] = useState(0);
  const upcoming = useUpcomingHolidays({ countries: dataCountries, scope, jurisdiction, calendarBasis, limit: 3, reloadToken: qualityReloadToken });
  const retryData = useCallback(() => {
    retry();
    setQualityReloadToken(token => token + 1);
  }, [retry]);

  // Explicit navigation/selection supersedes the one-shot shared-link lookup.
  // The automatic shared open uses the underlying setter, not these handlers.
  const cancelSharedHoliday = useCallback(() => {
    sharedCancelled.current = true;
    setShareFailed(false);
  }, []);

  const getSearchFallbackFocus = useCallback(() => {
    // A responsive layout change may hide the original search opener.
    const desktopSearch = desktopSearchRef.current;
    return desktopSearch?.getClientRects().length ? desktopSearch : mobileSearchRef.current;
  }, []);

  const getAboutFallbackFocus = useCallback(() => settingsRef.current, []);

  const handleOpenSearch = useCallback((fromShortcut = false) => {
    // Do not stack search above a detail or About dialog.
    if (activeModalHoliday || showAboutModal) return;
    // A shortcut from the disclosure must not leave focus on a control
    // that is about to unmount. A direct search activation restores its
    // own visible button; on mobile a settings shortcut restores the gear.
    if (!fromShortcut) {
      getSearchFallbackFocus()?.focus({ preventScroll: true });
    } else if (isSettingsOpen) {
      const desktopSearch = desktopSearchRef.current;
      const returnTarget = desktopSearch?.getClientRects().length ? desktopSearch : settingsRef.current;
      returnTarget?.focus({ preventScroll: true });
    }
    setIsSettingsOpen(false);
    cancelSharedHoliday();
    setIsSearchOpen(true);
  }, [activeModalHoliday, showAboutModal, isSettingsOpen, cancelSharedHoliday, getSearchFallbackFocus]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault();
        if (activeModalHoliday || showAboutModal) return;
        if (isSearchOpen) setIsSearchOpen(false);
        else handleOpenSearch(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModalHoliday, showAboutModal, isSearchOpen, handleOpenSearch]);

  // Opening the picker is explicit navigation intent, even if no month is selected.
  const prepareMonthPicker = useCallback(() => {
    if (activeModalHoliday || showAboutModal || isSearchOpen) return false;
    setIsSettingsOpen(false);
    cancelSharedHoliday();
    return true;
  }, [activeModalHoliday, showAboutModal, isSearchOpen, cancelSharedHoliday]);
  const navigateDate = useCallback(value => {
    setIsSettingsOpen(false);
    cancelSharedHoliday();
    setCurrentDate(value);
  }, [cancelSharedHoliday, setCurrentDate]);
  const openResolvedHoliday = useCallback(({ holiday, date }) => {
    // A late shared-link response can open a detail while settings has focus.
    // Preserve a mounted return target before removing the disclosure.
    if (settingsRef.current?.parentElement?.contains(document.activeElement)) {
      settingsRef.current.focus({ preventScroll: true });
    }
    setIsSettingsOpen(false);
    setCurrentDate(date);
    setActiveModalHoliday({ date, holidays: [holiday] });
  }, [setCurrentDate]);
  const openHoliday = useCallback(selection => {
    cancelSharedHoliday();
    openResolvedHoliday(selection);
  }, [cancelSharedHoliday, openResolvedHoliday]);

  const handleSelectDay = useCallback(({ date, holidays }) => {
    setIsSettingsOpen(false);
    cancelSharedHoliday();
    setActiveModalHoliday({ date, holidays });
  }, [cancelSharedHoliday]);

  const handleSelectUpcomingHoliday = useCallback((holiday) => {
    openHoliday({ holiday, date: parseDateKey(holiday.date) });
  }, [openHoliday]);

  // Resolve shared holiday links once the page is interactive.
  useEffect(() => {
    if (!SHARED_HOLIDAY) return undefined;

    let isActive = true;

    const openSharedHoliday = async () => {
      if (SHARED_HOLIDAY.invalid) {
        if (isActive && !sharedCancelled.current) setShareFailed(true);
        return;
      }
      const holidays = await fetchHolidaysForCountry(
        Number(SHARED_HOLIDAY.date.slice(0, 4)),
        SHARED_HOLIDAY.country,
        { scope: SHARED_HOLIDAY.scope, jurisdiction: SHARED_HOLIDAY.jurisdiction, calendarBasis: SHARED_HOLIDAY.basis }
      );

      const holiday = resolveSharedHoliday(holidays, SHARED_HOLIDAY);

      if (!isActive || sharedCancelled.current) return;
      if (!holiday) {
        setShareFailed(true);
        return;
      }

      openResolvedHoliday({ holiday, date: parseDateKey(holiday.date) });
    };

    openSharedHoliday().catch(error => {
      console.warn('Error opening shared holiday:', error);
      if (isActive && !sharedCancelled.current) setShareFailed(true);
    });

    return () => {
      isActive = false;
    };
  }, [openResolvedHoliday]);

  const handleBottomViewChange = view => {
    setIsSettingsOpen(false);
    changeView(view);
  };

  const handleOpenAboutModal = () => {
    // Opening About is explicit intent; a late shared-link response must
    // not open a second dialog over it.
    cancelSharedHoliday();
    setShowAboutModal(true);
    setIsSettingsOpen(false);
  };

  // Counted after the category filter, because the legend explains the grid:
  // the views render only holidays matching `selectedCategory`, so counting
  // the unfiltered month would put numbers beside swatches that have no dot.
  const typeCounts = useMemo(() => {
    const counts = {};
    Object.values(holidaysByDate)
      .flat()
      .filter(holiday => matchesCategory(holiday, selectedCategory))
      .forEach(holiday => {
        const type = getHolidayType(holiday);
        counts[type] = (counts[type] || 0) + 1;
      });
    return counts;
  }, [holidaysByDate, selectedCategory]);

  const selectionSummary = selectedCountries.length === 0
    ? t('listView.noCountriesSelected')
    : selectedCountries
        .slice(0, 3)
        .map(code => getCountryDisplayName(code, language))
        .join(', ') + (selectedCountries.length > 3 ? ` +${selectedCountries.length - 3}` : '');

  const currentMonthKey = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
  useUrlStateSync({
    language,
    languageUnsettled: Boolean(pendingLanguage || failedLanguage),
    currentView,
    currentMonthKey,
    selectedCountries,
    category: selectedCategory,
    jurisdiction,
    calendarBasis,
    invalidRegion
  });

  const qualityNotice = !loading && <DataQualityNotice qualityByCountry={qualityByCountry} onRetry={retryData} />;

  // These small lookups need no memoization. Always read the committed pack.
  const items = t('faq.items');
  const faqItems = Array.isArray(items) ? items : [];
  const months = t('calendar.months');
  const monthLabel = Array.isArray(months) ? months[currentDate.getMonth()] : '';

  useSeo(language);

  return (
    <div className={`app-shell min-h-screen text-slate-900 dark:text-slate-100 ${classicPostcard ? 'classic-postcard' : ''}`}>
      {/* One settings disclosure at every width; search moves to the bottom nav below lg. */}
      <header
        className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/92 dark:bg-slate-950/90 px-3 py-1.5 text-slate-900 dark:text-slate-100 backdrop-blur-xl sm:px-6 sm:py-2 md:px-8"
        role="banner"
      >
        <LanguageLoadNotice />
        <div className="mx-auto max-w-[76rem] relative z-10 flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3 py-1">
            <Logo
              size="medium"
              showText
              useImage
              logoFormat="svg"
              titleAs="h1"
              variant="light"
              className="min-w-0 text-left"
            />
          </div>

          <div className="flex shrink-0 items-center gap-2.5 py-1">
            <button
              ref={desktopSearchRef}
              type="button"
              onClick={() => handleOpenSearch()}
              className="focus-ring hidden lg:flex items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 py-2 text-sm text-slate-700 transition-all hover:bg-white dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
              aria-label={t('search.searchHolidays')}
            >
              <span className="flex items-center gap-2">
                <Search size={16} className="text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <span className="hidden xl:inline">{t('search.button')}</span>
              </span>
              <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                ⌘K
              </kbd>
            </button>
            <SettingsMenu
              isOpen={isSettingsOpen}
              onOpenChange={setIsSettingsOpen}
              triggerRef={settingsRef}
              bottomNavRef={bottomNavRef}
              currentView={currentView}
              onViewChange={changeView}
              appearance={appearance}
              classicPostcard={classicPostcard}
              onPostcardChange={changePostcard}
              onOpenAbout={handleOpenAboutModal}
            />
          </div>
        </div>
      </header>

      {showAboutModal && (
        <Suspense fallback={null}>
          <AboutModal isOpen={showAboutModal} onClose={() => setShowAboutModal(false)} getFallbackFocus={getAboutFallbackFocus} />
        </Suspense>
      )}

      {/* Main Content — bottom padding clears the mobile thumb-zone nav */}
      <main className="relative z-10 mx-auto max-w-7xl px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 sm:mb-5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="focus-ring inline-flex items-center gap-2 min-h-11 sm:min-h-9 text-teal-800 dark:text-teal-200 text-xs sm:text-sm font-semibold hover:underline mr-1"
              aria-controls="country-filter"
              onClick={() => setCountryFilterFocusRequest(value => value + 1)}
            >
              <Globe size={15} aria-hidden="true" />
              <span>{t('countryFilter.title')}</span>
            </button>

            {selectedCountries.length === 0 ? (
              <div className="pill-chip max-w-full border-amber-200/70 dark:border-amber-800/70 bg-amber-50/65 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs sm:text-sm">
                <Globe size={15} aria-hidden="true" />
                <span>{t('listView.noCountriesSelected')}</span>
              </div>
            ) : (
              selectedCountries.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => changeCountries(selectedCountries.filter(selected => selected !== code))}
                  className="group focus-ring flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-2 pr-1.5 py-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 hover:border-teal-500"
                  aria-label={t('navigation.removeCountry', { country: getCountryDisplayName(code, language) })}
                >
                  <span aria-hidden="true">{getCountryFlag(code)}</span>
                  <span className="truncate max-w-[10rem]">{getCountryDisplayName(code, language)}</span>
                  <X size={13} className="ml-0.5 text-slate-400 group-hover:text-red-500" aria-hidden="true" />
                </button>
              ))
            )}
          </div>

          <CategoryFilter
            selectedCategory={selectedCategory}
            onCategoryChange={changeCategory}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 sm:gap-5 lg:gap-6">
          {/* On phones the calendar comes first: filters and legend used to
              push it a full screen down. */}
          <aside
            className="order-2 lg:order-1 lg:col-span-1 space-y-4 sm:space-y-5 lg:sticky lg:top-24 self-start"
            aria-label={t('navigation.filters')}
          >
            <CountryFilter
              countries={countries}
              selectedCountries={selectedCountries}
              onCountriesChange={changeCountries}
              focusRequest={countryFilterFocusRequest}
              isLoadingLocation={isLoadingLocation}
              locationDetected={locationDetected}
            />

            <Legend typeCounts={incomplete ? null : typeCounts} />
          </aside>

          <section
            className="order-1 lg:order-2 lg:col-span-3 space-y-4 sm:space-y-5 min-w-0"
            id="main-view"
            aria-label={t('navigation.results')}
          >
            {!invalidRegion && (
              <p role="status" className="sr-only">
                {monthLabel} {currentDate.getFullYear()} · {selectionSummary} · {t(`categoryFilter.${selectedCategory}`)}
                {loading ? ` · ${t('calendar.loading')}` : ''}
              </p>
            )}
            <RegionSelector
              key={JSON.stringify([selectedCountries, invalidRegion])}
              country={selectedCountries.length === 1 ? selectedCountries[0] : null}
              year={currentDate.getFullYear()} scope={scope} jurisdiction={jurisdiction}
              invalid={invalidRegion} onChange={changeRegion}
              calendarBasis={calendarBasis} onBasisChange={changeBasis}
              quality={!loading && selectedCountries.length === 1 ? qualityByCountry[selectedCountries[0]] : undefined}
            />
            {shareFailed && <p role="alert" className="surface-card rounded-xl p-3 text-sm">{t('region.shareUnavailable')}</p>}
            {!invalidRegion && <>
            {jurisdiction && !loading && error && !regionReviewHold && <p role="alert" className="surface-card rounded-xl p-3 text-sm text-amber-800 dark:text-amber-200">{t('region.unavailable')}</p>}
            {incomplete && qualityNotice}
            {currentView === 'calendar' ? (
              <Calendar
                currentDate={currentDate}
                onCurrentDateChange={navigateDate}
                onBeforeMonthPickerOpen={prepareMonthPicker}
                monthHolidays={holidaysByDate}
                loading={loading}
                error={regionReviewHold ? null : error}
                onRetry={retryData}
                selectedCategory={selectedCategory}
                onSelectDay={handleSelectDay}
              />
            ) : (
              <HolidayListView
                currentDate={currentDate}
                onCurrentDateChange={navigateDate}
                onBeforeMonthPickerOpen={prepareMonthPicker}
                monthHolidays={holidaysByDate}
                loading={loading}
                error={regionReviewHold ? null : error}
                onRetry={retryData}
                hasSelection={selectedCountries.length > 0}
                incomplete={incomplete}
                selectedCategory={selectedCategory}
                onSelectDay={handleSelectDay}
              />
            )}

            {!incomplete && qualityNotice}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4 mb-2">
              <UpcomingHolidayWidget
                upcomingHolidays={upcoming.holidays}
                incomplete={upcoming.incomplete}
                loading={upcoming.loading}
                onSelectHoliday={handleSelectUpcomingHoliday}
              />
              {!loading && !incomplete && <HolidayBreakdownWidget
                monthHolidays={holidaysByDate}
                selectedCategory={selectedCategory}
                onSelectCategory={changeCategory}
              />}
              {!jurisdiction && <CulturalTriviaWidget
                monthHolidays={holidaysByDate}
                onSelectHoliday={openHoliday}
                currentDate={currentDate}
              />}
            </div>

            </>}
            {faqItems.length > 0 && (
              <section className="surface-card rounded-[28px] p-4 sm:p-6 animate-fade-in-up" aria-labelledby="faq-heading">
                <h2 id="faq-heading" className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('faq.title')}
                </h2>
                <div className="space-y-3">
                  {faqItems.map((item, index) => (
                    <details key={index} className="group rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 px-4 py-3 shadow-sm">
                      <summary className="cursor-pointer list-none font-medium text-slate-900 dark:text-white flex items-center justify-between gap-3">
                        <span>{item.question}</span>
                        <span className="text-slate-400 transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                      </summary>
                      <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.answer}
                      </p>
                    </details>
                  ))}
                </div>
              </section>
            )}
          </section>
        </div>
      </main>

      <HolidaySearchModal
        key={JSON.stringify([dataCountries, jurisdiction, scope, calendarBasis, currentDate.getFullYear()])}
        isOpen={isSearchOpen && !invalidRegion}
        onClose={() => setIsSearchOpen(false)}
        getFallbackFocus={getSearchFallbackFocus}
        onSelectHoliday={openHoliday}
        currentYear={currentDate.getFullYear()}
        selectedCountries={dataCountries}
        scope={scope}
        jurisdiction={jurisdiction}
        calendarBasis={calendarBasis}
      />

      {activeModalHoliday && !invalidRegion && (
        <Suspense fallback={null}>
          <HolidayModal
            date={activeModalHoliday.date}
            holidays={activeModalHoliday.holidays}
            onClose={() => setActiveModalHoliday(null)}
          />
        </Suspense>
      )}

      <MobileBottomNav
        viewMode={currentView}
        onViewModeChange={handleBottomViewChange}
        navRef={bottomNavRef}
        searchRef={mobileSearchRef}
        onOpenSearch={() => handleOpenSearch()}
        onJumpToday={() => navigateDate(new Date())}
      />

      {/* Footer */}
      <footer
        className="relative mt-10 overflow-hidden border-t border-white/20 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:mt-16 lg:pb-0"
        role="contentinfo"
      >
        <div className="absolute inset-0 hero-gradient opacity-95" aria-hidden="true" />
        <div className="absolute inset-0 bg-slate-950/45" aria-hidden="true" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6 md:py-12 lg:px-8">
          <div className="text-center">
            <div className="flex items-center justify-center mb-4 sm:mb-6">
              <Logo size="small" showText useImage logoFormat="svg" titleAs="div" className="text-white" />
            </div>

            <p className="text-white/90 text-sm md:text-base mb-5 sm:mb-6 max-w-2xl mx-auto leading-relaxed px-2 sm:px-0">
              {t('footer.description')}
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-6 text-sm text-white/80 mb-6">
              <span className="flex items-center">
                <Globe size={16} className="mr-2" aria-hidden="true" />
                {t('footer.builtWith')}
              </span>
              <span className="hidden sm:inline text-white/60">•</span>
              <span className="flex items-center">
                <Info size={16} className="mr-2" aria-hidden="true" />
                {t('footer.mission')}
              </span>
            </div>

            <div className="border-t border-white/20 pt-6">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 text-xs md:text-sm text-white/70">
                <span>© {new Date().getFullYear()} Orangely</span>
                <span className="hidden sm:inline text-white/50">•</span>
                <span>{t('footer.culturalEducation')}</span>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
