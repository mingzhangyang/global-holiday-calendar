import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';
import { useTranslation } from '../hooks/useI18n';

import { MIN_DATA_YEAR as MIN_YEAR, MAX_DATA_YEAR as MAX_YEAR } from '../services/regionalCalendar';

const MonthYearPicker = ({ currentDate, onDateChange, onBeforeOpen }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(() => currentDate.getFullYear());
  const { t } = useTranslation();
  const dialogRef = useRef(null);
  const triggerRef = useRef(null);

  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth();
  const monthNames = t('calendar.months');

  // Keep internal picker year in sync when currentDate changes from outside
  useEffect(() => {
    setPickerYear(currentDate.getFullYear());
  }, [currentDate]);

  // Native modal dialogs use the top layer, so the calendar's rounded,
  // overflow-hidden card can no longer clip the month/year controls.
  useEffect(() => {
    if (!isOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [isOpen]);

  const openPicker = () => {
    if (!dialogRef.current || dialogRef.current.open) return;
    if (onBeforeOpen?.() === false) return;
    setPickerYear(currentYear);
    dialogRef.current.showModal();
    setIsOpen(true);
  };

  const closePicker = () => {
    dialogRef.current?.close();
    setIsOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const handleSelectMonth = (monthIndex) => {
    const newDate = new Date(pickerYear, monthIndex, 1);
    onDateChange(newDate);
    closePicker();
  };

  const handlePrevYear = (e) => {
    e.stopPropagation();
    if (pickerYear > MIN_YEAR) {
      setPickerYear(prev => prev - 1);
    }
  };

  const handleNextYear = (e) => {
    e.stopPropagation();
    if (pickerYear < MAX_YEAR) {
      setPickerYear(prev => prev + 1);
    }
  };

  const handleJumpToToday = (e) => {
    e.stopPropagation();
    const today = new Date();
    setPickerYear(Math.min(MAX_YEAR, Math.max(MIN_YEAR, today.getFullYear())));
    onDateChange(today);
    closePicker();
  };

  return (
    <div className="relative inline-block max-w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={openPicker}
        className="group inline-flex max-w-full items-center gap-1.5 rounded-2xl px-2.5 py-1 text-lg font-bold text-white transition-all hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white/40 sm:text-2xl"
        aria-label={`${monthNames[currentMonth]} ${currentYear}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
      >
        <span className="truncate">{monthNames[currentMonth]} {currentYear}</span>
        <ChevronDown
          size={18}
          className={`shrink-0 opacity-80 transition-transform duration-200 group-hover:opacity-100 ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      <dialog
        ref={dialogRef}
        aria-label={t('calendar.changeMonthYear')}
        className="surface-card-strong fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-3xl p-0 text-left text-slate-900 dark:text-slate-100 shadow-2xl backdrop:bg-slate-950/55"
        onCancel={(event) => { event.preventDefault(); closePicker(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closePicker(); }}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onTouchStart={(event) => event.stopPropagation()}
        onTouchEnd={(event) => event.stopPropagation()}
      >
        <div className="p-4">
          {/* Year Navigator */}
          <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 pb-3 mb-3">
            <button
              type="button"
              onClick={handlePrevYear}
              disabled={pickerYear <= MIN_YEAR}
              className="focus-ring flex h-11 w-11 items-center justify-center rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
              aria-label={t('calendar.previousYear')}
            >
              <ChevronLeft size={18} />
            </button>

            <span className="text-base font-bold text-slate-900 dark:text-white">
              {pickerYear}
            </span>

            <button
              type="button"
              onClick={handleNextYear}
              disabled={pickerYear >= MAX_YEAR}
              className="focus-ring flex h-11 w-11 items-center justify-center rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
              aria-label={t('calendar.nextYear')}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          {/* 12 Months Grid */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {monthNames.map((name, index) => {
              const isCurrentSelected = pickerYear === currentYear && index === currentMonth;
              const isCurrentActualMonth =
                pickerYear === new Date().getFullYear() && index === new Date().getMonth();

              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => handleSelectMonth(index)}
                  aria-pressed={isCurrentSelected}
                  className={`focus-ring relative min-h-11 min-w-0 break-words rounded-xl px-1 py-2 text-xs sm:text-sm font-medium transition-all ${
                    isCurrentSelected
                      ? 'bg-teal-600 text-white shadow-md'
                      : isCurrentActualMonth
                      ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 font-semibold ring-1 ring-teal-300 dark:ring-teal-700'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>

          {/* Quick Jump Today Footer */}
          <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 flex justify-between items-center">
            <button
              type="button"
              onClick={handleJumpToToday}
              className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-teal-600 dark:text-teal-400 hover:text-teal-700 dark:hover:text-teal-300"
            >
              <CalendarIcon size={14} />
              <span>{t('calendar.today')}</span>
            </button>

            <button
              type="button"
              onClick={closePicker}
              className="focus-ring min-h-11 rounded-lg px-3 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
};

export default React.memo(MonthYearPicker);
