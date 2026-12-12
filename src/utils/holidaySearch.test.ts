import { describe, expect, it } from 'vitest';
import { filterLocalHolidays } from './holidaySearch';

const holidays = Array.from({ length: 40 }, (_, index) => ({
  id: index,
  name: index < 30 ? `Public Holiday ${index}` : undefined,
  localName: index === 35 ? '春节' : undefined,
  description: index === 39 ? 'A UNIQUE festival' : undefined
}));

describe('local holiday search', () => {
  it('shows the first eight entries for an empty query', () => {
    expect(filterLocalHolidays(holidays, '')).toEqual(holidays.slice(0, 8));
  });

  it('preserves order and result identity and stops after 15 matches', () => {
    let inspected = 0;
    const rows = Array.from({ length: 100 }, (_, id) => ({
      id,
      get name() { inspected++; return 'Public Holiday'; }
    }));
    const result = filterLocalHolidays(rows, 'holiday');
    expect(inspected).toBe(15);
    expect(result.map(row => row.id)).toEqual(Array.from({ length: 15 }, (_, i) => i));
    expect(result[0]).toBe(rows[0]);
  });

  it('checks local names and descriptions even late in the index', () => {
    expect(filterLocalHolidays(holidays, '春节')).toEqual([holidays[35]]);
    expect(filterLocalHolidays(holidays, 'unique')).toEqual([holidays[39]]);
  });

  it('returns no matches safely for missing fields and an empty index', () => {
    expect(filterLocalHolidays(holidays, 'missing')).toEqual([]);
    expect(filterLocalHolidays([], 'holiday')).toEqual([]);
  });
});
