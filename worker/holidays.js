// Holiday API handler.
//
// Contract:
//   GET /api/holidays?year=2026&country=US               → statutory days only
//   GET /api/holidays?year=2026&countries=US,GB&scope=all → batch, everything
//
// `scope` defaults to `public`: only days that actually close offices. Every
// other observance (Calendarific's observances, solar terms, equinoxes,
// regional seasonal markers) is `extended` and is returned only on request.

import { getCountryCode, getCountryName, isValidCountryCode, parseCountryParams } from './countries.js';
import {
  SCOPE_EXTENDED,
  SCOPE_PUBLIC,
  getScopeForType,
  hasRecognizedHolidayType,
  normalizeHolidayType,
  normalizeNagerType,
  normalizeScopeParam
} from '../shared/holiday-taxonomy.js';
import { MAX_BATCH_COUNTRIES } from '../shared/api-limits.js';
import { getCulturalObservances } from './observances.js';
import { datasetEnabled, getDatasetCountryYear } from './dataset.js';

const MIN_YEAR = 2015;
const MAX_YEAR = 2035;
// Bumped whenever the shape or the content of a cached payload changes, so
// a deployed edge cache cannot keep serving the previous version for a day.
// v4: a failed upstream lookup is no longer stored as an empty year.
// v6: provider classifications must be validated before caching.
const CACHE_VERSION = '6';

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

function jsonResponse(data, { status = 200, cacheControl = 'public, max-age=86400' } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      'Cache-Control': cacheControl
    }
  });
}

function errorResponse(message, status) {
  return jsonResponse({ error: message }, { status, cacheControl: 'no-store' });
}

export function parseYear(value) {
  const year = parseInt(value ?? '', 10);
  if (Number.isNaN(year)) return null;
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return year;
}

export async function handleHolidays(request, env, ctx) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'GET') {
    return errorResponse('Method not allowed', 405);
  }

  try {
    const year = parseYear(url.searchParams.get('year') || new Date().getUTCFullYear().toString());
    if (year === null) {
      return errorResponse(`Invalid year. Must be between ${MIN_YEAR}-${MAX_YEAR}`, 400);
    }

    const isBatch = url.searchParams.has('countries');
    const countryCodes = parseCountryParams(url.searchParams, { max: MAX_BATCH_COUNTRIES });
    if (countryCodes.length === 0) {
      return errorResponse('Invalid country. Use ISO 3166-1 alpha-2 codes, e.g. country=US', 400);
    }

    const scope = normalizeScopeParam(url.searchParams.get('scope'));
    // `description=false` trims prose from the payload; the search index uses it.
    const includeDescription = url.searchParams.get('description') !== 'false';

    // One country failing must not blank the rest of the batch: a code we
    // could not answer for is reported in `failed` and left out of
    // `countries`, so the client can tell "no data" from "no holidays".
    const results = await Promise.all(countryCodes.map(async code => {
      try {
        return { code, ...await getCountryHolidayData(year, code, env, ctx) };
      } catch (error) {
        console.error(`Holiday lookup failed for ${code} ${year}:`, error.message);
        return { code, holidays: [], quality: { status: 'unavailable' } };
      }
    }));

    const byCountry = {};
    const qualityByCountry = {};
    const failed = [];
    let total = 0;
    for (const { code, holidays, quality } of results) {
      qualityByCountry[code] = quality;
      if (quality.status === 'unavailable') {
        failed.push(code);
        continue;
      }
      const shaped = shapeHolidays(holidays, scope, includeDescription);
      byCountry[code] = shaped;
      total += shaped.length;
    }
    const complete = results.every(result => result.quality.status === 'complete');
    const responseOptions = complete ? undefined : { cacheControl: 'no-store' };
    if (failed.length === countryCodes.length) {
      return jsonResponse({ error: 'Holiday lookup failed', year, scope, qualityByCountry, failed },
        { status: 502, cacheControl: 'no-store' });
    }
    if (isBatch || countryCodes.length > 1) {
      return jsonResponse({ year, scope, countries: byCountry, qualityByCountry, total,
        ...(failed.length ? { failed } : {}) }, responseOptions);
    }
    const code = countryCodes[0];
    return jsonResponse({ year, scope, country: getCountryName(code), countryCode: code,
      holidays: byCountry[code], qualityByCountry, total }, responseOptions);
  } catch (error) {
    console.error('Worker error:', error.stack || error);
    return jsonResponse(
      { error: 'Internal server error' },
      { status: 500, cacheControl: 'no-store' }
    );
  }
}

