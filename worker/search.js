// GET /api/holidays/search?q=diwali&year=2026
//
// Cross-country search runs in the Worker, next to the dataset shards, so the
// browser sends the query instead of downloading every country's year.

import { getCountryHolidayData, omitProse, CORS_HEADERS, parseYear } from './holidays.js';
import { parseCountryParams } from './countries.js';
import { normalizeScopeParam } from '../shared/holiday-taxonomy.js';

import { SEARCH_COUNTRY_CODES } from '../shared/search-countries.js';

const MAX_RESULTS = 30;
const MIN_QUERY_LENGTH = 2;

export async function handleHolidaySearch(request, env) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const query = (url.searchParams.get('q') || '').trim().toLowerCase();
  if (query.length < MIN_QUERY_LENGTH) {
    return jsonResponse({ query, results: [], total: 0, qualityByCountry: {} }, 'no-store');
  }

  const year = parseYear(url.searchParams.get('year') || new Date().getUTCFullYear().toString());
  if (year === null) {
    return jsonResponse({ error: 'Invalid year' }, 'no-store', 400);
  }

  const scope = normalizeScopeParam(url.searchParams.get('scope'));
  const requested = url.searchParams.has('countries')
    ? parseCountryParams(url.searchParams, { max: 20 })
    : SEARCH_COUNTRY_CODES;

  const perCountry = await Promise.all(requested.map(async code => {
    try {
      return { code, ...await getCountryHolidayData(year, code, env) };
    } catch (error) {
      console.warn(`Search skipped ${code}:`, error.message);
      return { code, holidays: [], quality: { status: 'unavailable' } };
    }
  }));
  const qualityByCountry = Object.fromEntries(perCountry.map(({ code, quality }) => [code, quality]));
  const degraded = perCountry.some(entry => entry.quality.status !== 'complete');
  if (perCountry.length && perCountry.every(entry => entry.quality.status === 'unavailable')) {
    return jsonResponse({ error: 'Holiday search unavailable', qualityByCountry }, 'no-store', 503);
  }

  const results = perCountry
    .flatMap(entry => entry.holidays)
    .filter(holiday => (scope === 'all' ? true : holiday.scope === 'public'))
    .filter(holiday =>
      holiday.name?.toLowerCase().includes(query) ||
      holiday.localName?.toLowerCase().includes(query)
    )
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(0, MAX_RESULTS)
    .map(omitProse);

  return jsonResponse({
    query,
    year,
    scope,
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
