// Holiday data access: one request per (year, country, scope), shared by
// every view. The month grid, the list, the widgets and the search index all
// read through this module, so a month is fetched once no matter how many
// components need it.

import { toDateKey, toMonthPrefix } from '../utils/dateUtils';
import { getHolidayType } from '../utils/holidayColors';
import { toCountryCode, toCountryCodes } from './countryService';
import { MAX_BATCH_COUNTRIES } from '../../shared/api-limits.js';
import { countryDefaultScope } from '../../shared/holiday-jurisdictions.js';
import { fetchRegionalYear, validRegion } from './regionalCalendar';
import type { CalendarBasis, Holiday, HolidayLike, HolidaysByDate, RequestScope, HolidayDataQuality, HolidayQualityByCountry } from '../types';

interface CacheEntry {
  data: Holiday[];
  expiry: number;
  quality: HolidayDataQuality;
}

interface FetchOptions {
  scope?: RequestScope;
  includeDescription?: boolean;
  jurisdiction?: string | null;
  calendarBasis?: CalendarBasis | null;
}

export interface HolidayFetchResult {
  byCountry: Record<string, Holiday[]>;
  failedCountries: string[];
  qualityByCountry: HolidayQualityByCountry;
}

interface CountryResult {
  holidays?: Holiday[];
  quality: HolidayDataQuality;
}

const HOLIDAYS_WORKER_URL = '/api/holidays';
const HOLIDAY_INFO_WORKER_URL = '/api/holiday-info';

const CACHE_DURATION = 24 * 60 * 60 * 1000;
const CACHE_STORAGE_PREFIX = 'holiday-cache-v9';

const memoryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<CountryResult>>();

function createApiUrl(path: string): URL {
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  return new URL(path, baseUrl);
}

// `includeDescription` is part of the key: a prose-free payload and a full
// one are different data, and sharing an entry would let a search-index fetch
// serve description-less records to the modal for the next 24 hours.
function getCacheKey(
  year: number,
  countryCode: string,
  scope: RequestScope,
  includeDescription: boolean
): string {
  return `${year}:${countryCode}:${scope}:${includeDescription ? 'full' : 'lean'}`;
}

function getStorageKey(cacheKey: string): string {
  return `${CACHE_STORAGE_PREFIX}:${cacheKey}`;
}

function readPersistedEntry(cacheKey: string): CacheEntry | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem(getStorageKey(cacheKey));
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.data) || !parsed?.expiry || parsed.quality?.status !== 'complete') return null;

    return parsed;
  } catch (error) {
    console.warn('Error reading persisted holiday cache:', error);
    return null;
  }
}

function persistEntry(cacheKey: string, entry: CacheEntry): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(getStorageKey(cacheKey), JSON.stringify(entry));
  } catch (error) {
    console.warn('Error persisting holiday cache:', error);
  }
}

function setCacheEntry(cacheKey: string, data: Holiday[], quality: HolidayDataQuality): void {
  if (quality.status !== 'complete') return;
  const entry = { data, quality: { ...quality, updatedAt: quality.updatedAt || new Date().toISOString() }, expiry: Date.now() + CACHE_DURATION };
  memoryCache.set(cacheKey, entry);
  persistEntry(cacheKey, entry);
}

function readCacheEntry(
  year: number,
  countryCode: string,
  scope: RequestScope,
  includeDescription: boolean,
  allowStale = false
): CacheEntry | null {
  // Preference order: the exact payload first, then anything that is a
  // superset of it. A full-prose entry answers a prose-free request as-is,
  // and an extended entry answers a `public` one once filtered.
  const candidates: { key: string; publicOnly: boolean }[] = [
    { key: getCacheKey(year, countryCode, scope, includeDescription), publicOnly: false }
  ];

  if (!includeDescription) {
    candidates.push({ key: getCacheKey(year, countryCode, scope, true), publicOnly: false });
  }

  if (scope === 'public') {
    candidates.push({ key: getCacheKey(year, countryCode, 'all', includeDescription), publicOnly: true });

    if (!includeDescription) {
      candidates.push({ key: getCacheKey(year, countryCode, 'all', true), publicOnly: true });
    }
  }

  for (const { key, publicOnly } of candidates) {
    const cached = memoryCache.get(key) || readPersistedEntry(key);
    if (!cached || (!allowStale && cached.expiry <= Date.now())) continue;

    memoryCache.set(key, cached);
    return { ...cached, data: publicOnly ? cached.data.filter(holiday => holiday.scope === 'public') : cached.data };
  }

  return null;
}

