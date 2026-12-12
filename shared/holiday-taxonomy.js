// The canonical holiday taxonomy — the one implementation, imported by both
// the Worker and the client bundle.
//
// Every holiday record carries one of the five canonical types below, so a
// legend colour, a category filter and an API consumer all mean the same
// thing by "public holiday". The dataset build assigns them; the client
// still normalizes defensively (cached or hand-written records).

/** @typedef {'public' | 'religious' | 'cultural' | 'seasonal' | 'observance'} HolidayType */

/** @type {HolidayType[]} */
export const HOLIDAY_TYPES = ['public', 'religious', 'cultural', 'seasonal', 'observance'];

// Scope is a country-default visibility projection, not a legal category.
// See holiday-jurisdictions.js for the jurisdiction-aware predicate.
export const SCOPE_PUBLIC = 'public';
export const SCOPE_EXTENDED = 'extended';

const PUBLIC_PATTERNS = [
  'public holiday', 'national holiday', 'federal holiday', 'federal',
  'bank holiday', 'statutory', 'gazetted holiday', 'public'
];
const RELIGIOUS_PATTERNS = [
  'religious', 'christian', 'catholic', 'orthodox', 'muslim', 'islamic',
  'hebrew', 'jewish', 'hindu', 'buddhist', 'sikh', 'jain', 'bahai', 'shinto'
];
const SEASONAL_PATTERNS = [
  'season', 'solstice', 'equinox', 'solar term', 'clock change',
  'daylight saving', 'daylight', 'astronomical'
];
const CULTURAL_PATTERNS = [
  'local holiday', 'common local holiday', 'cultural', 'traditional',
  'de facto holiday', 'de facto', 'optional holiday', 'optional',
  'restricted holiday', 'half day'
];
const OBSERVANCE_PATTERNS = [
  'observance', 'united nations', 'worldwide', 'sporting event',
  'special day', 'awareness', '国际', 'unofficial'
];

function matchesAny(value, patterns) {
  return patterns.some(pattern => value.includes(pattern));
}

/**
 * Map any provider-supplied type string (or array of them) onto a canonical
 * holiday type. Unknown values fall back to `observance`, the most
 * conservative bucket: it never claims a day is statutory.
 *
 * @param {unknown} rawType
 * @returns {HolidayType | null}
 */
function classifyHolidayType(rawType) {
  const value = (Array.isArray(rawType) ? rawType.join(' ') : String(rawType || ''))
    .toLowerCase()
    .trim();

  if (!value) return null;
  if (HOLIDAY_TYPES.includes(/** @type {HolidayType} */ (value))) {
    return /** @type {HolidayType} */ (value);
  }

  // Order matters: "National holiday, Christian" is statutory first.
  if (matchesAny(value, PUBLIC_PATTERNS)) return 'public';
  if (matchesAny(value, SEASONAL_PATTERNS)) return 'seasonal';
  if (matchesAny(value, RELIGIOUS_PATTERNS)) return 'religious';
  if (matchesAny(value, CULTURAL_PATTERNS)) return 'cultural';
  if (matchesAny(value, OBSERVANCE_PATTERNS)) return 'observance';

  return null;
}

/** @param {unknown} rawType @returns {HolidayType} */
export function normalizeHolidayType(rawType) {
  return classifyHolidayType(rawType) ?? 'observance';
}

/**
 * Display-type helper only, not the country-default dataset scope.
 * @param {string} type
 * @returns {'public' | 'extended'}
 */
export function getScopeForType(type) {
  return type === 'public' ? SCOPE_PUBLIC : SCOPE_EXTENDED;
}

/**
 * The `scope` query parameter, normalized. Without a selected region it
 * selects the country-default calendar; the jurisdiction-aware filter
 * determines applicable statutory rows when a region is supplied.
 *
 * @param {unknown} value
 * @returns {'public' | 'all'}
 */
export function normalizeScopeParam(value) {
  const normalized = String(value || '').toLowerCase();
  if (normalized === 'all' || normalized === 'extended') return 'all';
  return SCOPE_PUBLIC;
}

// The subtypes that make a calculated observance astronomical rather than
// cultural. Regional markers ('celtic-season', 'indian-season', …) are
// cultural despite the word in their name, so this is a closed set, never a
// substring test.
const SEASONAL_SUBTYPES = new Set(['solar-term', 'astronomical']);

/**
 * @param {unknown} subtype
 * @returns {boolean}
 */
export function isSeasonalSubtype(subtype) {
  return SEASONAL_SUBTYPES.has(String(subtype || '').toLowerCase());
}
