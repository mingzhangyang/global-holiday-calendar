import React, { useMemo, useState } from 'react';
import { useTranslation } from '../hooks/useI18n';
import { getLocaleFromLanguage } from '../services/i18nService';
import { getFirstDayOfWeek, getLeadingDayCount, rotateToWeekStart, toDateKey } from '../utils/dateUtils';
import { matchesCategory } from '../utils/categoryUtils';
import { getHolidayColor } from '../utils/holidayColors';
import { getCountryFlag } from '../services/countryService';
import { getHolidayCountryLabel, getHolidayDisplayName } from '../utils/holidayDisplay';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import { useMonthNavigation } from '../hooks/useMonthNavigation';
import DayHoverPopover from './DayHoverPopover';
import HolidayFetchError from './HolidayFetchError';
import MonthNavigationHeader from './MonthNavigationHeader';

// A grouped holiday retains a representative countryCode; countryCodes is
// the effective set of countries when present.
const getHolidayCountryCodes = holiday => [...new Set(
  (holiday.countryCodes?.length ? holiday.countryCodes : [holiday.countryCode]).filter(Boolean)
)];

const getHolidayCountryMarker = (countryCodes, multipleCountries) => {
  if (countryCodes.length > 1) return '🌐';
  return multipleCountries && countryCodes.length === 1 ? getCountryFlag(countryCodes[0]) : '';
};