function normalizeScope(scope: string | undefined): RequestScope {
  return scope === 'all' || scope === 'extended' ? 'all' : 'public';
}

/**
 * Bring an API record (or a stale cache entry from an older release) into the
 * shape the UI expects.
 */
function normalizeHoliday(holiday: HolidayLike, countryCode: string): Holiday {
  const code = String(holiday.countryCode || countryCode || '').toUpperCase();
  const type = getHolidayType(holiday);

  return {
    ...holiday,
    name: holiday.name ?? holiday.localName ?? '',
    date: String(holiday.date || '').split('T')[0],
    type,
    scope: holiday.scope || countryDefaultScope(type, holiday.global !== false),
    countryCode: code,
    countryCodes: holiday.countryCodes || [code],
    localName: holiday.localName || holiday.name
  };
}

async function requestBatch(
  year: number,
  countryCodes: string[],
  scope: RequestScope,
  includeDescription: boolean
): Promise<Record<string, CountryResult>> {
  const url = createApiUrl(HOLIDAYS_WORKER_URL);
  url.searchParams.set('year', String(year));
  url.searchParams.set('countries', countryCodes.join(','));
  url.searchParams.set('scope', scope);
  if (!includeDescription) {
    url.searchParams.set('description', 'false');
  }

  const response = await fetch(url.toString(), { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Holiday API responded with ${response.status}`);
  }

  const data = await response.json();
  const countries = data.countries || (data.countryCode ? { [data.countryCode]: data.holidays } : {});
  const failed = new Set<string>(Array.isArray(data.failed) ? data.failed : []);

  return countryCodes.reduce<Record<string, CountryResult>>((result, code) => {
    const holidays = countries[code];
    const quality = readQuality(data.qualityByCountry?.[code]);
    if (failed.has(code) || !Array.isArray(holidays) || quality.status === 'unavailable') {
      result[code] = { quality: { ...quality, status: 'unavailable' } };
    } else {
      result[code] = { holidays: holidays.map((holiday: HolidayLike) => normalizeHoliday(holiday, code)), quality };
    }
    return result;
  }, {});
}

function readQuality(value: unknown): HolidayDataQuality {
  const quality = value as HolidayDataQuality | undefined;
  if (quality && ['complete', 'partial', 'unavailable', 'unsupported'].includes(quality.status)) return quality;
  // An older Worker without the quality contract must not seed the new cache.
  return { status: 'partial' };
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/**
 * Holidays for a year, keyed by country code. Cached per country, batched
 * per request, and de-duplicated across concurrent callers.
 *
 * Returns `{ byCountry, failedCountries }` — a partial failure keeps the
 * countries that did resolve instead of blanking the whole view.
 */
export async function fetchHolidays({
  year,
  countries,
  scope = 'public',
  includeDescription = true,
  jurisdiction = null,
  calendarBasis = null
}: FetchOptions & { year: number; countries: unknown }): Promise<HolidayFetchResult> {
  const codes = toCountryCodes(countries);
  const normalizedScope = normalizeScope(scope);
  if (jurisdiction !== null || calendarBasis !== null) {
    if (codes.length !== 1 || !validRegion(jurisdiction, codes[0])) {
      return { byCountry: {}, failedCountries: codes, qualityByCountry: Object.fromEntries(codes.map(code => [code, { status: 'unavailable' as const }])) };
    }
    const code = codes[0];
    const result = await fetchRegionalYear(year, code, jurisdiction, normalizedScope, includeDescription, calendarBasis);
    const available = result.quality.status === 'complete' || result.quality.status === 'partial';
    return { byCountry: available ? { [code]: result.holidays.map(row => normalizeHoliday(row, code)) } : {},
      failedCountries: available ? [] : [code], qualityByCountry: { [code]: result.quality } };
  }
  const byCountry: Record<string, Holiday[]> = {};
  const qualityByCountry: HolidayQualityByCountry = {};
  const missing: string[] = [];
  const pending: Promise<void>[] = [];
  const toRequest: string[] = [];

  function accept(code: string, result: CountryResult) {
    if (result.holidays) byCountry[code] = result.holidays;
    qualityByCountry[code] = result.quality;
  }
  function fallback(code: string): CountryResult {
    const stale = readCacheEntry(year, code, normalizedScope, includeDescription, true);
    return stale
      ? { holidays: stale.data, quality: { ...stale.quality, status: 'stale' } }
      : { quality: { status: 'unavailable' } };
  }
  function consume(code: string, promise: Promise<CountryResult>) {
    pending.push(promise.then(result => {
      accept(code, result.quality.status === 'unavailable' ? fallback(code) : result);
    }).catch(() => accept(code, fallback(code))));
  }
  for (const code of codes) {
    const cached = readCacheEntry(year, code, normalizedScope, includeDescription);
    if (cached) accept(code, { holidays: cached.data, quality: cached.quality });
    else missing.push(code);
  }
  for (const code of missing) {
    const requestKey = getCacheKey(year, code, normalizedScope, includeDescription);
    const existing = inFlightRequests.get(requestKey);
    if (existing) consume(code, existing);
    else toRequest.push(code);
  }
  for (const batch of chunk(toRequest, MAX_BATCH_COUNTRIES)) {
    const request = requestBatch(year, batch, normalizedScope, includeDescription);
    for (const code of batch) {
      const key = getCacheKey(year, code, normalizedScope, includeDescription);
      const countryRequest = request.then(result => {
        const entry = result[code] ?? { quality: { status: 'unavailable' } as HolidayDataQuality };
        if (entry.holidays) setCacheEntry(key, entry.holidays, entry.quality);
        return entry;
      }).finally(() => inFlightRequests.delete(key));
      inFlightRequests.set(key, countryRequest);
      consume(code, countryRequest);
    }
  }
  await Promise.all(pending);
  const failedCountries = codes.filter(code => qualityByCountry[code]?.status === 'unavailable');
  return { byCountry, failedCountries, qualityByCountry };
}

/**
 * Single-country helper kept for shared links and the .ics/search paths.
 */
export async function fetchHolidaysForCountry(
  year: number,
  countryCode: string,
  options: FetchOptions = {}
): Promise<Holiday[]> {
  const code = toCountryCode(countryCode);
  if (!code) return [];

  const { byCountry } = await fetchHolidays({ year, countries: [code], ...options });
  return byCountry[code] || [];
}

function normalizeName(name: unknown): string {
  return String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Collapse compatible country-level display records while retaining legal
 * differences and never merging regional applicability across countries.
 * This is presentation grouping, not canonical event identity.
 */
export function mergeAcrossCountries(holidays: Holiday[]): Holiday[] {
  type DisplayGroup = { holiday: Holiday; idsByCountry: Map<string, string | undefined> };
  const byKey = new Map<string, DisplayGroup[]>();
  const ordered: DisplayGroup[] = [];

  holidays.forEach(holiday => {
    const key = JSON.stringify([holiday.date, normalizeName(holiday.name), holiday.type, holiday.scope,
      holiday.legalNature, holiday.providerType, holiday.substitute === true,
      holiday.officialEvidence ? [holiday.countryCode, holiday.officialEvidence.scopeId, holiday.officialEvidence.officialId, holiday.id] : null,
      holiday.global === false ? [holiday.countryCode, holiday.id ?? [...(holiday.jurisdictions ?? [])].sort()] : null]);
    const countryCodes = [...new Set(holiday.countryCodes || [holiday.countryCode])];
    const groups = byKey.get(key) ?? [];
    // Group display across countries, not distinct identities within one country.
    const group = groups.find(candidate => countryCodes.every(code =>
      !candidate.idsByCountry.has(code) || candidate.idsByCountry.get(code) === holiday.id));
    if (!group) {
      const created = { holiday: { ...holiday, countryCodes },
        idsByCountry: new Map(countryCodes.map(code => [code, holiday.id])) };
      groups.push(created);
      byKey.set(key, groups);
      ordered.push(created);
      return;
    }
    const existing = group.holiday;
    for (const code of countryCodes) group.idsByCountry.set(code, holiday.id);
    existing.countryCodes = [...new Set([...existing.countryCodes, ...countryCodes])];
    if (existing.jurisdictions || holiday.jurisdictions) {
      existing.jurisdictions = [...new Set([...(existing.jurisdictions ?? []), ...(holiday.jurisdictions ?? [])])].sort();
    }
    existing.description = existing.description || holiday.description;
    existing.culturalInfo = existing.culturalInfo || holiday.culturalInfo;
  });

  return ordered.map(group => group.holiday);
}

function groupByDate(
  holidaysByCountry: Record<string, Holiday[]>,
  predicate?: (holiday: Holiday) => boolean
): HolidaysByDate {
  const flattened = Object.values(holidaysByCountry)
    .flat()
    .filter(holiday => (predicate ? predicate(holiday) : true));

  const byDate: HolidaysByDate = {};
  mergeAcrossCountries(flattened).forEach(holiday => {
    if (!byDate[holiday.date]) {
      byDate[holiday.date] = [];
    }
    byDate[holiday.date].push(holiday);
  });

  return byDate;
}

/**
 * Every holiday in a month, keyed by YYYY-MM-DD.
 */
export async function getHolidaysForMonth(
  year: number,
  month: number,
  countries: unknown = [],
  options: FetchOptions = {}
): Promise<{ holidaysByDate: HolidaysByDate; failedCountries: string[]; qualityByCountry: HolidayQualityByCountry }> {
  const codes = toCountryCodes(countries);
  if (codes.length === 0) {
    return { holidaysByDate: {}, failedCountries: [], qualityByCountry: {} };
  }

  const monthPrefix = toMonthPrefix(year, month);
  const { byCountry, failedCountries, qualityByCountry } = await fetchHolidays({ year, countries: codes, ...options });

  return {
    holidaysByDate: groupByDate(byCountry, holiday => holiday.date.startsWith(monthPrefix)),
    failedCountries,
    qualityByCountry
  };
}

/**
 * The next holidays on or after a date, looking past the end of the month —
 * and past the end of the year — so late December never shows "nothing
 * upcoming" while New Year's Day sits days away.
 */
export async function getUpcomingHolidayData({
  fromDate = new Date(),
  countries = [],
  scope = 'public',
  jurisdiction = null,
  calendarBasis = null,
  limit = 5
}: {
  fromDate?: Date;
  countries?: unknown;
  scope?: RequestScope;
  jurisdiction?: string | null;
  calendarBasis?: CalendarBasis | null;
  limit?: number;
} = {}): Promise<{ holidays: Holiday[]; incomplete: boolean }> {
  const codes = toCountryCodes(countries);
  if (codes.length === 0) return { holidays: [], incomplete: false };

  const fromKey = toDateKey(fromDate);
  const year = fromDate.getFullYear();

  let incomplete = false;
  const collect = async (targetYear: number): Promise<Holiday[]> => {
    const { byCountry, qualityByCountry } = await fetchHolidays({ year: targetYear, countries: codes, scope, jurisdiction, calendarBasis });
    incomplete ||= Object.values(qualityByCountry).some(quality => quality.status !== 'complete');
    return mergeAcrossCountries(Object.values(byCountry).flat());
  };

  let candidates = (await collect(year)).filter(holiday => holiday.date >= fromKey);

  // Within the last weeks of a year the answer usually lives in the next one.
  if (jurisdiction && incomplete) return { holidays: [], incomplete: true };
  if (candidates.length < limit) {
    const nextYear = await collect(year + 1).catch(() => { incomplete = true; return []; });
    candidates = [...candidates, ...nextYear.filter(holiday => holiday.date >= fromKey)];
  }

  if (jurisdiction && incomplete) return { holidays: [], incomplete: true };
  return { holidays: candidates.sort((a, b) => a.date.localeCompare(b.date)).slice(0, limit), incomplete };
}

export async function getUpcomingHolidays(options?: Parameters<typeof getUpcomingHolidayData>[0]): Promise<Holiday[]> {
  return (await getUpcomingHolidayData(options)).holidays;
}

/**
 * Cross-country search, executed at the edge.
 *
 * The alternative — downloading every supported country's year and filtering
 * in the browser — cost dozens of requests before the visitor had typed
 * anything.
 */
export async function searchHolidays(
  query: string,
  { year, scope = 'public', signal }: { year: number; scope?: RequestScope; signal?: AbortSignal }
): Promise<{ results: Holiday[]; qualityByCountry: HolidayQualityByCountry }> {
  const term = String(query || '').trim();
  if (term.length < 2) return { results: [], qualityByCountry: {} };

  const url = createApiUrl('/api/holidays/search');
  url.searchParams.set('q', term);
  url.searchParams.set('year', String(year));
  url.searchParams.set('scope', normalizeScope(scope));

  const response = await fetch(url.toString(), { signal, cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Search API responded with ${response.status}`);
  }

  const data = await response.json();
  if (!Array.isArray(data.results) || !data.qualityByCountry) throw new Error('Invalid search response');
  return {
    results: data.results.map((holiday: HolidayLike) => normalizeHoliday(holiday, holiday.countryCode ?? '')),
    qualityByCountry: Object.fromEntries(Object.entries(data.qualityByCountry).map(([code, value]) => [code, readQuality(value)]))
  };
}

