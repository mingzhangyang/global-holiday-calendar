import { useCallback, useEffect, useRef, useState } from 'react';
import { getHolidaysForMonth } from '../services/holidayApi';
import { useStableCountries } from './useStableCountries';
import type { CalendarBasis, HolidaysByDate, RequestScope, HolidayQualityByCountry } from '../types';

interface MonthHolidaysState {
  holidaysByDate: HolidaysByDate;
  failedCountries: string[];
  qualityByCountry: HolidayQualityByCountry;
  loading: boolean;
  error: 'fetch-failed' | null;
}

/**
 * The single source of month data for the whole app.
 *
 * The calendar, the list view and the insight widgets used to each fetch the
 * same month independently — three requests for one screen. They now all read
 * this hook's result from App.
 */
export function useMonthHolidays({
  year,
  month,
  countries,
  scope = 'public',
  jurisdiction = null,
  calendarBasis = null
}: {
  year: number;
  month: number;
  countries: string[];
  scope?: RequestScope;
  jurisdiction?: string | null;
  calendarBasis?: CalendarBasis | null;
}) {
  const [state, setState] = useState<MonthHolidaysState>({
    holidaysByDate: {},
    failedCountries: [],
    qualityByCountry: {},
    loading: false,
    error: null
  });
  const [reloadToken, setReloadToken] = useState(0);
  const requestIdRef = useRef(0);

  const selected = useStableCountries(countries);
  const key = JSON.stringify([year, month, selected, scope, jurisdiction, calendarBasis, reloadToken]);
  const [stateKey, setStateKey] = useState('');

  useEffect(() => {
    setStateKey(key);
    if (selected.length === 0) {
      setState({ holidaysByDate: {}, failedCountries: [], qualityByCountry: {}, loading: false, error: null });
      return undefined;
    }

    const requestId = ++requestIdRef.current;
    let isActive = true;

    setState({ holidaysByDate: {}, failedCountries: [], qualityByCountry: {}, loading: true, error: null });

    getHolidaysForMonth(year, month, selected, { scope, jurisdiction, calendarBasis })
      .then(({ holidaysByDate, failedCountries, qualityByCountry }) => {
        if (!isActive || requestId !== requestIdRef.current) return;

        setState({
          holidaysByDate,
          failedCountries,
          qualityByCountry,
          loading: false,
          // Only a total failure is an error state: a partial one still has
          // something worth showing.
          error: failedCountries.length === selected.length ? 'fetch-failed' : null
        });
      })
      .catch(error => {
        if (!isActive || requestId !== requestIdRef.current) return;

        console.error('Error fetching month holidays:', error);
        setState({
          holidaysByDate: {},
          failedCountries: selected,
          qualityByCountry: Object.fromEntries(selected.map(code => [code, { status: 'unavailable' as const }])),
          loading: false,
          error: 'fetch-failed'
        });
      });

    return () => {
      isActive = false;
    };
  }, [year, month, selected, scope, jurisdiction, calendarBasis, reloadToken, key]);

  const retry = useCallback(() => {
    setReloadToken(token => token + 1);
  }, []);

  if (stateKey !== key) return { holidaysByDate: {}, failedCountries: [], qualityByCountry: {}, loading: selected.length > 0, error: null, retry };
  return { ...state, retry };
}
