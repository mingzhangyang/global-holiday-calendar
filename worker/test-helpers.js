import { vi } from 'vitest';

/** An execution context whose waitUntil does nothing, for handler tests. */
export const TEST_CONTEXT = { waitUntil: () => {} };

/** One dataset row with the fields dataset/build.mjs writes. */
export function holiday(date, name, overrides = {}) {
  const type = overrides.type ?? 'public';
  return {
    id: `dataset-${date}-${encodeURIComponent(name)}`,
    name,
    localName: name,
    date,
    type,
    scope: type === 'public' ? 'public' : 'extended',
    source: 'date-holidays',
    global: true,
    substitute: false,
    subdivisionCodes: [],
    jurisdictions: [],
    ...overrides
  };
}

/** One country-year shard as dataset/build.mjs writes it. */
export function shard(country, year, holidays, countryName = country) {
  return {
    schema: 'global-holiday-dataset-v1',
    country,
    countryName,
    year,
    source: 'date-holidays',
    sourceVersion: '3.26.0',
    license: 'CC-BY-SA-3.0',
    holidays
  };
}

/**
 * An env whose ASSETS binding serves the given shards (and an optional
 * countries.json). `failing` lists `CC` or `CC/YYYY` keys that answer 500;
 * `throwing` lists keys whose fetch rejects; `files` maps a raw path to a
 * body. Anything else is a 404.
 */
export function datasetEnv(shards = [], { countries, failing = [], throwing = [], files: raw = {}, extra = {} } = {}) {
  const files = new Map(shards.map(entry => [`/data/holidays/${entry.country}/${entry.year}.json`, JSON.stringify(entry)]));
  Object.entries(raw).forEach(([path, body]) => files.set(path, body));
  if (countries) files.set('/data/countries.json', JSON.stringify({ source: 'date-holidays', countries }));
  const matches = (keys, path) => keys.some(key => path.startsWith(`/data/holidays/${key}`));
  const fetch = vi.fn(async request => {
    const path = new URL(request.url).pathname;
    if (matches(throwing, path)) throw new Error('assets unavailable');
    if (matches(failing, path)) return new Response('down', { status: 500 });
    const body = files.get(path);
    return body === undefined
      ? new Response('Not found', { status: 404 })
      : new Response(body, { headers: { 'Content-Type': 'application/json' } });
  });
  return { ASSETS: { fetch }, ...extra };
}

/** A shard for every year in [from, to] built by `rows(year)`. */
export function shardsFor(country, rows, { from = 2015, to = 2035, countryName } = {}) {
  return Array.from({ length: to - from + 1 }, (_, offset) => shard(country, from + offset, rows(from + offset), countryName));
}
