import { useEffect, useState } from 'react';
import { getUpcomingHolidayData } from '../services/holidayApi';
import { useStableCountries } from './useStableCountries';
import type { Holiday, RequestScope } from '../types';

/**
 * The next holidays from today onwards, independent of the month being
 * browsed — the countdown must not go blank just because the visitor paged
 * back to March, and must find New Year's Day from late December.
 */
export function useUpcomingHolidays({
  countries,
  scope = 'public',
  limit = 3,
  reloadToken = 0
}: {
  countries: string[];
  scope?: RequestScope;
  limit?: number;
  reloadToken?: number;
}): { holidays: Holiday[]; incomplete: boolean; loading: boolean } {
  const [state, setState] = useState<{ holidays: Holiday[]; incomplete: boolean; loading: boolean }>({ holidays: [], incomplete: false, loading: true });
  const selected = useStableCountries(countries);

  useEffect(() => {
    if (selected.length === 0) {
      setState({ holidays: [], incomplete: false, loading: false });
      return undefined;
    }

    let isActive = true;

    setState({ holidays: [], incomplete: false, loading: true });
    getUpcomingHolidayData({ fromDate: new Date(), countries: selected, scope, limit })
      .then(result => {
        if (isActive) setState({ ...result, loading: false });
      })
      .catch(error => {
        console.warn('Error loading upcoming holidays:', error);
        if (isActive) setState({ holidays: [], incomplete: true, loading: false });
      });

    return () => {
      isActive = false;
    };
  }, [selected, scope, limit, reloadToken]);

  return state;
}
