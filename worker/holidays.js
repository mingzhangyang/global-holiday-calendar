// Holiday API handler.
//
// Contract:
//   GET /api/holidays?year=2026&country=US               → statutory days only
//   GET /api/holidays?year=2026&countries=US,GB&scope=all → batch, everything
//
// `scope=public` without a jurisdiction is the country-default root calendar.
// `scope=all` includes the complete country-wide inventory.
// Region queries require explicit rule-predicted mode; strict completeness is
// the default. The JSON calendar can opt into incomplete exact-path browsing.
//
// The data is the build-time dataset (dataset/build.mjs), served by this
// Worker's own ASSETS binding: no third-party API is called at request time.

import { getCountryCode, getCountryName, isValidCountryCode, parseCountryParams } from './countries.js';
import { READ_CORS_HEADERS, guardReadRequest } from './http.js';
import { normalizeScopeParam } from '../shared/holiday-taxonomy.js';
import { parsePublicJurisdictionSelection, selectHolidayRows } from '../shared/holiday-jurisdictions.js';
import { isCalendarBasis, parseCalendarBasis } from '../shared/calendar-basis.js';
import { MAX_BATCH_COUNTRIES } from '../shared/api-limits.js';
import { validateRows } from '../dataset/lib/contract.mjs';
import { PUBLIC_SCHEMA, IDENTITY_REGISTRY, validPublicIdentityRows } from '../shared/public-identity.js';
import { REGION_MODE, selectRegionalClaims, validRegionalLedger } from '../shared/regional-ledger.js';
import { isCoveredCountry } from './coverage.js';
import { officialPlans, verifyOfficialPublication, officialCountryRows, officialRegionSelection, availableOfficialScopes } from '../shared/official-publication.js';
import { applyCalculatedDateCorrections } from '../shared/calculated-date-corrections.js';
import { applyTraditionalFestivalAdditions } from '../shared/traditional-festival-additions.js';

export const MIN_YEAR = 2015;
export const MAX_YEAR = 2035;

export const CORS_HEADERS = READ_CORS_HEADERS;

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
  if (String(value ?? '').length !== 4 || !/^\d{4}$/.test(String(value))) return null;
  const year = Number(value);
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return year;
}

export function parseYearParam(params) {
  const years = params.getAll('year');
  return years.length > 1 ? null : parseYear(years[0] ?? String(new Date().getUTCFullYear()));
}

