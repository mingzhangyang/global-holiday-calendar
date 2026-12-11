import { test, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dependencyClosure, isUpToDate, writeIntegrity } from '../lib/build-cache.mjs';

let dir, out, integrity;
const HASH = 'a'.repeat(64);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dataset-cache-'));
  out = join(dir, 'data');
  integrity = join(dir, 'cache', 'integrity.json');
  await mkdir(join(out, 'holidays', 'US'), { recursive: true });
  await writeFile(join(out, 'manifest.json'), JSON.stringify({ inputHash: HASH }));
  await writeFile(join(out, 'countries.json'), '{"countries":[{"code":"US"}]}');
  await writeFile(join(out, 'holidays', 'US', '2026.json'), '{"year":2026}');
  await writeFile(join(out, 'holidays', 'US', '2027.json'), '{"year":2027}');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test('a verified output with the same inputs is up to date', async () => {
  expect(Object.keys(await writeIntegrity(out, integrity, HASH))).toEqual([
    'countries.json', 'holidays/US/2026.json', 'holidays/US/2027.json', 'manifest.json'
  ]);
  expect(await isUpToDate(out, integrity, HASH)).toBe(true);
});

test('a deleted shard forces a rebuild even though the manifest is intact', async () => {
  await writeIntegrity(out, integrity, HASH);
  await unlink(join(out, 'holidays', 'US', '2027.json'));
  expect(await isUpToDate(out, integrity, HASH)).toBe(false);
});

test('an altered or an extra file forces a rebuild', async () => {
  await writeIntegrity(out, integrity, HASH);
  await writeFile(join(out, 'holidays', 'US', '2026.json'), '{"year":2026,"holidays":[]}');
  expect(await isUpToDate(out, integrity, HASH)).toBe(false);

  await writeIntegrity(out, integrity, HASH);
  await writeFile(join(out, 'holidays', 'US', '2028.json'), '{}');
  expect(await isUpToDate(out, integrity, HASH)).toBe(false);
});

test('changed inputs, a missing record or a stale manifest force a rebuild', async () => {
  await writeIntegrity(out, integrity, HASH);
  expect(await isUpToDate(out, integrity, 'b'.repeat(64))).toBe(false);

  await writeFile(join(out, 'manifest.json'), JSON.stringify({ inputHash: 'c'.repeat(64) }));
  await writeIntegrity(out, integrity, HASH);
  expect(await isUpToDate(out, integrity, HASH)).toBe(false);

  await rm(integrity);
  expect(await isUpToDate(out, integrity, HASH)).toBe(false);
});

test('the fingerprint covers transitive dependencies, resolved nearest-first', () => {
  const lock = { packages: {
    'node_modules/date-holidays': { version: '3.26.0', integrity: 'sha512-a', dependencies: { parser: '^1', tz: '^1' } },
    'node_modules/parser': { version: '1.0.0', integrity: 'sha512-b', dependencies: { tz: '^2' } },
    'node_modules/parser/node_modules/tz': { version: '2.0.0', integrity: 'sha512-c' },
    'node_modules/tz': { version: '1.0.0', integrity: 'sha512-d' },
    'node_modules/vite': { version: '7.0.0', integrity: 'sha512-e' }
  } };
  const closure = dependencyClosure(lock, 'date-holidays');
  expect(Object.keys(closure)).toEqual(['node_modules/date-holidays', 'node_modules/parser', 'node_modules/parser/node_modules/tz', 'node_modules/tz']);

  lock.packages['node_modules/parser/node_modules/tz'].integrity = 'sha512-changed';
  expect(dependencyClosure(lock, 'date-holidays')).not.toEqual(closure);
  expect(() => dependencyClosure({ packages: { 'node_modules/date-holidays': { dependencies: { gone: '1' } } } }, 'date-holidays')).toThrow(/cannot resolve gone/);
});
