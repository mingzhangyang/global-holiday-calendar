import type { HolidayLike } from '../types';
import { getHolidayDisplayName } from './holidayDisplay';
import { getHolidayContent } from './holidayContent';

type SearchableHoliday = {
  name?: string;
  localName?: string;
  description?: string;
};

/** Keep result order and matching semantics, but stop once the UI is full. */
export function filterLocalHolidays<T extends SearchableHoliday>(holidays: readonly T[], normalizedTerm: string, language?: string): T[] {
  if (!normalizedTerm) return holidays.slice(0, 8);

  const matches: T[] = [];
  for (const holiday of holidays) {
    if (holiday.name?.toLowerCase().includes(normalizedTerm) ||
        holiday.localName?.toLowerCase().includes(normalizedTerm) ||
        holiday.description?.toLowerCase().includes(normalizedTerm) ||
        (language && matchesLocalized(holiday, normalizedTerm, language))) {
      matches.push(holiday);
      if (matches.length === 15) break;
    }
  }
  return matches;
}

// Keep the canonical name/description search and add the currently displayed
// language without changing identities or requiring another network request.
function matchesLocalized(holiday: SearchableHoliday, term: string, language: string): boolean {
  const row: HolidayLike = holiday;
  const content = getHolidayContent(row, language);
  return getHolidayDisplayName(row, language).toLowerCase().includes(term) ||
    Boolean(content.description?.toLowerCase().includes(term));
}
