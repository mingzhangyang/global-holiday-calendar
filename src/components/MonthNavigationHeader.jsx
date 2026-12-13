import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from '../hooks/useI18n';
import Postcard from './postcards/Postcard';
import MonthYearPicker from './MonthYearPicker';
import { MIN_DATA_YEAR, MAX_DATA_YEAR } from '../services/regionalCalendar';

/**
 * Shared month navigation: month picker, Today, previous/next, and
 * the swipe hint and slow-load badge.
 */
const MonthNavigationHeader = ({
  currentDate,
  onCurrentDateChange,
  onBeforeMonthPickerOpen,
  onNavigate,
  showLoadingBadge = false,
  children
}) => {
  const { t } = useTranslation();

  return (
    <>
      <div className="month-postcard">
        <Postcard month={currentDate.getMonth()} />
        <MonthYearPicker
          currentDate={currentDate}
          onDateChange={onCurrentDateChange}
          onBeforeOpen={onBeforeMonthPickerOpen}
        />
        <div className="month-actions flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(-1)}
            disabled={currentDate.getFullYear() === MIN_DATA_YEAR && currentDate.getMonth() === 0}
            className="focus-ring"
            aria-label={t('calendar.previousMonth')}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => onCurrentDateChange(new Date())}
            className="focus-ring px-4"
          >
            {t('calendar.today')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(1)}
            disabled={currentDate.getFullYear() === MAX_DATA_YEAR && currentDate.getMonth() === 11}
            className="focus-ring"
            aria-label={t('calendar.nextMonth')}
          >
            <ChevronRight size={18} />
          </button>
          {showLoadingBadge && (
            <span className="hidden sm:inline-flex items-center gap-2 text-xs">
              <span className="h-2 w-2 rounded-full bg-current animate-pulse" aria-hidden="true" />
              {t('calendar.loading')}
            </span>
          )}
        </div>
        <p className="sm:hidden text-[11px] mt-1 max-w-[48%] text-balance">{t('calendar.swipeHint')}</p>
      </div>
      {children}
    </>
  );
};

export default MonthNavigationHeader;
