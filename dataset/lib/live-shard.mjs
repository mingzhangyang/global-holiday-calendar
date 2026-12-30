// One generated country-year, straight from the installed engine. Same steps as
// dataset/build.mjs, for tools that need a few shards before a build can pass.
import { createRequire } from 'node:module';
import { generateCountryYear, appendObservances, toShardRow } from './generator.mjs';
import { buildIdentityShard } from './identity-candidates.mjs';
import { adoptIdentityRows } from './identity-adoption.mjs';
import { buildRegionalLedger } from './regional-adoption.mjs';
import { getCulturalObservances } from '../../worker/observances.js';

const loaded = createRequire(import.meta.url)('date-holidays');
export const Engine = loaded.default ?? loaded;

export function liveShard(country, year) {
  const claims = [], calculated = getCulturalObservances(year, country);
  const candidate = appendObservances(generateCountryYear(Engine, country, year, country, { onClaim: claim => claims.push(claim) }), calculated);
  const evidence = buildIdentityShard(candidate, claims, calculated);
  const holidays = adoptIdentityRows(candidate.holidays.map(toShardRow), evidence);
  return { country, year, jurisdictionInventory: candidate.jurisdictionInventory, holidays,
    regionalLedger: buildRegionalLedger(evidence, holidays), evidence };
}
