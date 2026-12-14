// GET /api/holidays/search?q=diwali&year=2026
//
// Cross-country search runs in the Worker, next to the dataset shards, so the
// browser sends the query instead of downloading every country's year.

import { getCountryHolidayData, omitProse, CORS_HEADERS, parseYearParam } from './holidays.js';
import { guardReadRequest } from './http.js';
import { parseCountryParams } from './countries.js';
import { normalizeScopeParam } from '../shared/holiday-taxonomy.js';
import { parsePublicJurisdictionSelection, selectHolidayRows } from '../shared/holiday-jurisdictions.js';
import { parseCalendarBasis } from '../shared/calendar-basis.js';

import { SEARCH_COUNTRY_CODES } from '../shared/search-countries.js';

const MAX_RESULTS = 30;
const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 150;

export async function handleHolidaySearch(request, env) {
  const url = new URL(request.url);

  const guarded = guardReadRequest(request);
  if (guarded) return guarded;

  const queries = url.searchParams.getAll('q');
  const rawQuery = queries[0] ?? '';
  if (queries.length > 1 || rawQuery.length > MAX_QUERY_LENGTH) {
    return jsonResponse({ error: 'Invalid search query' }, 'no-store', 400);
  }
  const query = rawQuery.trim().toLowerCase();

  const year = parseYearParam(url.searchParams);
  if (year === null) {
    return jsonResponse({ error: 'Invalid year' }, 'no-store', 400);
  }

  const scope = normalizeScopeParam(url.searchParams.get('scope'));
  const requested = url.searchParams.has('countries') || url.searchParams.has('country')
    ? parseCountryParams(url.searchParams, { max: 20 })
    : SEARCH_COUNTRY_CODES;
  if (!requested.length) return jsonResponse({ error: 'Invalid country selection' }, 'no-store', 400);
  const { jurisdiction, error: jurisdictionError, status: jurisdictionStatus } = parsePublicJurisdictionSelection(url.searchParams, requested);
  if (jurisdictionError) return jsonResponse({ error: jurisdictionError }, 'no-store', jurisdictionStatus);
  const { basis: calendarBasis, error: basisError } = parseCalendarBasis(url.searchParams, jurisdiction, scope);
  if (basisError) return jsonResponse({ error: basisError }, 'no-store', 400);
  if (query.length < MIN_QUERY_LENGTH && !jurisdiction) {
    return jsonResponse({ query, results: [], total: 0, qualityByCountry: {} }, 'no-store');
  }

  const perCountry = await Promise.all(requested.map(async code => {
    try {
      return { code, ...await getCountryHolidayData(year, code, env, { jurisdiction, scope, calendarBasis }) };
    } catch (error) {
      console.warn(`Search skipped ${code}:`, error.message);
      return { code, holidays: [], quality: { status: 'unavailable' } };
    }
  }));
  const qualityByCountry = Object.fromEntries(perCountry.map(({ code, quality }) => [code, quality]));
  const degraded = perCountry.some(entry => entry.quality.status !== 'complete');
  if (perCountry.length && perCountry.every(entry => entry.quality.status === 'unavailable')) {
    return jsonResponse({ error: 'Holiday search unavailable', ...(calendarBasis ? { calendarBasis } : {}), qualityByCountry }, 'no-store', 503);
  }

  if (jurisdiction && perCountry.some(entry => entry.quality.status === 'unsupported' ||
    (entry.quality.status === 'complete' && !entry.jurisdictionInventory.includes(jurisdiction)))) {
    return jsonResponse({ error: 'Unknown jurisdiction for the requested country' }, 'no-store', 400);
  }
  const results = perCountry
    .flatMap(entry => entry.quality.status === 'complete' || !jurisdiction
      ? (jurisdiction ? entry.holidays : selectHolidayRows(entry.holidays, scope)) : [])
    .filter(holiday => query.length >= MIN_QUERY_LENGTH && (
      holiday.name?.toLowerCase().includes(query) ||
      holiday.localName?.toLowerCase().includes(query)
    ))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(0, MAX_RESULTS)
    .map(omitProse);

  return jsonResponse({
    query,
    year,
    scope,
    jurisdiction,
    ...(calendarBasis ? { calendarBasis } : {}),
    // This is the common-country list (or the caller's own selection), not
    // every country the calendar can show.
    searchedCountries: requested,
    qualityByCountry,
    results,
    total: results.length
  }, degraded ? 'no-store' : undefined);
}

function jsonResponse(data, cacheControl = 'public, max-age=86400', status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      'Cache-Control': cacheControl
    }
  });
}
