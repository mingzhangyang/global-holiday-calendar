// Shared country metadata for the Worker and the dataset build.
//
// The app addresses countries by ISO 3166-1 alpha-2 code everywhere. The
// curated list below is the "popular countries" short list the picker shows
// first. dataset/build.mjs fails if any of them has no holiday rules, so the
// picker can never offer a popular country the API cannot answer for.

export const POPULAR_COUNTRY_CODES = [
  // Americas
  'US', 'CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE',
  // Western Europe
  'GB', 'IE', 'FR', 'DE', 'IT', 'ES', 'PT', 'NL', 'BE', 'LU', 'CH', 'AT',
  // Northern Europe
  'SE', 'NO', 'DK', 'FI', 'IS',
  // Central & Eastern Europe
  'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'GR', 'HR', 'SI', 'RS', 'UA', 'RU', 'TR',
  // Asia
  'CN', 'JP', 'KR', 'IN', 'ID', 'SG', 'VN', 'PH', 'MY', 'TH', 'HK', 'TW',
  // Oceania & Africa
  'AU', 'NZ', 'ZA', 'MA', 'EG', 'NG'
];

// English fallback names. Clients localize with Intl.DisplayNames; this map
// only has to keep server-rendered pages and .ics feeds readable.
export const COUNTRY_NAMES = {
  US: 'United States', CA: 'Canada', MX: 'Mexico', BR: 'Brazil', AR: 'Argentina',
  CL: 'Chile', CO: 'Colombia', PE: 'Peru', GB: 'United Kingdom', IE: 'Ireland',
  FR: 'France', DE: 'Germany', IT: 'Italy', ES: 'Spain', PT: 'Portugal',
  NL: 'Netherlands', BE: 'Belgium', LU: 'Luxembourg', CH: 'Switzerland',
  AT: 'Austria', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland',
  IS: 'Iceland', PL: 'Poland', CZ: 'Czechia', SK: 'Slovakia', HU: 'Hungary',
  RO: 'Romania', BG: 'Bulgaria', GR: 'Greece', HR: 'Croatia', SI: 'Slovenia',
  RS: 'Serbia', UA: 'Ukraine', RU: 'Russia', TR: 'Türkiye', CN: 'China',
  JP: 'Japan', KR: 'South Korea', IN: 'India', ID: 'Indonesia', SG: 'Singapore',
  VN: 'Vietnam', PH: 'Philippines', MY: 'Malaysia', TH: 'Thailand',
  HK: 'Hong Kong', TW: 'Taiwan', AU: 'Australia', NZ: 'New Zealand',
  ZA: 'South Africa', MA: 'Morocco', EG: 'Egypt', NG: 'Nigeria'
};

// Legacy display names that older clients (and shared links) may still send.
const LEGACY_NAME_TO_CODE = {
  'usa': 'US', 'united states': 'US', 'united states of america': 'US',
  'uk': 'GB', 'united kingdom': 'GB', 'great britain': 'GB', 'britain': 'GB',
  'south korea': 'KR', 'korea': 'KR', 'czech republic': 'CZ',
  'turkey': 'TR', 'türkiye': 'TR', 'russia': 'RU', 'russian federation': 'RU'
};

const NAME_TO_CODE = Object.entries(COUNTRY_NAMES).reduce((map, [code, name]) => {
  map[name.toLowerCase()] = code;
  return map;
}, { ...LEGACY_NAME_TO_CODE });

/**
 * Accept either an ISO code or a (legacy) display name and return an ISO code.
 */
export function getCountryCode(country) {
  const raw = String(country || '').trim();
  if (!raw) return '';
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  const key = raw.toLowerCase();
  return Object.hasOwn(NAME_TO_CODE, key) ? NAME_TO_CODE[key] : raw.toUpperCase();
}

let regionNames;

export function getCountryName(code) {
  const normalized = String(code || '').toUpperCase();
  if (COUNTRY_NAMES[normalized]) return COUNTRY_NAMES[normalized];
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(normalized) || normalized;
  } catch {
    return normalized;
  }
}

export function isValidCountryCode(code) {
  return /^[A-Z]{2}$/.test(String(code || '').toUpperCase());
}

/**
 * Parse the `country` / `countries` query parameters into a de-duplicated,
 * bounded list of ISO codes. An invalid or oversized explicit selection fails
 * rather than silently publishing a different set of countries.
 */
export function parseCountryParams(searchParams, { max = 12, fallback = 'US' } = {}) {
  const batch = searchParams.getAll('countries');
  const single = searchParams.getAll('country');
  if (batch.length > 1 || single.length > 1 || (batch.length && single.length)) return [];
  const raw = batch[0] ?? single[0] ?? fallback;
  const codes = raw.split(',').map(getCountryCode);
  if (!codes.every(isValidCountryCode)) return [];
  const unique = [...new Set(codes)];
  return unique.length <= max ? unique : [];
}
