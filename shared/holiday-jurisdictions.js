// A provider's legal classification and the country-default visibility are
// independent. A regional statutory holiday is still public, even if only
// one municipality observes it. These are rule-engine claims, not an
// assertion that the underlying rules have been officially verified.

/**
 * Derive the rule engine's legal claim, not an official certification.
 * Optional/restricted days are deliberately unknown until a reviewed source
 * establishes their legal status. Calculated observances carry no such claim.
 * @param {string} type
 * @param {string} [providerType]
 * @returns {'statutory' | 'bank' | 'sector' | 'none' | 'unknown'}
 */
export function legalNatureFor(type, providerType) {
  if (providerType === 'public') return 'statutory';
  if (providerType === 'bank') return 'bank';
  if (providerType === 'school') return 'sector';
  if (providerType === 'optional') return 'unknown';
  if (providerType === 'observance') return 'none';
  return type === 'public' ? 'statutory' : 'none';
}

/**
 * @param {string} type
 * @param {boolean} nationwide
 * @returns {'public' | 'extended'}
 */
export function countryDefaultScope(type, nationwide) {
  return type === 'public' && nationwide === true ? 'public' : 'extended';
}

/** @param {string} country @param {unknown} inventory */
export function validJurisdictionInventory(country, inventory) {
  if (!/^[A-Z]{2}$/.test(country) || !Array.isArray(inventory) || !inventory.includes(country)) return false;
  const pattern = new RegExp(`^${country}(?:/[A-Z0-9_-]+){0,2}$`);
  const paths = new Set(inventory);
  return paths.size === inventory.length && inventory.every(path =>
    typeof path === 'string' && pattern.test(path) &&
    (path === country || paths.has(path.slice(0, path.lastIndexOf('/'))))
  );
}

/**
 * Accept a single, explicitly selected region of one requested country. The
 * syntax is checked before reading assets; the exact path is checked against
 * the validated shard inventory after reading. Null means country default.
 * @param {URLSearchParams} params
 * @param {string[]} countries
 * @returns {{jurisdiction: string | null, error: string | null}}
 */
export function parseJurisdictionSelection(params, countries) {
  if (!params.has('jurisdiction')) return { jurisdiction: null, error: null };
  const values = params.getAll('jurisdiction');
  const path = values[0];
  if (values.length !== 1 || countries.length !== 1 ||
      !/^[A-Z]{2}(?:\/[A-Z0-9_-]+){1,2}$/.test(path) || path.split('/')[0] !== countries[0]) {
    return { jurisdiction: null, error: 'Select one jurisdiction of the requested country (for example GB/SCT).' };
  }
  return { jurisdiction: path, error: null };
}

/**
 * Explicit rule-predicted mode. The exact-path v3 ledger, not this parser,
 * decides whether a region calendar is structurally complete. Ordinary
 * jurisdiction requests stay gated until the product exposes that mode.
 * @param {URLSearchParams} params
 * @param {string[]} countries
 * @returns {{jurisdiction: string | null, error: string | null, status: number}}
 */
export function parsePublicJurisdictionSelection(params, countries) {
  const selection = parseJurisdictionSelection(params, countries);
  if (selection.error) return { ...selection, status: 400 };
  const modes = params.getAll('regionMode');
  if (modes.length && (modes.length !== 1 || modes[0] !== 'rule-predicted' || !selection.jurisdiction)) {
    return { jurisdiction: null, error: 'Select one jurisdiction with regionMode=rule-predicted.', status: 400 };
  }
  if (selection.jurisdiction && !modes.length) return {
    jurisdiction: null,
    error: 'Regional calendars are not yet available without explicit regionMode=rule-predicted.',
    status: 503
  };
  return { ...selection, status: 200 };
}

/**
 * A national or state-wide rule covers its descendants. Conversely a state
 * is covered by child-only rules only if every listed child has that event.
 * Partial child coverage does not imply statewide coverage. This follows
 * the current engine paths; unresolved exceptions remain audit signals.
 * @param {{jurisdictions: string[]}} row
 * @param {string} target
 * @param {string[]} inventory
 */
export function appliesToJurisdiction(row, target, inventory) {
  if (!inventory.includes(target)) return false;
  const paths = row.jurisdictions;
  if (paths.some(path => target === path || target.startsWith(`${path}/`))) return true;
  const children = inventory.filter(path => path.startsWith(`${target}/`) &&
    !path.slice(target.length + 1).includes('/'));
  // Never infer a national rule from regional coverage, even if all listed
  // subdivisions happen to share the day.
  return target.includes('/') && children.length > 0 && children.every(path => paths.includes(path));
}

/**
 * scope=all with no selected region is the complete country-year inventory.
 * scope=public is the country default, or statutory holidays applicable to
 * the selected region. It is not a synonym for the display type.
 * @template {{legalNature: string, scope: string, jurisdictions: string[]}} T
 * @param {T[]} rows
 * @param {string} scope
 * @param {string | null} [jurisdiction]
 * @param {string[]} [inventory]
 * @returns {T[]}
 */
export function selectHolidayRows(rows, scope, jurisdiction = null, inventory = []) {
  if (!jurisdiction) return scope === 'all' ? rows : rows.filter(row => row.scope === 'public');
  if (!inventory.includes(jurisdiction)) throw new Error('Unknown jurisdiction');
  return rows.filter(row => (scope === 'all' || row.legalNature === 'statutory') &&
    appliesToJurisdiction(row, jurisdiction, inventory));
}
