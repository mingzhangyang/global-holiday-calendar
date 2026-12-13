import type { HolidayLike } from '../types';
import { getHolidayDisplayName } from './holidayDisplay';
import { getContentLanguage, getHolidayContent } from './holidayContent';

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

// Use the same country-scoped canonical identity as the result rows. Never
// deduplicate by translated label: different dates or countries can share it.
export function getSearchResultKey(holiday: HolidayLike): string {
  return JSON.stringify([holiday.countryCode, holiday.id || [holiday.date, holiday.name]]);
}

/** Keep local-only matches when the server's narrower canonical search succeeds. */
export function getSupplementalLocalResults<T extends HolidayLike>(
  globalResults: readonly T[] | null, localResults: readonly T[]
): T[] {
  if (globalResults === null) return [];
  const seen = new Set(globalResults.map(getSearchResultKey));
  return localResults.filter(row => {
    const key = getSearchResultKey(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const LOCAL_SEARCH_SCOPE_LABELS: Record<string, string> = {
  en: 'Selected countries', fr: 'Pays sélectionnés', de: 'Ausgewählte Länder',
  es: 'Países seleccionados', 'zh-CN': '已选国家', 'zh-TW': '已選國家',
  ja: '選択した国', ko: '선택한 국가'
};

export function getLocalSearchScopeLabel(language: string): string {
  return LOCAL_SEARCH_SCOPE_LABELS[getContentLanguage(language)];
}
