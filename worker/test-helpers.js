import { SECTION_TITLES } from './holiday-info.js';
import { vi } from 'vitest';
import { PUBLIC_SCHEMA, IDENTITY_REGISTRY, legacySubscriptionUid } from '../shared/public-identity.js';
import { countryDefaultScope, legalNatureFor } from '../shared/holiday-jurisdictions.js';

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
    legalNature: legalNatureFor(type, overrides.providerType),
    scope: countryDefaultScope(type, overrides.global ?? true),
    source: 'date-holidays',
    global: true,
    substitute: false,
    subdivisionCodes: [],
    jurisdictions: [],
    ...overrides
  };
}

/** One country-year shard as dataset/build.mjs writes it. A nationwide row
 * without jurisdictions gets the country's own, as the generator writes it. */
export function shard(country, year, holidays, countryName = country, inventory) {
  holidays = holidays.map(row => {
    const normalized = row.global && !row.jurisdictions?.length ? { ...row, jurisdictions: [country] } : row;
    return { legacyId: normalized.id, icsUid: legacySubscriptionUid({ ...normalized, countryCode: country }),
      identity: { status: 'needs-review', candidateIds: ['ev1-' + 'a'.repeat(64)], reasons: ['fixture'] },
      ...normalized };
  });
  const paths = new Set([country]);
  for (const row of holidays) for (const path of row.jurisdictions ?? []) {
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join('/'));
  }
  return {
    schema: PUBLIC_SCHEMA,
    identityRegistry: IDENTITY_REGISTRY,
    jurisdictionInventory: inventory ?? [...paths].sort(),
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
 * An env whose ASSETS binding serves the given shards and a countries.json.
 * `countries` defaults to the shards' countries; pass `false` for no list.
 * `failing` lists `CC` or `CC/YYYY` keys that answer 500; `throwing` lists
 * keys whose fetch rejects; `files` maps a raw path to a body. Anything else
 * is a 404.
 */
export function datasetEnv(shards = [], { countries, failing = [], throwing = [], files: raw = {}, extra = {} } = {}) {
  const files = new Map(shards.map(entry => [`/data/holidays/${entry.country}/${entry.year}.json`, JSON.stringify(entry)]));
  const list = countries ?? [...new Set(shards.map(entry => entry.country))].map(code => ({ code, name: code, popular: false }));
  if (list !== false && list.length) files.set('/data/countries.json', JSON.stringify({ source: 'date-holidays', countries: list }));
  Object.entries(raw).forEach(([path, body]) => files.set(path, body));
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

// A model answer in the fixed format the holiday-info prompt asks for, as the
// Worker normalizes it: `lead` identifies it in assertions.
export function aiText(lead = 'background', language = 'en') {
  const titles = SECTION_TITLES[language];
  return [
    lead,
    `## ${titles[0]}\n\nOrigin.`,
    `## ${titles[1]}\n\nMeaning.`,
    `## ${titles[2]}\n\n- First custom.\n- Second custom.\n- Third custom.`,
    `## ${titles[3]}\n\nToday.`
  ].join('\n\n');
}

// Mocks answer in English; give the answer the headings the prompt asked for,
// as a model following the prompt would.
export function inPromptLanguage(result, inputs) {
  const asked = [...String(inputs?.messages?.[0]?.content ?? '').matchAll(/^\s*## (.+)$/gm)].map(match => match[1].trim());
  if (asked.length !== 4) return result;
  const swap = text => typeof text === 'string'
    ? SECTION_TITLES.en.reduce((out, title, i) => out.replace(`## ${title}`, `## ${asked[i]}`), text) : text;
  if (Array.isArray(result?.choices)) {
    return { ...result, choices: result.choices.map(choice => ({ ...choice, message: { ...choice.message, content: swap(choice.message?.content) } })) };
  }
  return result && typeof result === 'object' && 'response' in result ? { ...result, response: swap(result.response) } : result;
}
