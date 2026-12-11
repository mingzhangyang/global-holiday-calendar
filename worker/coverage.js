// The dataset's country coverage, pinned in the repository. dataset/build.mjs
// fails unless the generated dataset covers exactly these codes, so it is the
// authority on "does the dataset cover this country": a missing or damaged
// asset can never shrink it.

import inventory from '../dataset/config/countries.json' with { type: 'json' };

export const COVERED_COUNTRY_CODES = new Set(inventory.ruleCountries.split(' '));

export function isCoveredCountry(code) {
  return COVERED_COUNTRY_CODES.has(String(code || '').toUpperCase());
}

/**
 * The generated country list, checked against the pinned coverage: one valid
 * entry per covered code and nothing else. Throws on any mismatch, so a
 * truncated or malformed list is never served as the picker's source of truth.
 *
 * @param {unknown} countries
 * @returns {{ code: string, name: string, popular: boolean }[]}
 */
export function validateCountryList(countries) {
  if (!Array.isArray(countries)) throw new Error('country list is not an array');
  const seen = new Set();
  const list = countries.map(entry => {
    const code = entry?.code;
    if (typeof code !== 'string' || !COVERED_COUNTRY_CODES.has(code)) throw new Error(`unexpected country code: ${String(code)}`);
    if (seen.has(code)) throw new Error(`duplicate country code: ${code}`);
    if (typeof entry.name !== 'string' || !entry.name.trim()) throw new Error(`country without a name: ${code}`);
    seen.add(code);
    return { code, name: entry.name, popular: entry.popular === true };
  });
  if (seen.size !== COVERED_COUNTRY_CODES.size) {
    const missing = [...COVERED_COUNTRY_CODES].filter(code => !seen.has(code));
    throw new Error(`country list is missing ${missing.length} covered code(s): ${missing.slice(0, 5).join(',')}`);
  }
  return list;
}
