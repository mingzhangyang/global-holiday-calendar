import { test } from 'vitest';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA, SOURCE } from '../lib/contract.mjs';
import { buildIdentityShard, newIdentitySummary, addIdentityShard, hashIdentityEvidence } from '../lib/identity-candidates.mjs';

const cli = fileURLToPath(new URL('../identity-audit.mjs', import.meta.url));
const inventory = ['XX', 'XX/A', 'XX/B'];
const holiday = { id: 'dataset-2027-01-01-New%20Year-XX', countryCode: 'XX', date: '2027-01-01',
  name: 'New Year', localName: 'New Year', source: SOURCE, type: 'public', providerType: 'public', substitute: false,
  legalNature: 'statutory', scope: 'public', global: true, jurisdictions: ['XX'], subdivisionCodes: [] };
const calculated = { id: 'season', countryCode: 'XX', date: '2027-06-21', name: 'Season', localName: 'Season',
  type: 'seasonal', scope: 'extended', source: 'astronomical-calculation', sourceKey: 'june-solstice',
  legalNature: 'none', substitute: false, global: true, jurisdictions: ['XX'], subdivisionCodes: [] };
const claims = inventory.map(path => ({ path, date: holiday.date, rule: '01-01', name: holiday.name, localName: holiday.localName,
  providerType: 'public', substitute: false, englishAvailable: true, evaluationYears: [2027], englishEvaluationYears: [2027] }));
const shard = buildIdentityShard({ country: 'XX', year: 2027, status: 'candidate', observancesIncluded: true,
  jurisdictionInventory: inventory, holidays: [holiday, calculated] }, claims, [calculated]);
const manifest = { schema: SCHEMA, countryCount: 1, shardCount: 1, rowCount: 2, years: [2027, 2027], inputHash: 'fixture' };
const write = (path, value) => writeFile(path, JSON.stringify(value) + '\n');

async function fixture(root) {
  const cache = join(root, 'cache'), data = join(root, 'data');
  await mkdir(cache);
  await mkdir(join(data, 'holidays', 'XX'), { recursive: true });
  await write(join(data, 'manifest.json'), manifest);
  await write(join(data, 'countries.json'), { countries: [{ code: 'XX' }] });
  const rows = [holiday, calculated].map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'countryCode')));
  await write(join(data, 'holidays', 'XX', '2027.json'), { schema: SCHEMA, country: 'XX', year: 2027,
    jurisdictionInventory: inventory, holidays: rows });
  return { cache, data };
}

