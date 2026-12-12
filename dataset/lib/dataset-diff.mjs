// Offline comparison of two generated asset trees. v1 identities include date
// and name: a date/name correction is reported as remove+add, not guessed.
// When H2-G ships stable identities, a later schema-aware comparator can use
// them. Never pair different events merely because their names look similar.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { assert, canonicalJson, isCountry, isYear, isDate, nonempty, sortUnique, SCHEMA } from './contract.mjs';
import { validJurisdictionInventory } from '../../shared/holiday-jurisdictions.js';
import { PUBLIC_SCHEMA, IDENTITY_REGISTRY, validPublicIdentityRows } from '../../shared/public-identity.js';
import { REGIONAL_SCHEMA, validRegionalLedger } from '../../shared/regional-ledger.js';

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const classification = row => JSON.stringify([row.type, row.scope, row.global, row.providerType ?? null]);

export async function readSnapshot(root) {
  const manifest = await readJson(join(root, 'manifest.json'));
  const { countries } = await readJson(join(root, 'countries.json'));
  assert(Array.isArray(countries) && countries.length === manifest.countryCount && countries.every(c => isCountry(c.code)), 'country manifest mismatch');
  const codes = sortUnique(countries.map(c => c.code));
  assert(codes.length === countries.length && Array.isArray(manifest.years) && manifest.years.length === 2 && manifest.years.every(isYear) && manifest.years[0] <= manifest.years[1], 'invalid snapshot coverage');
  const [first, last] = manifest.years;
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const dir = join(root, 'holidays');
  assert(canonicalJson((await readdir(dir)).sort()) === canonicalJson(codes), 'unexpected snapshot country directories');
  const shards = new Map();
  const inventories = new Map();
  const regionalLedgers = new Map();
  let regionalVariants = 0, regionalPathYears = 0;
  const classes = new Map();
  let rowCount = 0;
  for (const code of codes) {
    const files = (await readdir(join(dir, code))).sort();
    assert(canonicalJson(files) === canonicalJson(years.map(year => `${year}.json`)), `missing or extra shard files: ${code}`);
    for (const year of years) {
      const shard = await readJson(join(dir, code, `${year}.json`));
      assert(shard.country === code && shard.year === year && shard.schema === manifest.schema && Array.isArray(shard.holidays) && shard.holidays.length > 0, `invalid snapshot shard: ${code}/${year}`);
      if (manifest.schema === PUBLIC_SCHEMA) {
        assert(manifest.identityRegistry === IDENTITY_REGISTRY && shard.identityRegistry === manifest.identityRegistry &&
          validPublicIdentityRows(shard.holidays, code), `invalid public identity snapshot: ${code}/${year}`);
        assert(manifest.regionalSchema === REGIONAL_SCHEMA && validRegionalLedger(shard.regionalLedger, code, year, shard.jurisdictionInventory, shard.holidays), `invalid regional ledger: ${code}/${year}`);
        regionalLedgers.set(`${code}/${year}`, shard.regionalLedger);
        regionalVariants += shard.regionalLedger.recordCount;
        regionalPathYears += shard.jurisdictionInventory.length - 1;
      }
      if ([SCHEMA, PUBLIC_SCHEMA].includes(manifest.schema)) {
        assert(validJurisdictionInventory(code, shard.jurisdictionInventory), `invalid snapshot jurisdiction inventory: ${code}/${year}`);
        inventories.set(`${code}/${year}`, sortUnique(shard.jurisdictionInventory));
      }
      const rows = new Map();
      for (const row of shard.holidays) {
        assert(nonempty(row.id) && isDate(row.date, year) && nonempty(row.name), `invalid snapshot row: ${code}/${year}`);
        assert(!rows.has(row.id), `duplicate snapshot row id: ${code}/${year}/${row.id}`);
        rows.set(row.id, row);
        const key = classification(row);
        classes.set(key, (classes.get(key) ?? 0) + 1);
        rowCount++;
      }
      shards.set(`${code}/${year}`, rows);
    }
  }
  assert(shards.size === manifest.shardCount && rowCount === manifest.rowCount, 'snapshot manifest counts mismatch');
  if (manifest.schema === PUBLIC_SCHEMA) assert(manifest.regionalVariantCount === regionalVariants && manifest.regionalPathYears === regionalPathYears, 'regional manifest count mismatch');
  return { manifest, shards, inventories, regionalLedgers, classes, codes, years, rowCount };
}

