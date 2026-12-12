// Run after npm run build:data. Validate the exact reviewed before/after rows
// from the real v3 snapshot; deliberately do not rewrite the raw shards.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { applyCalculatedDateCorrections, calculatedDateCorrections } from '../shared/calculated-date-corrections.js';
import { applyTraditionalFestivalAdditions, traditionalFestivalAdditions } from '../shared/traditional-festival-additions.js';

const dir = process.argv[2] || 'public/data';
const identityRegistry = JSON.parse(await readFile(new URL('./config/identity-registry.json', import.meta.url), 'utf8'));
assert.equal(calculatedDateCorrections.schema, 'calculated-date-corrections-v1');
assert.equal(calculatedDateCorrections.baselineEvidenceSha256, identityRegistry.evidenceSha256, 'calculated-date baseline drift');
let count = 0;
for (const [scope, entries] of Object.entries(calculatedDateCorrections.shards)) {
  const [country, yearText] = scope.split('/');
  const year = Number(yearText);
  const shard = JSON.parse(await readFile(resolve(dir, `holidays/${country}/${year}.json`), 'utf8'));
  const before = new Map(shard.holidays.map(row => [row.id, row]));
  const projected = applyCalculatedDateCorrections(shard.holidays, country, year);
  const after = new Map(projected.map(row => [row.id, row]));
  assert.equal(before.size, shard.holidays.length, `duplicate raw ID ${scope}`);
  assert.equal(after.size, before.size, `changed identity count ${scope}`);
  assert.equal(new Set(projected.map(row => row.icsUid)).size, projected.length, `duplicate UID ${scope}`);
  const expected = new Map(entries.map(([id, source, oldDate, newDate]) => [id, {source, oldDate, newDate}]));
  assert.equal(expected.size, entries.length, `duplicate correction ${scope}`);
  for (const [id, target] of expected) {
    const raw = before.get(id), actual = after.get(id);
    assert(raw && actual, `missing correction ${scope}/${id}`);
    assert.equal(raw.source, target.source);
    assert.equal(raw.scope, 'extended');
    assert.equal(raw.date, target.oldDate);
    assert.equal(actual.date, target.newDate);
    assert.equal(actual.verification, 'rule-predicted');
    assert.equal(actual.icsUid, raw.icsUid);
    count++;
  }
  for (const [id, raw] of before) {
    const actual = after.get(id);
    assert.equal(actual.icsUid, raw.icsUid);
    if (raw.scope === 'public') assert.deepEqual(actual, raw);
    if (!expected.has(id)) assert.equal(actual.date, raw.date);
    assert.deepEqual({ ...actual, date: raw.date, verification: raw.verification },
      { ...raw, verification: raw.verification }, `unexpected row mutation ${scope}/${id}`);
  }
}
console.log(`Validated ${count} corrected dates across ${Object.keys(calculatedDateCorrections.shards).length} shards; raw rows and UIDs unchanged.`);

// These are positive date samples, not a claim of complete legal coverage.
const samples = JSON.parse(await readFile(new URL('./config/traditional-date-samples.json', import.meta.url), 'utf8'));
let sampleCount = 0;
for (const [country, {checks}] of Object.entries(samples)) {
  for (const year of [2025,2026,2027]) {
    const shard = JSON.parse(await readFile(resolve(dir, `holidays/${country}/${year}.json`), 'utf8'));
    for (const [name,...dates] of checks) {
      assert(shard.holidays.some(row => row.name === name && row.date === dates[year-2025]), `traditional date missing: ${country}/${year}/${name}`);
      sampleCount++;
    }
  }
}
const addedUids = new Set();
for (const [scope, entries] of Object.entries(traditionalFestivalAdditions.shards)) {
  const [country, yearText] = scope.split('/');
  const year = Number(yearText);
  const shard = JSON.parse(await readFile(resolve(dir, `holidays/${country}/${year}.json`), 'utf8'));
  const corrected = applyCalculatedDateCorrections(shard.holidays,country,year);
  const projected = applyTraditionalFestivalAdditions(corrected,country,year);
  assert.equal(projected.length, corrected.length+entries.length);
  assert.deepEqual(projected.filter(row=>row.scope==='public').sort((a,b)=>a.id.localeCompare(b.id)), corrected.filter(row=>row.scope==='public').sort((a,b)=>a.id.localeCompare(b.id)));
  assert.equal(new Set(projected.map(row=>row.icsUid)).size,projected.length);
  for (const entry of entries) {
    assert.match(entry.id,/^ev1-[a-f0-9]{64}$/);
    assert.equal(entry.icsUid,`${entry.id}@global-holiday-calendar`);
    assert(!addedUids.has(entry.icsUid)); addedUids.add(entry.icsUid);
    assert.equal(entry.scope,'extended'); assert.equal(entry.legalNature,'none');
    assert.equal(entry.verification,'rule-predicted');
    assert(entry.date.startsWith(`${year}-`));
    assert.deepEqual(projected.find(row=>row.id===entry.id),entry);
  }
}
console.log(`Validated ${sampleCount} traditional date samples and ${addedUids.size} country-context festival additions.`);
