// H2.7C date-rule evaluation. Pure, host-timezone independent civil-date
// arithmetic on integer day numbers. Traditional (lunisolar, lunar, solar-term
// and equinox) dates reuse the pinned date-holidays calendar algorithms through
// a closed grammar; arbitrary provider rule strings are never accepted.
import { createRequire } from 'node:module';
import Holidays from 'date-holidays';
import { SOURCE_VERSION } from '../lib/contract.mjs';

const require = createRequire(import.meta.url);
/** A rule that has no occurrence in the requested year (never a wrong date). */
export class NoOccurrence extends Error {}
export const WEEKDAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
export const MIN_RULE_YEAR = 1900, MAX_RULE_YEAR = 2100;
const MAX_DEPTH = 3, MAX_OFFSET = 400;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const own = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(k => keys.includes(k));
const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;

export function dayNumber(date) {
  check(validCivilDate(date), 'invalid civil date ' + date);
  return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000;
}
export function civilDate(day) {
  check(Number.isInteger(day), 'invalid day number');
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}
export function validCivilDate(x) {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === x;
}
export const weekdayOf = date => WEEKDAYS[((dayNumber(date) % 7) + 11) % 7];
const ymd = (y, m, d) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// Anonymous Gregorian computus; Julian computus converted to the Gregorian
// civil date (valid 1900-2099, where the calendars differ by 13 days).
export function easter(year, calendar = 'gregorian') {
  check(int(year, MIN_RULE_YEAR, 2099), 'easter year out of range');
  if (calendar === 'julian') {
    const a = year % 4, b = year % 7, c = year % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
    const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
    return civilDate(dayNumber(ymd(year, month, day)) + 13);
  }
  check(calendar === 'gregorian', 'unsupported easter calendar');
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

// ---- Traditional calendars -------------------------------------------------
// Adar, Adar I and Adar II are excluded: the provider yields no dates for the
// leap-year months and an ambiguous month for plain Adar.
const HEBREW = ['Nisan','Iyyar','Sivan','Tamuz','Av','Elul','Tishrei','Cheshvan','Kislev','Tevet','Shvat'];
const ISLAMIC = ['Muharram','Safar','Rabi al-awwal','Rabi al-thani','Jumada al-awwal','Jumada al-thani','Rajab','Shaban','Ramadan','Shawwal','Dhu al-Qidah','Dhu al-Hijjah'];
// The algorithms live in transitive packages; pin them as well (package-lock).
const PINNED = { 'date-holidays': SOURCE_VERSION, 'date-holidays-parser': '3.7.0', 'date-chinese': '2.2.2', astronomia: '4.3.1', caldate: '2.1.0' };
export const TRADITIONAL_ALGORITHM = Object.entries(PINNED).map(([k, v]) => k + '@' + v).join('+');
let versionChecked = false;
function installedVersion(name) {
  const parser = createRequire(require.resolve('date-holidays-parser/package.json'));
  return (name === 'date-holidays' || name === 'date-holidays-parser' ? require : parser)(name + '/package.json').version;
}
export function checkAlgorithmVersions(versionOf = installedVersion) {
  for (const [name, version] of Object.entries(PINNED))
    check(versionOf(name) === version, 'traditional calendar algorithm version drift: ' + name);
}
function providerRule(spec) {
  if (spec.calendar === 'chinese') {
    check(own(spec, ['kind','calendar','month','day','leapMonth']) && int(spec.month, 1, 12) && int(spec.day, 1, 30) &&
      (spec.leapMonth === undefined || typeof spec.leapMonth === 'boolean'), 'invalid chinese date rule');
    return `chinese ${String(spec.month).padStart(2, '0')}-${spec.leapMonth ? 1 : 0}-${String(spec.day).padStart(2, '0')}`;
  }
  if (spec.calendar === 'chinese-solar-term') {
    check(own(spec, ['kind','calendar','term']) && int(spec.term, 1, 24), 'invalid solar term rule');
    return `chinese ${spec.term}-01 solarterm`;
  }
  if (spec.calendar === 'hebrew' || spec.calendar === 'islamic') {
    const months = spec.calendar === 'hebrew' ? HEBREW : ISLAMIC;
    check(own(spec, ['kind','calendar','month','day']) && months.includes(spec.month) && int(spec.day, 1, 30), 'invalid ' + spec.calendar + ' date rule');
    return `${spec.day} ${spec.month}`;
  }
  if (spec.calendar === 'equinox' || spec.calendar === 'solstice') {
    const events = spec.calendar === 'equinox' ? ['march','september'] : ['june','december'];
    check(own(spec, ['kind','calendar','event','utcOffset']) && events.includes(spec.event) &&
      /^[+-](0\d|1[0-4]):[0-5]\d$/.test(spec.utcOffset), 'invalid astronomical date rule');
    return `${spec.event} ${spec.calendar} in ${spec.utcOffset}`;
  }
  throw new Error('unsupported traditional calendar');
}
/** Provider output must be distinct valid civil dates inside the requested year. */
export function checkProviderOutput(dates, year) {
  check(Array.isArray(dates) && dates.every(d => validCivilDate(d) && +d.slice(0, 4) === year) && new Set(dates).size === dates.length, 'invalid traditional calendar output');
  return [...dates].sort();
}
function providerDates(spec, year) {
  const engine = new Holidays();
  engine.init();
  check(engine.setHoliday(providerRule(spec), { name: 'h27c', type: 'public' }) === true, 'traditional rule rejected by algorithm');
  const dates = engine.getHolidays(year).filter(h => h.name === 'h27c').map(h => h.date.slice(0, 10));
  return checkProviderOutput(dates, year);
}
// Month starts of the same calendar in this Gregorian year. Lunar months have
// 29 or 30 days, so the only possible overflow is day 30 of a 29-day month,
// which the provider silently turns into the next month's first day.
function monthStarts(spec, year, leap) {
  const months = spec.calendar === 'chinese' ? Array.from({ length: 12 }, (_, i) => i + 1) : spec.calendar === 'hebrew' ? HEBREW : ISLAMIC;
  return new Set(months.flatMap(month => providerDates(spec.calendar === 'chinese'
    ? { kind: 'traditional', calendar: 'chinese', month, day: 1, leapMonth: leap } : { kind: 'traditional', calendar: spec.calendar, month, day: 1 }, year)));
}
export function traditionalDates(spec, year) {
  if (!versionChecked) { checkAlgorithmVersions(); versionChecked = true; }
  check(int(year, MIN_RULE_YEAR, MAX_RULE_YEAR), 'traditional year out of range');
  const dates = providerDates(spec, year);
  if (!dates.length) throw new NoOccurrence(`traditional date does not occur in ${year}`);
  if (spec.day === 30) {
    const starts = new Set([...monthStarts(spec, year, false), ...(spec.calendar === 'chinese' ? monthStarts(spec, year, true) : [])]);
    if (dates.some(d => starts.has(d))) throw new NoOccurrence(`day 30 does not exist in that month in ${year}`);
  }
  if (spec.calendar === 'chinese' && spec.leapMonth) {
    // A missing leap month is resolved by the provider to a regular month.
    const regular = new Set(Array.from({ length: 12 }, (_, i) => providerDates({ ...spec, month: i + 1, leapMonth: false }, year)).flat());
    if (dates.some(d => regular.has(d))) throw new NoOccurrence(`leap month ${spec.month} does not exist in ${year}`);
  }
  return dates;
}

// ---- Date specifications ---------------------------------------------------
export function validateDateSpec(spec, depth = 0) {
  check(depth <= MAX_DEPTH && spec && typeof spec === 'object' && !Array.isArray(spec), 'invalid or too deeply nested date rule');
  switch (spec.kind) {
    case 'fixed':
      check(own(spec, ['kind','month','day']) && int(spec.month, 1, 12) && int(spec.day, 1, daysInMonth(2024, spec.month)), 'invalid fixed date rule'); return;
    case 'nth-weekday':
      check(own(spec, ['kind','month','weekday','n']) && int(spec.month, 1, 12) && WEEKDAYS.includes(spec.weekday) && int(spec.n, 1, 5), 'invalid nth-weekday rule'); return;
    case 'last-weekday':
      check(own(spec, ['kind','month','weekday']) && int(spec.month, 1, 12) && WEEKDAYS.includes(spec.weekday), 'invalid last-weekday rule'); return;
    case 'weekday-relative':
      check(own(spec, ['kind','anchor','weekday','direction']) && WEEKDAYS.includes(spec.weekday) &&
        ['before','after','on-or-before','on-or-after'].includes(spec.direction), 'invalid weekday-relative rule');
      validateDateSpec(spec.anchor, depth + 1); return;
    case 'easter':
      check(own(spec, ['kind','calendar']) && ['gregorian','julian'].includes(spec.calendar), 'invalid easter rule'); return;
    case 'relative':
      check(own(spec, ['kind','anchor','offset']) && int(spec.offset, -MAX_OFFSET, MAX_OFFSET) && spec.offset !== 0, 'invalid relative rule');
      validateDateSpec(spec.anchor, depth + 1); return;
    case 'traditional':
      providerRule(spec); return;
    case 'one-off':
      // One designated date, or a short list of separately designated dates
      // (for example one additional holiday declared in each of two years).
      check(own(spec, ['kind','date']) && validCivilDate(spec.date) ||
        own(spec, ['kind','dates']) && Array.isArray(spec.dates) && spec.dates.length >= 2 && spec.dates.length <= 10 &&
        spec.dates.every(validCivilDate) && new Set(spec.dates.map(d => d.slice(0, 4))).size === spec.dates.length &&
        spec.dates.every((d, i) => i === 0 || spec.dates[i - 1] < d), 'invalid one-off date rule'); return;
    case 'conditional-weekday':
      // A day that exists only when the anchor falls on listed weekdays, for
      // example an additional Monday holiday when 25 April is a weekend day.
      check(own(spec, ['kind','anchor','weekdays','target']) && Array.isArray(spec.weekdays) && spec.weekdays.length > 0 &&
        spec.weekdays.length < 7 && new Set(spec.weekdays).size === spec.weekdays.length && spec.weekdays.every(d => WEEKDAYS.includes(d)),
        'invalid conditional-weekday rule');
      validateDateSpec(spec.anchor, depth + 1); validateDateSpec(spec.target, depth + 1); return;
    default:
      throw new Error('unsupported date rule kind');
  }
}

/** All nominal dates the specification yields when evaluated for one year. */
export function evaluateDateSpec(spec, year) {
  check(int(year, MIN_RULE_YEAR, MAX_RULE_YEAR), 'rule year out of range');
  switch (spec.kind) {
    case 'fixed': return spec.day <= daysInMonth(year, spec.month) ? [ymd(year, spec.month, spec.day)] : [];
    case 'nth-weekday': {
      const first = ymd(year, spec.month, 1), shift = (WEEKDAYS.indexOf(spec.weekday) - WEEKDAYS.indexOf(weekdayOf(first)) + 7) % 7;
      const day = 1 + shift + 7 * (spec.n - 1);
      if (day > daysInMonth(year, spec.month)) throw new NoOccurrence('nth weekday does not exist in ' + year);
      return [ymd(year, spec.month, day)];
    }
    case 'last-weekday': {
      const last = ymd(year, spec.month, daysInMonth(year, spec.month));
      const back = (WEEKDAYS.indexOf(weekdayOf(last)) - WEEKDAYS.indexOf(spec.weekday) + 7) % 7;
      return [civilDate(dayNumber(last) - back)];
    }
    case 'weekday-relative': return evaluateDateSpec(spec.anchor, year).map(anchor => {
      const target = WEEKDAYS.indexOf(spec.weekday), base = dayNumber(anchor), now = WEEKDAYS.indexOf(weekdayOf(anchor));
      const forward = spec.direction.endsWith('after');
      let delta = forward ? (target - now + 7) % 7 : -((now - target + 7) % 7);
      if (delta === 0 && !spec.direction.startsWith('on-or')) delta = forward ? 7 : -7;
      return civilDate(base + delta);
    });
    case 'easter': return [easter(year, spec.calendar)];
    case 'relative': return evaluateDateSpec(spec.anchor, year).map(d => civilDate(dayNumber(d) + spec.offset));
    case 'traditional': return traditionalDates(spec, year);
    case 'one-off': return (spec.dates ?? [spec.date]).filter(d => +d.slice(0, 4) === year);
    case 'conditional-weekday': {
      const anchors = evaluateDateSpec(spec.anchor, year);
      check(anchors.length <= 1, 'conditional anchor yields several dates');
      if (!anchors.length || !spec.weekdays.includes(weekdayOf(anchors[0]))) return [];
      return evaluateDateSpec(spec.target, year);
    }
    default: throw new Error('unsupported date rule kind');
  }
}