const infoInFlight = new Map<string, Promise<string | null>>();

/**
 * Fetch AI-written background for a holiday. Coalesce identical requests
 * within the browser only; no cross-request Worker I/O is shared.
 */
export async function fetchHolidayInfo(
  holidayName: string,
  country: string,
  language = 'en',
  identity: { countryCode?: string; date?: string } = {}
): Promise<string | null> {
  const key = JSON.stringify([holidayName, country, language, identity.countryCode, identity.date]);
  const pending = infoInFlight.get(key);
  if (pending) return pending;

  const task = requestHolidayInfo(holidayName, country, language, identity);
  infoInFlight.set(key, task);
  try {
    return await task;
  } finally {
    if (infoInFlight.get(key) === task) infoInFlight.delete(key);
  }
}

async function requestHolidayInfo(
  holidayName: string,
  country: string,
  language: string,
  identity: { countryCode?: string; date?: string }
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const response = await fetch(HOLIDAY_INFO_WORKER_URL, {
      signal: controller.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        holiday: holidayName,
        country,
        language,
        countryCode: identity.countryCode,
        date: identity.date
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    return isValidHolidayInfo(data?.background) ? data.background : null;
  } catch (error) {
    console.error('Error fetching holiday info:', error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const INFO_CACHE_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_INFO_LENGTH = 24000; // matches the Worker's MAX_BACKGROUND_LENGTH

function isValidHolidayInfo(info: unknown): info is string {
  return typeof info === 'string' && info.trim().length > 0 && info.length <= MAX_INFO_LENGTH;
}

// Discard legacy entries whose identity was not validated by the Worker.
// Keys use the full date: the background is generated for that date, and two
// rows can share a name in one year. v4: fixed output format.
function getInfoCacheKey(holidayName: string, country: string, language: string, date?: string): string {
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : String(new Date().getUTCFullYear());
  return `holiday-info-v4:${JSON.stringify([holidayName, country, language, day])}`;
}

/**
 * The country part of a background's browser cache identity. A regional-only
 * row in the country-wide view (Georgia's 24 December Washington's Birthday)
 * carries its complete subdivision set, so it never shares an entry with the
 * national day of the same name. Use it for every read and write.
 */
export function getHolidayInfoCacheCountry(holiday: HolidayLike): string {
  const country = String(holiday.countryCode || holiday.country || '');
  const regions = holiday.global === false && !holiday.jurisdiction
    ? [...new Set((holiday.jurisdictions ?? []).filter(path => path.includes('/')))].sort() : [];
  return [country, ...regions].join('|');
}

/**
 * Read cached AI-generated holiday info from localStorage, or null if absent/expired.
 */
export function readCachedHolidayInfo(holidayName: string, country: string, language: string, date?: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const cacheKey = getInfoCacheKey(holidayName, country, language, date);
    const cachedData = window.localStorage.getItem(cacheKey);
    const cachedTimestamp = window.localStorage.getItem(`${cacheKey}-timestamp`);
    const timestamp = cachedTimestamp ? Number(cachedTimestamp) : NaN;
    const age = Date.now() - timestamp;
    return isValidHolidayInfo(cachedData) && Number.isFinite(timestamp) && age >= 0 && age <= INFO_CACHE_DURATION
      ? cachedData : null;
  } catch (error) {
    console.warn('Error reading cached holiday info:', error);
    return null;
  }
}

// Older v2/v3 entries can never be read again; free their space. Writes are
// rare (one per generated background), so the scan is cheap.
function pruneLegacyHolidayInfo(): void {
  const storage = window.localStorage;
  const legacy: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith('holiday-info-v2:') || key?.startsWith('holiday-info-v3:')) legacy.push(key);
  }
  legacy.forEach(key => storage.removeItem(key));
}

/**
 * Persist AI-generated holiday info to localStorage.
 */
export function writeCachedHolidayInfo(
  holidayName: string,
  country: string,
  language: string,
  info: string,
  date?: string
): void {
  if (typeof window === 'undefined' || !isValidHolidayInfo(info)) {
    return;
  }

  try {
    pruneLegacyHolidayInfo();
    const cacheKey = getInfoCacheKey(holidayName, country, language, date);
    window.localStorage.setItem(cacheKey, info);
    window.localStorage.setItem(`${cacheKey}-timestamp`, Date.now().toString());
  } catch (error) {
    console.warn('Error caching holiday info:', error);
  }
}

export function clearCache(): void {
  memoryCache.clear();
  inFlightRequests.clear();

  if (typeof window !== 'undefined') {
    Object.keys(window.localStorage)
      .filter(key => key.startsWith(`${CACHE_STORAGE_PREFIX}:`))
      .forEach(key => window.localStorage.removeItem(key));
  }
}