const Calendar = ({
  currentDate,
  onCurrentDateChange,
  onBeforeMonthPickerOpen,
  monthHolidays = {},
  loading = false,
  error = null,
  onRetry,
  selectedCategory = 'all',
  onSelectDay
}) => {
  const [hoveredDay, setHoveredDay] = useState(null);
  const [hoverRect, setHoverRect] = useState(null);
  const { t, language } = useTranslation();
  const showLoadingState = useDelayedLoading(loading);
  const { navigateMonth, swipeHandlers } = useMonthNavigation(onCurrentDateChange);

  const todayKey = useMemo(() => new Date().toDateString(), []);
  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth();
  const locale = getLocaleFromLanguage(language);
  const firstDayOfWeek = useMemo(() => getFirstDayOfWeek(locale), [locale]);
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'long', day: 'numeric'
  }), [locale]);

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(currentYear, currentMonth, 1).getDay();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const leadingDays = getLeadingDayCount(firstDayOfMonth, firstDayOfWeek);

    const days = [];

    // Trailing days of the previous month, shown as context only.
    const previousMonthLength = new Date(currentYear, currentMonth, 0).getDate();
    for (let index = leadingDays; index > 0; index--) {
      const day = previousMonthLength - index + 1;
      days.push({
        date: new Date(currentYear, currentMonth - 1, day),
        day,
        isCurrentMonth: false,
        isToday: false,
        holidays: []
      });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(currentYear, currentMonth, day);
      const holidays = (monthHolidays[toDateKey(date)] || []).filter(holiday =>
        matchesCategory(holiday, selectedCategory)
      );

      days.push({
        date,
        day,
        isCurrentMonth: true,
        isToday: date.toDateString() === todayKey,
        holidays
      });
    }

    const trailingDays = (7 - (days.length % 7)) % 7;
    for (let day = 1; day <= trailingDays; day++) {
      days.push({
        date: new Date(currentYear, currentMonth + 1, day),
        day,
        isCurrentMonth: false,
        isToday: false,
        holidays: []
      });
    }

    return days;
  }, [currentYear, currentMonth, firstDayOfWeek, monthHolidays, selectedCategory, todayKey]);

  const handleDateClick = (dayInfo) => {
    if (dayInfo.holidays.length > 0 && onSelectDay) {
      onSelectDay({ date: dayInfo.date, holidays: dayInfo.holidays });
    }
  };

  const weekdayNames = rotateToWeekStart(t('calendar.weekdays'), firstDayOfWeek);
  const mobileWeekdayNames = weekdayNames.map(day => day.slice(0, 2));
  const hasMonthData = Object.keys(monthHolidays).length > 0;

  const formatCalendarLabel = (date, holidayCount) => {
    const formattedDate = dateFormatter.format(date);

    if (!holidayCount) return formattedDate;

    return `${formattedDate}, ${t(
      holidayCount === 1 ? 'listView.holidayCount' : 'listView.holidayCountPlural',
      { count: holidayCount }
    )}`;
  };

  return (
    <div className="surface-card overflow-hidden rounded-[28px] animate-fade-in-up" {...swipeHandlers}>
      <MonthNavigationHeader
        currentDate={currentDate}
        onCurrentDateChange={onCurrentDateChange}
        onBeforeMonthPickerOpen={onBeforeMonthPickerOpen}
        onNavigate={navigateMonth}
        showLoadingBadge={loading && showLoadingState && hasMonthData}
      >
        <div className="weekdays grid grid-cols-7">
          {weekdayNames.map((day, index) => (
            <div key={day} className="text-center text-[11px] sm:text-xs font-semibold py-3 uppercase tracking-wider">
              <span className="sm:hidden">{mobileWeekdayNames[index]}</span>
              <span className="hidden sm:inline">{day}</span>
            </div>
          ))}
        </div>
      </MonthNavigationHeader>

      {/* Calendar Grid */}
      <div className="relative">
        {error && !loading ? (
          <HolidayFetchError onRetry={onRetry} />
        ) : loading && showLoadingState && !hasMonthData ? (
          <div className="month-grid grid grid-cols-7 animate-fade-in-up" aria-hidden="true">
            {Array.from({ length: calendarDays.length }).map((_, index) => (
              <div key={index} className="calendar-day">
                <div className="skeleton-shimmer h-3 w-5 rounded-full mb-2" />
                <div className="hidden sm:block skeleton-shimmer h-2.5 w-full rounded-full mb-1.5" />
                <div className="hidden sm:block skeleton-shimmer h-2.5 w-2/3 rounded-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className={`month-grid grid grid-cols-7 ${loading && showLoadingState ? 'opacity-70' : ''}`}>
            {calendarDays.map((dayInfo, index) => {
              const hasHolidays = dayInfo.holidays.length > 0;
              const multipleCountries = new Set(dayInfo.holidays.flatMap(getHolidayCountryCodes)).size > 1;
              const isInteractive = hasHolidays && dayInfo.isCurrentMonth;

              return (
                <button
                  type="button"
                  key={index}
                  onClick={() => handleDateClick(dayInfo)}
                  onMouseEnter={(event) => {
                    if (isInteractive && window.innerWidth >= 640) {
                      setHoveredDay(dayInfo);
                      setHoverRect(event.currentTarget.getBoundingClientRect());
                    }
                  }}
                  onMouseLeave={() => {
                    setHoveredDay(null);
                    setHoverRect(null);
                  }}
                  disabled={!isInteractive}
                  className={`calendar-day ${!dayInfo.isCurrentMonth ? 'outside-month' : ''} ${isInteractive ? 'focus-ring' : ''}`}
                  aria-label={formatCalendarLabel(dayInfo.date, dayInfo.holidays.length)}
                  aria-disabled={!isInteractive}
                  aria-current={dayInfo.isToday ? 'date' : undefined}
                >
                  <span className="day-number">{dayInfo.day}</span>
                  {isInteractive && (
                    <div className="day-events" aria-hidden="true">
                      {dayInfo.holidays.slice(0, 3).map((holiday, holidayIndex) => {
                        const countryCodes = getHolidayCountryCodes(holiday);
                        const marker = getHolidayCountryMarker(countryCodes, multipleCountries);
                        const name = getHolidayDisplayName(holiday, language);
                        return (
                          <div
                            key={holidayIndex}
                            className={`day-event ${holidayIndex === 2 ? 'sm:hidden' : ''}`}
                            style={{ '--event-color': getHolidayColor(holiday) }}
                            title={countryCodes.length > 1 ? `${name} (${getHolidayCountryLabel(holiday, language)})` : name}
                          >
                            <span className="hidden truncate sm:block">
                              {marker && <span className="mr-1">{marker}</span>}
                              {name}
                            </span>
                          </div>
                        );
                      })}
                      {dayInfo.holidays.length > 2 && (
                        <div className="hidden truncate text-[11px] font-medium sm:block text-slate-600 dark:text-slate-300">
                          {t('common.moreCount', { count: dayInfo.holidays.length - 2 })}
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {loading && showLoadingState && hasMonthData && (
          <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center sm:hidden">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/95 dark:bg-slate-800/95 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-200 shadow-sm ring-1 ring-slate-200/80 dark:ring-slate-700">
              <span className="h-2 w-2 rounded-full bg-teal-400 animate-pulse" aria-hidden="true" />
              <span>{t('calendar.loading')}</span>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Hover Tooltip */}
      {hoveredDay && hoverRect && (
        <DayHoverPopover dayInfo={hoveredDay} targetRect={hoverRect} locale={locale} language={language} />
      )}
    </div>
  );
};

export default React.memo(Calendar);