export function compareSnapshots(before, after, { scopeMigration = false } = {}) {
  // This explicit H2.2-A migration keeps the old IDs, names and dates. Do not
  // silently match across any other schema transition or changed identity.
  const v1ToV2 = before.manifest.schema === 'global-holiday-dataset-v1' && after.manifest.schema === 'global-holiday-dataset-v2';
  assert(scopeMigration ? v1ToV2 : before.manifest.schema === after.manifest.schema, 'snapshot schemas differ; use a reviewed schema-aware identity mapping');
  if (scopeMigration) {
    assert(canonicalJson(before.codes) === canonicalJson(after.codes) && canonicalJson(before.years) === canonicalJson(after.years), 'scope migration changed coverage');
  }
  const added = [], removed = [], changed = [], changedJurisdictionInventories = [], changedRegionalLedgers = [];
  const allKeys = sortUnique([...before.shards.keys(), ...after.shards.keys()]);
  for (const key of allKeys) {
    // v1 comparison and the reviewed v1-to-v2 scope migration retain their
    // historical behavior. Same-schema v2 isolation must include every path.
    if ([SCHEMA, PUBLIC_SCHEMA].includes(before.manifest.schema) && before.manifest.schema === after.manifest.schema &&
        before.shards.has(key) && after.shards.has(key)) {
      const oldInventory = before.inventories.get(key), newInventory = after.inventories.get(key);
      assert(oldInventory && newInventory, `missing snapshot jurisdiction inventory: ${key}`);
      if (canonicalJson(oldInventory) !== canonicalJson(newInventory)) {
        changedJurisdictionInventories.push({ shard: key,
          added: newInventory.filter(path => !oldInventory.includes(path)),
          removed: oldInventory.filter(path => !newInventory.includes(path)) });
      }
    }
    if (before.manifest.schema === PUBLIC_SCHEMA && after.manifest.schema === PUBLIC_SCHEMA && before.shards.has(key) && after.shards.has(key)) {
      if (canonicalJson(before.regionalLedgers.get(key)) !== canonicalJson(after.regionalLedgers.get(key))) changedRegionalLedgers.push(key);
    }
    const oldRows = before.shards.get(key) ?? new Map();
    const newRows = after.shards.get(key) ?? new Map();
    for (const id of sortUnique([...oldRows.keys(), ...newRows.keys()])) {
      const old = oldRows.get(id), current = newRows.get(id);
      if (!old) added.push({ shard: key, row: current });
      else if (!current) removed.push({ shard: key, row: old });
      else if (canonicalJson(old) !== canonicalJson(current)) {
        const fields = sortUnique([...Object.keys(old), ...Object.keys(current)]).filter(field => canonicalJson(old[field]) !== canonicalJson(current[field]));
        if (scopeMigration) assert(fields.every(field => ['type', 'scope', 'legalNature'].includes(field)), `scope migration changed identity or other data: ${key}/${id}`);
        changed.push({ shard: key, id, fields, before: old, after: current });
      }
    }
  }
  if (scopeMigration) assert(added.length === 0 && removed.length === 0, 'scope migration added or removed identities');
  const classifications = sortUnique([...before.classes.keys(), ...after.classes.keys()]).map(key => {
    const [type, scope, global, providerType] = JSON.parse(key);
    const old = before.classes.get(key) ?? 0, current = after.classes.get(key) ?? 0;
    return { type, scope, global, providerType, before: old, after: current, delta: current - old };
  });
  return {
    schema: 'global-holiday-snapshot-diff-v1', identity: scopeMigration
      ? 'explicit v1-to-v2 scope migration; exact unchanged row ids, dates and names'
      : 'exact row id within country/year; date/name changes may be remove+add',
    before: before.manifest, after: after.manifest,
    coverage: {
      addedCountries: after.codes.filter(code => !before.codes.includes(code)),
      removedCountries: before.codes.filter(code => !after.codes.includes(code)),
      addedYears: after.years.filter(year => !before.years.includes(year)),
      removedYears: before.years.filter(year => !after.years.includes(year)),
      addedShards: allKeys.filter(key => !before.shards.has(key)),
      removedShards: allKeys.filter(key => !after.shards.has(key)),
      changedJurisdictionInventories,
      changedRegionalLedgers
    },
    counts: { rowsBefore: before.rowCount, rowsAfter: after.rowCount, added: added.length, removed: removed.length, changed: changed.length },
    classifications, added, removed, changed
  };
}