async function audit({ cache, data }, evidence, ...selection) {
  const path = join(cache, 'identity-candidates.jsonl');
  await write(path, evidence);
  // Recompute a consistent digest and summary for every mutation. This tests
  // the independent gate, not merely rejection of a stale report hash.
  const summary = newIdentitySummary();
  addIdentityShard(summary, evidence);
  await write(join(cache, 'report.json'), { manifest, failures: [], identityAudit: { ...summary, sha256: await hashIdentityEvidence(path) } });
  const result = spawnSync(process.execPath, [cli, '--public-data', data, cache, ...selection], { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

test('identity audit accepts a matching public snapshot and still supports country-year selection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'identity-audit-'));
  try {
    const result = await audit(await fixture(root), shard, 'XX', '2027');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).selected, [shard]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('identity audit rejects internally consistent forged public shard keys, inventory and migration tuples', async () => {
  const root = await mkdtemp(join(tmpdir(), 'identity-audit-'));
  try {
    const paths = await fixture(root);
    const renamed = JSON.parse(JSON.stringify(shard).replaceAll('XX', 'YY'));
    const differentInventory = { ...shard, jurisdictionInventory: ['XX', 'XX/A', 'XX/C'] };
    const forgedId = structuredClone(shard);
    const mapping = forgedId.migration.find(row => row.publishedId === holiday.id);
    mapping.publishedId = 'forged-id';
    for (const row of forgedId.records) {
      row.legacyPublishedIds = row.legacyPublishedIds.map(id => id === holiday.id ? mapping.publishedId : id);
      row.legacyIdCandidates = row.legacyIdCandidates.map(id => id === holiday.id ? mapping.publishedId : id);
    }
    const cases = [[renamed, /unexpected evidence shard/], [differentInventory, /identity jurisdiction inventory mismatch/],
      [forgedId, /identity published tuple mismatch/]];
    for (const [field, value] of [['publishedUid', 'wrong@global-holiday-calendar'], ['date', '2027-01-02'], ['name', 'Wrong name']]) {
      const evidence = structuredClone(shard);
      evidence.migration[0][field] = value;
      cases.push([evidence, /identity published tuple mismatch/]);
    }
    for (const [evidence, error] of cases) {
      const result = await audit(paths, evidence);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, error);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('identity audit recomputes claim counts and validates label paths against observed public inventory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'identity-audit-'));
  try {
    const paths = await fixture(root);
    const missingPath = structuredClone(shard);
    missingPath.records.find(row => row.source === SOURCE).labels[0].paths.pop();
    const duplicatePath = structuredClone(shard);
    duplicatePath.records.find(row => row.source === SOURCE).labels[0].paths.push('XX');
    const unknownPath = structuredClone(shard);
    const record = unknownPath.records.find(row => row.source === SOURCE);
    record.labels[0].paths[0] = record.observedPaths[0] = 'XX/Z';
    for (const [evidence, error] of [[{ ...shard, sourceClaims: shard.sourceClaims + 1 }, /identity claim count mismatch/],
      [{ ...shard, calculatedClaims: shard.calculatedClaims + 1 }, /identity claim count mismatch/],
      [missingPath, /identity source path mismatch/], [duplicatePath, /identity source path mismatch/], [unknownPath, /identity source path mismatch/]]) {
      const result = await audit(paths, evidence);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, error);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('identity audit rejects crossed reciprocal links even with a fresh digest and consistent summary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'identity-audit-'));
  try {
    const paths = await fixture(root);
    const evidence = structuredClone(shard);
    const [first, second] = evidence.records;
    const [firstPublished] = first.legacyPublishedIds, [secondPublished] = second.legacyPublishedIds;
    first.legacyPublishedIds = [secondPublished];
    second.legacyPublishedIds = [firstPublished];
    evidence.migration.find(row => row.publishedId === firstPublished).candidateIds = [second.id];
    evidence.migration.find(row => row.publishedId === secondPublished).candidateIds = [first.id];
    const result = await audit(paths, evidence);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /identity candidate link mismatch/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('identity audit rejects forged legacy IDs, missing expected edges and duplicate reciprocal edges', async () => {
  const root = await mkdtemp(join(tmpdir(), 'identity-audit-'));
  try {
    const paths = await fixture(root);
    // A distinct provider rule can legitimately map to the same old event.
    const split = buildIdentityShard({ country: 'XX', year: 2027, status: 'candidate', observancesIncluded: true,
      jurisdictionInventory: inventory, holidays: [holiday, calculated] },
    [...claims, ...claims.map(claim => ({ ...claim, rule: 'other-new-year-rule' }))], [calculated]);
    const valid = await audit(paths, split);
    assert.equal(valid.status, 0, valid.stderr);
    const forged = structuredClone(split);
    const provider = forged.records.find(row => row.source === SOURCE);
    provider.legacyIdCandidates = [holiday.id, 'unrelated-id'];
    const missing = structuredClone(split);
    const omitted = missing.records.find(row => row.source === SOURCE);
    omitted.legacyPublishedIds = [];
    missing.migration.find(row => row.publishedId === holiday.id).candidateIds =
      missing.migration.find(row => row.publishedId === holiday.id).candidateIds.filter(id => id !== omitted.id);
    const duplicate = structuredClone(split);
    const mapping = duplicate.migration.find(row => row.publishedId === holiday.id);
    mapping.candidateIds.push(mapping.candidateIds[0]);
    const forgedCalculated = structuredClone(split);
    const calc = forgedCalculated.records.find(row => row.source !== SOURCE);
    calc.legacyIdCandidates = [holiday.id];
    for (const [evidence, error] of [[forged, /identity legacy candidate IDs mismatch/],
      [missing, /identity candidate link mismatch/], [duplicate, /identity published link mismatch/],
      [forgedCalculated, /identity candidate link mismatch/]]) {
      const result = await audit(paths, evidence);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, error);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
