// GET /api/countries — the country picker's source of truth.
//
// The list is generated with the holiday dataset (dataset/build.mjs), so the
// picker can never offer a country the holiday API cannot answer for.
// `popular` marks the curated short list the UI shows first.

import { CORS_HEADERS, readDatasetFile } from './holidays.js';

function jsonResponse(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': cacheControl }
  });
}

export async function handleCountries(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405, 'no-store');
  }

  try {
    const response = await readDatasetFile(env, 'countries.json');
    if (!response.ok) throw new Error(`dataset responded ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data?.countries) || data.countries.length === 0) throw new Error('empty country list');
    const countries = data.countries.map(({ code, name, popular }) => ({ code, name, popular: Boolean(popular) }));
    return jsonResponse({ countries, total: countries.length, source: 'dataset' }, 200, 'public, max-age=86400');
  } catch (error) {
    console.error('Country list unavailable:', error.message);
    return jsonResponse({ error: 'Country list unavailable' }, 503, 'no-store');
  }
}
