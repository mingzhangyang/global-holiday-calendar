// Switch between the legacy upstream providers (Nager, Calendarific) and the
// released, immutable holiday dataset stored in R2.
//
// The dataset is used only when HOLIDAY_DATASET_VERSION is set. Once it is set
// the dataset is authoritative: a missing binding, a wrong manifest digest or
// a corrupt shard makes the answer `unavailable`, never a silent fallback to
// the old providers, so a misconfiguration is visible instead of mixed data.
// Rollback is unsetting HOLIDAY_DATASET_VERSION.
//
// Required configuration when enabled (see wrangler.toml):
//   HOLIDAY_DATASET                    R2 bucket binding
//   HOLIDAY_DATASET_VERSION            release version, e.g. ghc-2027.01
//   HOLIDAY_DATASET_MANIFEST_SHA256    SHA-256 of that release's manifest.json

import {
  loadDatasetAttribution,
  loadDatasetCountries,
  loadDatasetCountryYear
} from '../tools/holiday-dataset-h15/lib/worker-dataset.mjs';
import { SCOPE_EXTENDED, SCOPE_PUBLIC } from '../shared/holiday-taxonomy.js';

export { loadDatasetAttribution, loadDatasetCountries };

export function datasetEnabled(env) {
  return typeof env?.HOLIDAY_DATASET_VERSION === 'string' && env.HOLIDAY_DATASET_VERSION.trim() !== '';
}

// Review provenance kept in the shard but not useful to API clients.
const INTERNAL_FIELDS = ['rules', 'localNameVariants'];

/**
 * Shape one dataset row like the records the API has always returned.
 *
 * The site has no region picker, so the default (public) view is country-wide.
 * A statutory day observed only in some subdivisions keeps `type: 'public'`,
 * `global: false` and its `subdivisionCodes`, but moves to the extended scope:
 * it is shown with scope=all instead of crowding the national calendar
 * (US 2027 has 76 public rows, of which 15 are nationwide).
 */
export function toApiHoliday(row, countryName) {
  const holiday = { ...row };
  for (const field of INTERNAL_FIELDS) delete holiday[field];
  if (countryName) holiday.country = countryName;
  if (holiday.scope === SCOPE_PUBLIC && holiday.global === false) holiday.scope = SCOPE_EXTENDED;
  if (!holiday.description) {
    const kind = holiday.type !== 'public' ? 'day observed'
      : holiday.global === false ? 'regional public holiday' : 'public holiday';
    holiday.description = `${holiday.name} is a ${kind} in ${holiday.country || holiday.countryCode}.`;
  }
  return holiday;
}

export async function getDatasetCountryYear(env, code, year, countryName) {
  const result = await loadDatasetCountryYear(env, code, year, { cache: globalThis.caches?.default });
  return { ...result, holidays: result.holidays.map(row => toApiHoliday(row, countryName)) };
}

/** Short attribution line for places that cannot show the full text. */
export function datasetAttributionLine(origin) {
  return `Holiday data derived from date-holidays by commenthol and contributors, CC BY-SA 3.0. Attribution: ${origin}/api/holiday-dataset/attribution`;
}
