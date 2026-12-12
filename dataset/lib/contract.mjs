// The normalized holiday record contract shared by the generator, the build
// step and the tests. No Node-only or provider dependencies.
import { countryDefaultScope, legalNatureFor, validJurisdictionInventory } from '../../shared/holiday-jurisdictions.js';

export const SCHEMA = 'global-holiday-dataset-v2';
export const MIN_YEAR = 2015;
export const MAX_YEAR = 2035;
export const SOURCE = 'date-holidays';
export const SOURCE_VERSION = '3.26.0';
export const LICENSE = 'CC-BY-SA-3.0';
export const TYPES = new Set(['public', 'bank', 'school', 'optional', 'observance']);
export const CANONICAL = new Set(['public', 'religious', 'cultural', 'seasonal', 'observance']);

export const nonempty = x => typeof x === 'string' && x.trim() !== '';
export const isCountry = x => typeof x === 'string' && /^[A-Z]{2}$/.test(x);
export const isYear = x => Number.isInteger(x) && x >= MIN_YEAR && x <= MAX_YEAR;

export function assert(ok, message) {
  if (!ok) throw new Error(message);
}

export function isDate(date, year) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) !== year) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

// The ICS event UID. worker/ics.js builds the same string; a record that would
// collide with another one in the same feed is rejected at build time.
export const eventUid = h =>
  `${h.date.replace(/-/g, '')}-${encodeURIComponent(h.name.trim())}-${h.countryCode}@global-holiday-calendar`;

export function canonicalType(type) {
  assert(TYPES.has(type), `unknown date-holidays type: ${type}`);
  // `bank` means banks/offices close; it is not a statutory public holiday
  // (e.g. JP Jan 2/3 and Dec 31). It stays out of scope=public and keeps its
  // provider type in `providerType`.
  return type === 'public' ? 'public' : type === 'school' || type === 'optional' ? 'cultural' : 'observance';
}

export function sortUnique(values) {
  return [...new Set(values)].sort();
}

export function canonicalJson(value) {
  const sort = x => Array.isArray(x)
    ? x.map(sort)
    : x && typeof x === 'object'
      ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sort(x[k])]))
      : x;
  return JSON.stringify(sort(value)) + '\n';
}

export async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}

export function validateRows(rows, country, year, inventory) {
  assert(isCountry(country) && isYear(year) && Array.isArray(rows) && rows.length > 0, 'empty or invalid dataset');
  assert(validJurisdictionInventory(country, inventory), 'invalid jurisdiction inventory');
  const jurisdiction = new RegExp(`^${country}(?:/[A-Z0-9_-]+){0,2}$`);
  const subdivision = new RegExp(`^${country}-[A-Z0-9]{1,3}$`);
  const seen = new Set();
  for (const h of rows) {
    assert(
      h?.countryCode === country && isDate(h.date, year) && nonempty(h.name) && nonempty(h.localName) &&
      CANONICAL.has(h.type) && h.scope === countryDefaultScope(h.type, h.global) &&
      typeof h.global === 'boolean' && typeof h.substitute === 'boolean' &&
      Array.isArray(h.jurisdictions) && h.jurisdictions.length && h.jurisdictions.every(j => typeof j === 'string' && jurisdiction.test(j)) &&
      Array.isArray(h.subdivisionCodes) && h.subdivisionCodes.every(s => typeof s === 'string' && subdivision.test(s)),
      'invalid normalized holiday'
    );
    assert(!h.global || (h.jurisdictions.length === 1 && h.jurisdictions[0] === country && h.subdivisionCodes.length === 0), 'invalid nationwide metadata');
    assert(h.global || !h.jurisdictions.includes(country), 'ambiguous regional metadata');
    assert(new Set(h.jurisdictions).size === h.jurisdictions.length && h.jurisdictions.every(path => inventory.includes(path)), 'unknown or duplicate holiday jurisdiction');
    assert(h.providerType === undefined || TYPES.has(h.providerType), 'invalid provider type');
    assert(h.legalNature === legalNatureFor(h.type, h.providerType) && (h.type === 'public') === (h.legalNature === 'statutory'), 'invalid legal nature');
    const uid = eventUid(h);
    assert(!seen.has(uid), `duplicate UID: ${uid}`);
    seen.add(uid);
  }
  // Preserve the existing fail-closed gate: a missing root calendar must
  // not silently become an empty default calendar. Any genuine root-less
  // country needs an explicit reviewed country policy, not a majority guess.
  assert(rows.some(h => h.scope === 'public'), 'no public holidays in country default');
  return rows;
}
