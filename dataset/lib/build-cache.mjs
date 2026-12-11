// When may dataset/build.mjs skip regeneration? Only when the inputs are
// unchanged AND the output on disk is byte-for-byte what the last successful
// build wrote. A deleted, altered or extra file means a rebuild, so a cached
// skip can never package an incomplete dataset past the build gates.

import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/**
 * The resolved dependency tree of `name` in an npm v2/v3 lockfile:
 * { "node_modules/x": { version, integrity } } for the package and every
 * transitive runtime dependency, resolved the way Node resolves them
 * (nearest node_modules first, then each parent's).
 */
export function dependencyClosure(lock, name) {
  const packages = lock?.packages ?? {};
  const closure = {};
  const resolve = (from, dep) => {
    for (let base = from; ; base = base.slice(0, base.lastIndexOf('/node_modules/'))) {
      const candidate = `${base}/node_modules/${dep}`;
      if (packages[candidate]) return candidate;
      if (!base.includes('/node_modules/')) break;
    }
    return packages[`node_modules/${dep}`] ? `node_modules/${dep}` : null;
  };
  const visit = path => {
    if (closure[path]) return;
    const entry = packages[path];
    if (!entry) throw new Error(`lockfile has no entry for ${path}`);
    closure[path] = { version: entry.version ?? null, integrity: entry.integrity ?? null };
    for (const dep of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) {
      const resolved = resolve(path, dep);
      if (resolved) visit(resolved);
      else if (!entry.optionalDependencies?.[dep]) throw new Error(`lockfile cannot resolve ${dep} for ${path}`);
    }
  };
  visit(`node_modules/${name}`);
  return Object.fromEntries(Object.entries(closure).sort(([a], [b]) => a.localeCompare(b)));
}

/** { "relative/path": sha256 } for every file under `dir`, sorted. */
export async function hashTree(dir) {
  const files = {};
  const walk = async current => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files[relative(dir, path).split(sep).join('/')] = sha256(await readFile(path));
    }
  };
  await walk(dir);
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

/** Record what a successful build wrote to `out`. */
export async function writeIntegrity(out, integrityPath, inputHash, reportPath) {
  const files = await hashTree(out);
  await mkdir(dirname(integrityPath), { recursive: true });
  const reportSha256 = reportPath === undefined ? undefined : sha256(await readFile(reportPath));
  await writeFile(integrityPath, JSON.stringify({ inputHash, files, reportSha256 }) + '\n');
  return files;
}

/**
 * True only when the recorded build used `inputHash` and `out` holds exactly
 * the recorded files with the recorded contents. Any read error is "not up to
 * date": a rebuild is always safe, a wrong skip is not.
 */
export async function isUpToDate(out, integrityPath, inputHash, audit) {
  try {
    const recorded = JSON.parse(await readFile(integrityPath, 'utf8'));
    if (recorded?.inputHash !== inputHash || !recorded.files || !Object.keys(recorded.files).length) return false;
    const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
    if (manifest?.inputHash !== inputHash) return false;
    if (audit !== undefined) {
      const bytes = await readFile(audit.reportPath);
      if (recorded.reportSha256 !== sha256(bytes) || !audit.validate(JSON.parse(bytes.toString('utf8')), manifest)) return false;
    }
    const actual = await hashTree(out);
    const expected = Object.entries(recorded.files);
    return expected.length === Object.keys(actual).length && expected.every(([path, digest]) => actual[path] === digest);
  } catch {
    return false;
  }
}
