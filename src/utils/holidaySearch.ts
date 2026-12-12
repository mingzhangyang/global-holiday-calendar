type SearchableHoliday = {
  name?: string;
  localName?: string;
  description?: string;
};

/** Keep result order and matching semantics, but stop once the UI is full. */
export function filterLocalHolidays<T extends SearchableHoliday>(holidays: readonly T[], normalizedTerm: string): T[] {
  if (!normalizedTerm) return holidays.slice(0, 8);

  const matches: T[] = [];
  for (const holiday of holidays) {
    if (holiday.name?.toLowerCase().includes(normalizedTerm) ||
        holiday.localName?.toLowerCase().includes(normalizedTerm) ||
        holiday.description?.toLowerCase().includes(normalizedTerm)) {
      matches.push(holiday);
      if (matches.length === 15) break;
    }
  }
  return matches;
}
