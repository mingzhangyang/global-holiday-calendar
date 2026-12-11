// Holiday API handler.
//
// Contract:
//   GET /api/holidays?year=2026&country=US               → statutory days only
//   GET /api/holidays?year=2026&countries=US,GB&scope=all → batch, everything
//
// `scope` defaults to `public`: only days that actually close offices. Every
// other observance (bank days, optional days, solar terms, equinoxes,
// regional seasonal markers) is `extended` and is returned only on request.
//
// The data is the build-time dataset (dataset/build.mjs), served by this
// Worker's own ASSETS binding: no third-party API is called at request time.

import { getCountryCode, getCountryName, isValidCountryCode, parseCountryParams } from './countries.js';
import { SCOPE_PUBLIC, normalizeScopeParam } from '../shared/holiday-taxonomy.js';
import { MAX_BATCH_COUNTRIES } from '../shared/api-limits.js';
import { validateRows } from '../dataset/lib/contract.mjs';

export const MIN_YEAR = 2015;
export const MAX_YEAR = 2035;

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

export async function handleHolidays(request, env) {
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
        return { code, ...await getCountryHolidayData(year, code, env) };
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

// Any origin works: the ASSETS binding only looks at the path.
const ASSET_ORIGIN = 'https://assets.local';

/** Fetch one generated dataset file through the ASSETS binding. */
export async function readDatasetFile(env, path) {
  return env.ASSETS.fetch(new Request(`${ASSET_ORIGIN}/data/${path}`));
}

function unavailable(reason) {
  return { holidays: [], quality: { status: 'unavailable', reason } };
}

/**
 * True only for a shard that satisfies the same record contract the build
 * enforced (dataset/lib/contract.mjs): the right country and year, at least one
 * public holiday, dates inside the year, scope matching type, unique UIDs. An
 * empty or damaged asset is unavailable, never a valid empty calendar.
 */
export function isValidShard(shard, code, year) {
  if (shard?.country !== code || shard.year !== year || !Array.isArray(shard.holidays)) return false;
  try {
    validateRows(shard.holidays.map(row => ({ ...row, countryCode: code })), code, year);
    return true;
  } catch {
    return false;
  }
}

/**
 * A missing shard is `unsupported` only when the generated country list says
 * the dataset does not cover the country. A covered country with a missing
 * file, or a list that cannot be read, is `unavailable`: a read failure must
 * never establish a lack of coverage.
 */
async function classifyMissingShard(env, code) {
  try {
    const response = await readDatasetFile(env, 'countries.json');
    if (!response.ok) return unavailable('dataset shard missing; country list unreadable');
    const data = await response.json();
    if (!Array.isArray(data?.countries) || data.countries.length === 0) {
      return unavailable('dataset shard missing; country list malformed');
    }
    return data.countries.some(country => country?.code === code)
      ? unavailable('dataset shard missing')
      : { holidays: [], quality: { status: 'unsupported' } };
  } catch {
    return unavailable('dataset shard missing; country list unreadable');
  }
}

/**
 * All holidays for one country and year, public and extended alike, so
 * switching scope in the UI is a filter rather than another lookup.
 *
 * A country the dataset does not cover is `unsupported`; a covered country
 * whose shard is missing, unreadable or invalid is `unavailable`, never an
 * empty year.
 */
export async function getCountryHolidayData(year, countryCode, env) {
  const code = getCountryCode(countryCode);
  if (!isValidCountryCode(code) || !Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    return { holidays: [], quality: { status: 'unsupported' } };
  }

  let shard;
  try {
    const response = await readDatasetFile(env, `holidays/${code}/${year}.json`);
    if (response.status === 404) return classifyMissingShard(env, code);
    if (!response.ok) return unavailable(`dataset responded ${response.status}`);
    shard = await response.json();
  } catch (error) {
    console.error(`Dataset read failed for ${code} ${year}:`, error.message);
    return unavailable('dataset unreadable');
  }
  if (!isValidShard(shard, code, year)) return unavailable('dataset shard malformed');

  const countryName = shard.countryName || getCountryName(code);
  const holidays = shard.holidays.map(row => withCulturalInfo({
    ...row,
    countryCode: code,
    country: countryName,
    description: row.description || describe(row, countryName)
  }));
  return {
    holidays,
    quality: { status: 'complete', sources: { dataset: 'ok' }, dataset: `${shard.source}@${shard.sourceVersion}` }
  };
}

function describe(holiday, countryName) {
  const where = holiday.global ? countryName : `parts of ${countryName}`;
  // providerType 'public' outside scope=public: a local holiday, statutory
  // only in a minority of the country's regions.
  if (holiday.scope === SCOPE_PUBLIC || holiday.providerType === 'public') return `${holiday.name} is a public holiday in ${where}.`;
  if (holiday.providerType === 'bank') return `${holiday.name} is a bank holiday in ${where}; many offices close, but it is not a statutory public holiday.`;
  return `${holiday.name} is observed in ${where}.`;
}

export class SourceUnavailable extends Error {
  constructor(source) {
    super(`${source} unavailable`);
    this.name = 'SourceUnavailable';
    this.source = source;
  }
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
