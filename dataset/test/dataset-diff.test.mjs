import { test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSnapshot, compareSnapshots } from '../lib/dataset-diff.mjs';

const row = (id, date, extra = {}) => ({ id, date, name: id, type: 'public', scope: 'public', global: true, providerType: 'public', ...extra });
const write = (path, value) => writeFile(path, JSON.stringify(value));
async function fixture(root, rows, schema = 'global-holiday-dataset-v1') {
  await mkdir(join(root, 'holidays', 'XX'), { recursive: true });
  await write(join(root, 'countries.json'), { countries: [{ code: 'XX' }] });
  await write(join(root, 'manifest.json'), { schema, countryCount: 1, shardCount: 1, rowCount: rows.length, years: [2027, 2027] });
  await write(join(root, 'holidays/XX/2027.json'), { schema, country: 'XX', year: 2027, holidays: rows });
}

test('reports exact additions, removals, legal classification changes and coverage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'holiday-diff-'));
  try {
    const before = join(root, 'before'), after = join(root, 'after');
    await fixture(before, [row('same', '2027-01-01'), row('removed', '2027-02-01')]);
    await fixture(after, [row('same', '2027-01-01', { global: false, type: 'cultural', scope: 'extended' }), row('added', '2027-03-01')]);
    const result = compareSnapshots(await readSnapshot(before), await readSnapshot(after));
    assert.deepEqual(result.counts, { rowsBefore: 2, rowsAfter: 2, added: 1, removed: 1, changed: 1 });
    assert.deepEqual(result.changed[0].fields, ['global', 'scope', 'type']);
    assert.equal(result.added[0].row.id, 'added');
    assert.equal(result.removed[0].row.id, 'removed');
    assert.deepEqual(result.coverage.addedShards, []);
    assert.equal(result.classifications.find(x => x.type === 'cultural').delta, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('rejects partial snapshots, duplicate IDs and schema-incompatible comparisons', async () => {
  const root = await mkdtemp(join(tmpdir(), 'holiday-diff-'));
  try {
    const before = join(root, 'before'), after = join(root, 'after');
    const data = [row('same', '2027-01-01')];
    await fixture(before, data);
    await fixture(after, data, 'future-v2');
    assert.throws(() => compareSnapshots({ manifest: { schema: 'v1' } }, { manifest: { schema: 'v2' } }), /schemas differ/);
    await rm(join(after, 'holidays/XX/2027.json'));
    await assert.rejects(readSnapshot(after), /missing or extra shard files/);
    await fixture(after, [...data, ...data]);
    await assert.rejects(readSnapshot(after), /duplicate snapshot row id/);
    await fixture(after, data);
    await write(join(after, 'manifest.json'), { schema: 'global-holiday-dataset-v1', countryCount: 1, shardCount: 1, rowCount: 2, years: [2027, 2027] });
    await assert.rejects(readSnapshot(after), /manifest counts mismatch/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('explicit v1 to v2 scope migration requires the exact same identities and non-scope data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'holiday-scope-migration-'));
  try {
    const before = join(root, 'before'), after = join(root, 'after');
    const old = row('local', '2027-02-01', { global: false, type: 'cultural', scope: 'extended' });
    const current = { ...old, type: 'public', legalNature: 'statutory' };
    await fixture(before, [old]);
    await fixture(after, [current], 'global-holiday-dataset-v2');
    const original = await readSnapshot(before), updated = await readSnapshot(after);
    assert.throws(() => compareSnapshots(original, updated), /schemas differ/);
    const result = compareSnapshots(original, updated, { scopeMigration: true });
    assert.deepEqual(result.changed[0].fields, ['legalNature', 'type']);
    assert.equal(result.counts.added, 0);
    await fixture(after, [{ ...current, date: '2027-02-02' }], 'global-holiday-dataset-v2');
    const moved = await readSnapshot(after);
    assert.throws(() => compareSnapshots(original, moved, { scopeMigration: true }), /scope migration changed identity/);
    await fixture(after, [current, row('new', '2027-03-01')], 'global-holiday-dataset-v2');
    const added = await readSnapshot(after);
    assert.throws(() => compareSnapshots(original, added, { scopeMigration: true }), /added or removed identities/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
