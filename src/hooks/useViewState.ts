import { useCallback, useState } from 'react';
import { MIN_DATA_YEAR, MAX_DATA_YEAR } from '../services/regionalCalendar';

function boundedDate(date: Date): Date {
  if (!Number.isFinite(date.getTime())) return boundedDate(new Date());
  if (date.getFullYear() < MIN_DATA_YEAR) return new Date(MIN_DATA_YEAR, 0, 1);
  if (date.getFullYear() > MAX_DATA_YEAR) return new Date(MAX_DATA_YEAR, 11, 1);
  return date;
}

export type ViewMode = 'calendar' | 'list';

function getInitialMonthFromUrl(): Date {
  if (typeof window === 'undefined') {
    return boundedDate(new Date());
  }

  const monthParam = new URLSearchParams(window.location.search).get('month');
  if (!monthParam || !/^\d{4}-\d{2}$/.test(monthParam)) {
    return boundedDate(new Date());
  }

  const [year, month] = monthParam.split('-').map(Number);
  if (month < 1 || month > 12 || year < MIN_DATA_YEAR || year > MAX_DATA_YEAR) return boundedDate(new Date());
  return new Date(year, month - 1, 1);
}

function getInitialViewFromUrl(): ViewMode {
  if (typeof window === 'undefined') {
    return 'calendar';
  }

  const viewParam = new URLSearchParams(window.location.search).get('view');
  return viewParam === 'list' ? 'list' : 'calendar';
}

export function useViewState() {
  const [currentView, setCurrentView] = useState(getInitialViewFromUrl);
  const [currentDate, updateDate] = useState(getInitialMonthFromUrl);
  const setCurrentDate = useCallback((value: Date | ((previous: Date) => Date)) => {
    updateDate(previous => boundedDate(typeof value === 'function' ? value(previous) : value));
  }, []);

  const changeView = useCallback((view: ViewMode) => {
    setCurrentView(view);
  }, []);

  return {
    currentView,
    changeView,
    currentDate,
    setCurrentDate
  };
}