export async function handleHolidays(request, env) {
  const url = new URL(request.url);

  const guarded = guardReadRequest(request);
  if (guarded) return guarded;

  try {
    const year = parseYearParam(url.searchParams);
    if (year === null) {
      return errorResponse(`Invalid year. Must be between ${MIN_YEAR}-${MAX_YEAR}`, 400);
    }

    const isBatch = url.searchParams.has('countries');
    const countryCodes = parseCountryParams(url.searchParams, { max: MAX_BATCH_COUNTRIES });
    if (countryCodes.length === 0) {
      return errorResponse('Invalid country. Use ISO 3166-1 alpha-2 codes, e.g. country=US', 400);
    }

    const scope = normalizeScopeParam(url.searchParams.get('scope'));
    const { jurisdiction, error: jurisdictionError, status: jurisdictionStatus } = parsePublicJurisdictionSelection(url.searchParams, countryCodes);
    if (jurisdictionError) return errorResponse(jurisdictionError, jurisdictionStatus);
    const { basis: calendarBasis, error: basisError } = parseCalendarBasis(url.searchParams, jurisdiction, scope);
    if (basisError) return errorResponse(basisError, 400);
    const coverage = url.searchParams.getAll('regionCoverage');
    if (coverage.length && (coverage.length !== 1 || coverage[0] !== 'available' || !jurisdiction)) {
      return errorResponse('Invalid regional coverage selection', 400);
    }
    const allowPartial = coverage.length === 1;
    // `description=false` trims prose from the payload; the search index uses it.
    const includeDescription = url.searchParams.get('description') !== 'false';

    // One country failing must not blank the rest of the batch: a code we
    // could not answer for is reported in `failed` and left out of
    // `countries`, so the client can tell "no data" from "no holidays".
    const results = await Promise.all(countryCodes.map(async code => {
      try {
        return { code, ...await getCountryHolidayData(year, code, env, { jurisdiction, scope, allowPartial, calendarBasis }) };
      } catch (error) {
        console.error(`Holiday lookup failed for ${code} ${year}:`, error.message);
        return { code, holidays: [], quality: { status: 'unavailable' } };
      }
    }));

    const byCountry = {};
    const jurisdictionInventoryByCountry = {};
    const qualityByCountry = {};
    const failed = [];
    let total = 0;
    for (const { code, holidays, quality, jurisdictionInventory } of results) {
      qualityByCountry[code] = quality;
      if (quality.status === 'unavailable') {
        failed.push(code);
        continue;
      }
      if (jurisdiction && (quality.status === 'unsupported' || !jurisdictionInventory?.includes(jurisdiction))) {
        return errorResponse('Unknown jurisdiction for the requested country', 400);
      }
      if (quality.status === 'complete' || (jurisdiction && quality.status === 'partial')) jurisdictionInventoryByCountry[code] = jurisdictionInventory;
      const shaped = shapeHolidays(holidays, scope, includeDescription, jurisdiction);
      byCountry[code] = shaped;
      total += shaped.length;
    }
    const complete = results.every(result => result.quality.status === 'complete');
    const responseOptions = complete ? undefined : { cacheControl: 'no-store' };
    if (failed.length === countryCodes.length) {
      return jsonResponse({ error: 'Holiday lookup failed', year, scope, ...(jurisdiction ? { jurisdiction } : {}), ...(calendarBasis ? { calendarBasis } : {}), qualityByCountry, failed },
        { status: jurisdiction ? 503 : 502, cacheControl: 'no-store' });
    }
    if (isBatch || countryCodes.length > 1) {
      return jsonResponse({ year, scope, jurisdiction, ...(calendarBasis ? { calendarBasis } : {}), countries: byCountry, jurisdictionInventoryByCountry, qualityByCountry, total,
        ...(failed.length ? { failed } : {}) }, responseOptions);
    }
    const code = countryCodes[0];
    return jsonResponse({ year, scope, jurisdiction, ...(calendarBasis ? { calendarBasis } : {}), country: getCountryName(code), countryCode: code,
      holidays: byCountry[code], jurisdictionInventory: jurisdictionInventoryByCountry[code], qualityByCountry, total }, responseOptions);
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

function shapeHolidays(holidays, scope, includeDescription, jurisdiction) {
  // Region rows are already selected from exact claims; never inherit here.
  const scoped = jurisdiction ? holidays : selectHolidayRows(holidays, scope);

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
 * country-default public holiday, dates inside the year, consistent legal
 * and visibility fields, valid jurisdiction inventory, unique UIDs. An
 * empty or damaged asset is unavailable, never a valid empty calendar.
 */
export function isValidShard(shard, code, year) {
  if (shard?.schema !== PUBLIC_SCHEMA || shard.identityRegistry !== IDENTITY_REGISTRY || shard.country !== code || shard.year !== year || !Array.isArray(shard.holidays)) return false;
  try {
    validateRows(shard.holidays.map(row => ({ ...row, countryCode: code })), code, year, shard.jurisdictionInventory);
    return validPublicIdentityRows(shard.holidays, code);
  } catch {
    return false;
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
export async function getCountryHolidayData(year, countryCode, env, { jurisdiction = null, scope = 'all', allowPartial = false, calendarBasis = null } = {}) {
  if (calendarBasis !== null && (!jurisdiction || scope !== 'public' || !isCalendarBasis(calendarBasis))) {
    return unavailable('invalid reviewed calendar basis');
  }
  const code = getCountryCode(countryCode);
  // Coverage comes from the pinned inventory, never from whether an asset
  // happens to be readable: a covered country's missing shard is unavailable.
  if (!isValidCountryCode(code) || !isCoveredCountry(code) ||
      !Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    return { holidays: [], quality: { status: 'unsupported' } };
  }

  let shard;
  try {
    const response = await readDatasetFile(env, `holidays/${code}/${year}.json`);
    if (response.status === 404) return unavailable('dataset shard missing');
    if (!response.ok) return unavailable(`dataset responded ${response.status}`);
    shard = await response.json();
  } catch (error) {
    console.error(`Dataset read failed for ${code} ${year}:`, error.message);
    return unavailable('dataset unreadable');
  }
  if (!isValidShard(shard, code, year)) return unavailable('dataset shard malformed');

  let officialPublication;
  try {
    if (officialPlans(code, year).some(plan => plan.path !== code) &&
        !validRegionalLedger(shard.regionalLedger, code, year, shard.jurisdictionInventory, shard.holidays)) {
      return unavailable('official publication requires a valid regional ledger');
    }
    officialPublication = verifyOfficialPublication(shard);
  } catch {
    return unavailable('official publication missing or mismatched');
  }
  const countryName = shard.countryName || getCountryName(code);
  if (jurisdiction) {
    if (!shard.jurisdictionInventory.includes(jurisdiction)) {
      return { holidays: [], jurisdictionInventory: shard.jurisdictionInventory,
        quality: { status: 'unsupported', reason: 'unknown jurisdiction' } };
    }
    if (!validRegionalLedger(shard.regionalLedger, code, year, shard.jurisdictionInventory, shard.holidays)) {
      return unavailable('regional ledger missing or malformed');
    }
    // Do not bypass an existing official publication overlay, including its
    // reviewed exclusions. Extended reviewed scopes keep the strict gate.
    const officialScopes = availableOfficialScopes(officialPublication, jurisdiction);
    const reviewed = officialScopes.length > 0;
    // Never downgrade an explicit basis to another authority or raw claims.
    if (calendarBasis && !officialPublication?.scopes.some(entry => entry.path === jurisdiction && entry.basis === calendarBasis)) {
      const missing = unavailable('selected reviewed calendar basis unavailable');
      return { ...missing, unpublished: true, quality: { ...missing.quality, verification: REGION_MODE,
        ...(officialScopes.length ? { officialScopes } : {}) }, jurisdictionInventory: shard.jurisdictionInventory };
    }
    const selected = officialRegionSelection(officialPublication, jurisdiction, scope,
      selectRegionalClaims(shard.regionalLedger, jurisdiction, scope, { allowPartial: allowPartial && !reviewed && !calendarBasis }), calendarBasis);
    const quality = { status: selected.status, verification: REGION_MODE,
      ...(selected.officialScope ? { officialScope: selected.officialScope } : {}),
      ...(selected.status==='complete' && selected.officialScope && officialScopes.length ? { officialScopes } : {}),
      ...(selected.issues.length ? { reason: 'regional rule claims require review', issues: selected.issues,
        regionReview: { path: jurisdiction, issueCount: selected.issues.length } } : {}),
      sources: { dataset: 'ok' }, dataset: `${shard.source}@${shard.sourceVersion}` };
    const holidays = selected.holidays.map(row => withCulturalInfo({ ...row, countryCode: code,
      country: countryName, description: row.description || `Rule-predicted calendar entry for ${jurisdiction}; not officially confirmed.` }, countryName));
    // `unpublished` is internal: a verified shard with no calendar to offer for
    // this selection, never a missing, malformed or mismatched one.
    return { holidays, jurisdictionInventory: shard.jurisdictionInventory, quality,
      ...(!reviewed && selected.status === 'unavailable' ? { unpublished: true } : {}) };
  }
  const corrected = applyCalculatedDateCorrections(officialCountryRows(shard, officialPublication), code, year);
  const published = applyTraditionalFestivalAdditions(corrected, code, year);
  const holidays = published.map(row => withCulturalInfo({
    ...row,
    countryCode: code,
    country: countryName,
    description: row.description || describe(row, countryName)
  }));
  const rootScope = officialPublication?.scopes.find(scope => scope.path === code);
  return {
    holidays,
    jurisdictionInventory: shard.jurisdictionInventory,
    quality: { status: 'complete', sources: { dataset: 'ok' }, dataset: `${shard.source}@${shard.sourceVersion}`,
      ...(rootScope ? { officialScope: { id: rootScope.id, path: rootScope.path, basis: rootScope.basis, revision: officialPublication.revision } } : {}) }
  };
}

function describe(holiday, countryName) {
  const where = holiday.global ? countryName : `parts of ${countryName}`;
  // Legal nature is independent of the country-default scope.
  if (holiday.legalNature === 'statutory') return `${holiday.name} is a public holiday in ${where}.`;
  if (holiday.legalNature === 'bank') return `${holiday.name} is listed as a bank holiday in ${where}; it is not included in the default public calendar.`;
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
