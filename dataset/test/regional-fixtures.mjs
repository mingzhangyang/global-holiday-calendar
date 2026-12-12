import { buildIdentityShard } from '../lib/identity-candidates.mjs';
import { adoptIdentityRows } from '../lib/identity-adoption.mjs';
import { buildRegionalLedger } from '../lib/regional-adoption.mjs';
import { canonicalType, SOURCE, SOURCE_VERSION } from '../lib/contract.mjs';
import { legalNatureFor, countryDefaultScope } from '../../shared/holiday-jurisdictions.js';
import { PUBLIC_SCHEMA, IDENTITY_REGISTRY } from '../../shared/public-identity.js';

export function raw(path, date, rule, name, providerType = 'public', substitute = false, localName = name) {
  const year = +date.slice(0,4);
  return { path, date, rule, name, localName, providerType, substitute, englishAvailable: true,
    evaluationYears: [year], englishEvaluationYears: [year] };
}
export function fixture(country = 'US', year = 2027, inventory = ['US','US/CA','US/NY'], additional = [], reviews = [], calculated = []) {
  const claims = [...inventory.map(path => raw(path,`${year}-01-01`,'01-01','New Year')), ...additional];
  // Model the legacy name/date projection solely for test fixtures, including
  // loss of distinct raw legal variants. No production code uses this helper.
  const grouped = new Map();
  for (const c of claims) {
    const id = `dataset-${c.date}-${encodeURIComponent(c.name)}-${country}`;
    if (!grouped.has(id)) grouped.set(id,[]);
    grouped.get(id).push(c);
  }
  const rows = [...grouped].map(([id, group]) => {
    const c = group.find(row => row.path === country) ?? group[0];
    const global = group.some(row => row.path === country), type = canonicalType(c.providerType);
    return { id, date:c.date, name:c.name, localName:c.localName, countryCode:country,
      type, providerType:c.providerType, legalNature:legalNatureFor(type,c.providerType), scope:countryDefaultScope(type,global),
      global, jurisdictions:global?[country]:[...new Set(group.map(row=>row.path))].sort(), subdivisionCodes:[],
      substitute:c.substitute, source:SOURCE, sourceVersion:SOURCE_VERSION };
  });
  rows.push(...calculated.map(row=>({...row,localName:row.localName||row.name,legalNature:'none',global:true,jurisdictions:[country],subdivisionCodes:[],substitute:false})));
  const evidence = buildIdentityShard({ status:'candidate', observancesIncluded:true, country, year,
    jurisdictionInventory:inventory, holidays:rows },claims,calculated);
  const holidays = adoptIdentityRows(rows, evidence).map(({countryCode,...row})=>row);
  const regionalLedger = buildRegionalLedger(evidence, holidays, reviews);
  return { evidence, claims, rows, holidays, regionalLedger, shard:{ schema:PUBLIC_SCHEMA, identityRegistry:IDENTITY_REGISTRY,
    country, countryName:country, year, source:SOURCE, sourceVersion:SOURCE_VERSION, license:'CC-BY-SA-3.0',
    jurisdictionInventory:inventory, holidays, regionalLedger } };
}
