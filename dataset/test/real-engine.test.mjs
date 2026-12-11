import { test, expect } from 'vitest';
import Holidays from 'date-holidays';
import { generateCountryYear, appendObservances, checkOfficial } from '../lib/generator.mjs';
import { compareOfficialCalendar } from '../lib/official-calendar-audit.mjs';
import { getCulturalObservances } from '../../worker/observances.js';
import checks from '../config/official-checks.json' with { type: 'json' };
import calendars from '../config/official-calendars-2027.json' with { type: 'json' };

// The real engine, in whichever timezone the suite runs (npm test runs both
// UTC+14 and UTC-11). The full 199 x 21 build is dataset/build.mjs; this keeps
// the official cross-checks inside the unit suite.
const build = (country, year) =>
  appendObservances(generateCountryYear(Holidays, country, year), getCulturalObservances(year, country));

test('official sample dates are present as public holidays', () => {
  const keys = [...new Set(checks.map(check => `${check.country}/${check.year}`))];
  const results = keys.flatMap(key => {
    const [country, year] = key.split('/');
    return checkOfficial(build(country, Number(year)), checks);
  });
  expect(results.filter(result => !result.passed)).toEqual([]);
  expect(results.length).toBe(checks.length);
});

test('no official 2027 public date is missing from the engine', () => {
  for (const spec of calendars) {
    expect(compareOfficialCalendar(Holidays, spec).missing, `${spec.country} ${spec.state ?? ''}`).toEqual([]);
  }
});

test('Japan 2027 public scope is exactly the Cabinet Office list (bank days are extended)', () => {
  const jp = build('JP', 2027).holidays;
  const publicDates = [...new Set(jp.filter(h => h.scope === 'public').map(h => h.date))].sort();
  const official = calendars.find(spec => spec.country === 'JP').dates.map(date => `2027-${date}`);
  expect(publicDates).toEqual(official);
  expect(jp.find(h => h.date === '2027-12-31')).toMatchObject({ scope: 'extended', providerType: 'bank' });
});

test('generated rows are timezone independent for a cross-year substitute day', () => {
  // 2027-12-31 is the observed New Year holiday for 2028 in the US.
  const us = build('US', 2027).holidays;
  expect(us.some(h => h.date === '2027-12-31' && h.substitute && h.scope === 'public')).toBe(true);
  expect(build('US', 2028).holidays.some(h => h.date === '2027-12-31')).toBe(false);
});