/**
 * Strip the prose fields from a holiday record (the search index does not
 * need them and they dominate the payload).
 */
export function omitProse(holiday) {
  const trimmed = { ...holiday };
  delete trimmed.description;
  delete trimmed.culturalInfo;
  return trimmed;
}

function shapeHolidays(holidays, scope, includeDescription) {
  const scoped = scope === 'all'
    ? holidays
    : holidays.filter(holiday => holiday.scope === SCOPE_PUBLIC);

  if (includeDescription) {
    return scoped;
  }

  return scoped.map(omitProse);
}

/**
 * All known holidays for one country and year, normalized and de-duplicated.
 *
 * The edge cache always holds the full (public + extended) set so switching
 * scope in the UI is a filter, not another origin fetch.
 */
export async function getCountryHolidayData(year, countryCode, env, ctx) {
  const code = getCountryCode(countryCode);
  if (!isValidCountryCode(code)) return { holidays: [], quality: { status: 'unsupported' } };
  // The released dataset caches its own verified shards; see worker/dataset.js.
  if (datasetEnabled(env)) {
    const countryName = getCountryName(code);
    const data = await getDatasetCountryYear(env, code, year, countryName);
    return { ...data, holidays: data.holidays.map(holiday => withCulturalInfo(holiday, countryName)) };
  }
  const cache = caches.default;
  const cacheKey = new Request(
    `https://holiday-cache.internal/holidays?year=${year}&country=${code}&v=${CACHE_VERSION}&secondary=${Boolean(env?.CALENDARIFIC_API_KEY)}`,
    { method: 'GET' }
  );
  const cached = await cache.match(cacheKey);
  if (cached) {
    try {
      const data = await cached.json();
      if (Array.isArray(data.holidays) && data.quality?.status === 'complete') return data;
    } catch (error) {
      console.warn('Discarding unreadable holiday cache entry:', error.message);
    }
  }
  const data = await fetchHolidays(year, code, env);
  if (data.quality.status === 'complete') {
    const cacheableResponse = new Response(JSON.stringify(data), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' }
    });
    if (ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, cacheableResponse));
    else await cache.put(cacheKey, cacheableResponse);
  }
  return data;
}

export async function getCountryHolidays(year, countryCode, env, ctx) {
  const data = await getCountryHolidayData(year, countryCode, env, ctx);
  if (data.quality.status !== 'complete') throw new SourceUnavailable('holiday data');
  return data.holidays;
}

async function fetchHolidays(year, countryCode, env) {
  const sources = { nager: 'unavailable', calendarific: env?.CALENDARIFIC_API_KEY ? 'unavailable' : 'disabled' };
  let nagerHolidays = [];
  let calendarificHolidays = [];
  try {
    const result = await fetchFromNager(year, countryCode);
    sources.nager = result.status;
    nagerHolidays = result.holidays;
  } catch (error) {
    console.warn(`Nager unavailable for ${countryCode} ${year}:`, error.message);
  }
  if (env?.CALENDARIFIC_API_KEY) {
    try {
      calendarificHolidays = await fetchFromCalendarific(year, countryCode, env.CALENDARIFIC_API_KEY);
      sources.calendarific = 'ok';
    } catch (error) {
      console.warn(`Calendarific unavailable for ${countryCode} ${year}:`, error.message);
    }
  }
  const status = classifyQuality(sources, calendarificHolidays.some(holiday => holiday.scope === SCOPE_PUBLIC));
  const quality = { status, sources, updatedAt: new Date().toISOString() };
  if (status === 'unavailable') return { holidays: [], quality };
  const holidays = mergeHolidays([...nagerHolidays, ...calendarificHolidays, ...getCulturalObservances(year, countryCode)])
    .map(holiday => withCulturalInfo(holiday, getCountryName(countryCode)))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { holidays, quality };
}

// 'complete' means the configured providers answered and at least one has
// statutory coverage; it is not a claim of official or exhaustive coverage.
export function classifyQuality(sources, secondaryHasPublic) {
  if (sources.nager === 'ok') return sources.calendarific === 'unavailable' ? 'partial' : 'complete';
  if (sources.nager === 'unsupported') {
    if (sources.calendarific === 'ok' && secondaryHasPublic) return 'complete';
    if (sources.calendarific === 'unavailable' || sources.calendarific === 'ok') return 'partial';
    return 'unsupported';
  }
  return sources.calendarific === 'ok' ? 'partial' : 'unavailable';
}

export class SourceUnavailable extends Error {
  constructor(source) {
    super(`${source} unavailable`);
    this.name = 'SourceUnavailable';
    this.source = source;
  }
}

async function fetchFromNager(year, countryCode) {
  const apiUrl = `https://date.nager.at/api/v3/PublicHolidays/${year}/${countryCode}`;

  let response;
  try {
    response = await fetch(apiUrl, {
      headers: { 'User-Agent': 'Holiday-Calendar-Worker/1.0' },
      // Cache only normalized, validated results in the Worker cache.
      cf: { cacheTtlByStatus: { '200-599': -1 } }
    });
  } catch (error) {
    console.error(`Nager API request failed for ${countryCode} ${year}:`, error.message);
    throw new SourceUnavailable('nager');
  }

  if (!response.ok) {
    console.error(`Nager API error ${response.status} for ${countryCode} ${year}`);
    throw new SourceUnavailable('nager');
  }

  // 204 means this provider does not cover the country/year. A malformed
  // successful response is a failure, not a confirmed empty dataset.
  if (response.status === 204) return { status: 'unsupported', holidays: [] };
  const body = await response.text();
  const data = JSON.parse(body);
  if (!Array.isArray(data) || !data.every(holiday =>
    validProviderRecord(holiday?.name, holiday?.date) && validNagerTypes(holiday.types))) {
    throw new SourceUnavailable('nager');
  }

  const countryName = getCountryName(countryCode);

  return { status: 'ok', holidays: data.map(holiday => {
    const type = normalizeNagerType(holiday.types);
    const date = toDateOnly(holiday.date);

    return {
      id: `nager-${date}-${slug(holiday.name)}`,
      name: holiday.name,
      localName: holiday.localName || holiday.name,
      date,
      country: countryName,
      countryCode,
      type,
      scope: getScopeForType(type),
      source: 'nager',
      global: holiday.global,
      fixed: holiday.fixed,
      description: `${holiday.name} is a ${type === 'public' ? 'public holiday' : 'day observed'} in ${countryName}.`
    };
  }) };
}

async function fetchFromCalendarific(year, countryCode, apiKey) {
  const apiUrl = `https://calendarific.com/api/v2/holidays?api_key=${apiKey}&country=${countryCode}&year=${year}`;

  const response = await fetch(apiUrl, {
    headers: { 'User-Agent': 'Holiday-Calendar-Worker/1.0' }
  });

  if (!response.ok) {
    console.error(`Calendarific API error ${response.status} for ${countryCode} ${year}`);
    throw new SourceUnavailable('calendarific');
  }

  const data = await response.json();

  if (!Array.isArray(data.response?.holidays) ||
      !data.response.holidays.every(holiday =>
        validProviderRecord(holiday?.name, holiday?.date?.iso) &&
        hasRecognizedHolidayType(holiday.primary_type || holiday.type))) {
    throw new SourceUnavailable('calendarific');
  }

  const countryName = getCountryName(countryCode);

  return data.response.holidays.map(holiday => {
    // Astronomical events come back as full ISO datetimes
    // ("2026-06-21T08:24:00+08:00"); keep only the calendar date.
    const date = toDateOnly(holiday.date?.iso);
    const rawType = holiday.primary_type || holiday.type;
    const type = normalizeHolidayType(rawType);

    return {
      id: `calendarific-${date}-${slug(holiday.name)}`,
      name: holiday.name,
      localName: holiday.name,
      date,
      country: countryName,
      countryCode,
      type,
      subtype: typeof holiday.primary_type === 'string' ? holiday.primary_type : undefined,
      scope: getScopeForType(type),
      source: 'calendarific',
      description: holiday.description || `${holiday.name} is observed in ${countryName}.`,
      canonical_url: holiday.canonical_url
    };
  });
}

// Nager's types field is a nonempty array of documented enum values.
const NAGER_TYPES = new Set(['public', 'bank', 'school', 'authorities', 'optional', 'observance']);

function validNagerTypes(types) {
  return Array.isArray(types) && types.length > 0 && types.every(type =>
    typeof type === 'string' && NAGER_TYPES.has(type.toLowerCase()));
}

function validProviderRecord(name, rawDate) {
  if (typeof name !== 'string' || !name.trim() || typeof rawDate !== 'string') return false;
  const date = toDateOnly(rawDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function toDateOnly(value) {
  return typeof value === 'string' ? value.split('T')[0] : String(value ?? '');
}

function slug(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function normalizeName(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when `name` is exactly this record's English or local name. */
export function matchesHolidayName(holiday, name) {
  const target = normalizeName(name);
  if (!target) return false;
  return normalizeName(holiday?.name) === target || normalizeName(holiday?.localName) === target;
}

// Nager is authoritative for statutory days; Calendarific fills in the rest;
// calculated observances come last and never displace a real holiday.
const SOURCE_PRIORITY = { nager: 3, calendarific: 2 };

function sourceRank(holiday) {
  return SOURCE_PRIORITY[holiday.source] ?? 1;
}

/**
 * Overlay `winner` onto `loser`, ignoring keys the winner only declares.
 *
 * Object spread skips *missing* keys but not keys present with the value
 * `undefined`, so a plain `{...loser, ...winner}` lets a source that merely
 * mentions a field (Calendarific always writes `subtype`, sometimes as
 * undefined) erase the other source's real value.
 */
function mergeDefined(loser, winner) {
  const merged = { ...loser };

  Object.entries(winner).forEach(([key, value]) => {
    if (value !== undefined) merged[key] = value;
  });

  return merged;
}

/**
 * Collapse the same day reported by several sources into one entry, keeping
 * the highest-priority record and backfilling fields the winner lacks.
 */
export function mergeHolidays(holidays) {
  const byKey = new Map();

  holidays
    .filter(holiday => /^\d{4}-\d{2}-\d{2}$/.test(holiday.date))
    .forEach(holiday => {
      const key = `${holiday.date}-${normalizeName(holiday.name)}`;
      const existing = byKey.get(key);

      if (!existing) {
        byKey.set(key, holiday);
        return;
      }

      const winner = sourceRank(holiday) > sourceRank(existing) ? holiday : existing;
      const loser = winner === holiday ? existing : holiday;

      byKey.set(key, {
        ...mergeDefined(loser, winner),
        // A statutory classification from any source wins: Calendarific often
        // knows a day is national when Nager files it as an observance.
        type: winner.type === 'public' || loser.type === 'public' ? 'public' : winner.type,
        scope:
          winner.scope === SCOPE_PUBLIC || loser.scope === SCOPE_PUBLIC
            ? SCOPE_PUBLIC
            : SCOPE_EXTENDED,
        localName: winner.localName || loser.localName,
        description: winner.description || loser.description,
        culturalInfo: winner.culturalInfo || loser.culturalInfo
      });
    });

  return [...byKey.values()];
}

// Curated context for the handful of holidays where a generic sentence would
// be worse than nothing. Anything not listed simply has no culturalInfo and
// the client shows its own fallback copy.
const CULTURAL_INFO = new Map([
  ["new year's day", {
    origin: 'Ancient Babylonian new-year rites, fixed to 1 January by the Julian calendar',
    significance: 'Marks the beginning of the Gregorian calendar year',
    traditions: 'Fireworks, resolutions, parties, family gatherings'
  }],
  ['christmas day', {
    origin: 'Christian tradition',
    significance: 'Celebrates the birth of Jesus Christ',
    traditions: 'Gift-giving, family meals, Christmas trees, church services'
  }],
  ['independence day', {
    origin: 'National liberation movements',
    significance: 'Commemorates national independence',
    traditions: 'Parades, fireworks, patriotic displays, national flags'
  }],
  ['labour day', {
    origin: "International workers' movement",
    significance: 'Honours workers and labour rights',
    traditions: "Parades, demonstrations, workers' rallies"
  }],
  ['labor day', {
    origin: "International workers' movement",
    significance: 'Honours workers and labour rights',
    traditions: "Parades, demonstrations, workers' rallies"
  }],
  ['easter sunday', {
    origin: 'Christian tradition',
    significance: 'Celebrates the resurrection of Jesus Christ',
    traditions: 'Easter eggs, church services, family gatherings'
  }],
  ['立春', {
    origin: 'Ancient Chinese astronomical observations',
    significance: 'Beginning of Spring — the first of the 24 solar terms',
    traditions: 'Spring cleaning, eating spring rolls, agricultural preparations'
  }],
  ['春分', {
    origin: 'Ancient Chinese astronomical observations',
    significance: 'Spring Equinox — day and night are equal in length',
    traditions: 'Balancing eggs, kite flying, spring outings'
  }],
  ['清明', {
    origin: 'Ancient Chinese astronomical observations',
    significance: 'Clear and Bright — tomb sweeping and honouring ancestors',
    traditions: 'Tomb sweeping, ancestor worship, spring outings'
  }],
  ['夏至', {
    origin: 'Ancient Chinese astronomical observations',
    significance: 'Summer Solstice — the longest day of the year',
    traditions: 'Eating cold noodles, celebrating yang energy'
  }],
  ['秋分', {
    origin: 'Ancient Chinese astronomical observations',
    significance: 'Autumn Equinox — harvest time and balance',
    traditions: 'Harvest celebrations, moon viewing, family reunions'
  }],
  ['冬至', {
    origin: 'Ancient Chinese astronomical observations',
    significance: 'Winter Solstice — the longest night and the return of yang',
    traditions: 'Eating dumplings or tangyuan, family gatherings'
  }],
  ['節分', {
    origin: 'Japanese seasonal tradition',
    significance: 'Seasonal transition — driving away misfortune',
    traditions: 'Bean throwing (mamemaki), eating ehomaki rolls'
  }],
  ['imbolc', {
    origin: 'Ancient Celtic tradition',
    significance: 'Beginning of spring — the lambing season',
    traditions: "Candle lighting, Brigid's cross making, spring cleaning"
  }],
  ['beltane', {
    origin: 'Ancient Celtic tradition',
    significance: 'Beginning of summer — a fertility celebration',
    traditions: 'Maypole dancing, bonfires, flower crowns'
  }],
  ['samhain', {
    origin: 'Ancient Celtic tradition',
    significance: 'Beginning of winter — the harvest ends and ancestors are honoured',
    traditions: 'Bonfires, divination, ancestor remembrance'
  }]
]);

function withCulturalInfo(holiday, countryName) {
  if (holiday.culturalInfo) {
    return holiday;
  }

  const name = normalizeName(holiday.name);
  const localName = normalizeName(holiday.localName);

  const match = CULTURAL_INFO.get(name) || CULTURAL_INFO.get(localName);

  if (!match) {
    return holiday;
  }

  return { ...holiday, culturalInfo: match, country: holiday.country || countryName };
}
