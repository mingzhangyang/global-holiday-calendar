// H2.7F explicit review step: write, apply and roll back a candidate. Nothing
// here runs on its own. Applying needs a named reviewer, the exact SHA-256 of
// the candidate manifest the reviewer read, unchanged base files, a fresh
// re-derivation that reproduces the candidate byte for byte, and then every
// existing independent release gate on a full rebuild. Any failure restores
// the original registry bytes and proves they are byte-identical.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { validateEvidence } from '../lib/official-evidence.mjs';
import { CANDIDATE_SCHEMA, CONFIG_FILES, FILE_KEYS, sha256, identityRetentionViolations, bindingViolations } from './candidates.mjs';
import { sameJson } from './json-text.mjs';

export const ACCEPTANCE_SENTINEL = '.h27f-acceptance-root';
const check = (ok, message) => { if (!ok) throw new Error(message); };
const AUTOMATED_REVIEWERS = /^(?:ci|bot|auto|automatic|automation|github-actions|actions|claude|system|none|unknown)$/i;

/** Write candidate.json, the after files, the base copies and a unified diff. */
export async function writeCandidate(dir, { manifest, files }, texts) {
  check(manifest.status === 'ready' || !files, 'only a ready candidate has files');
  // Never discard an apply record or its rollback snapshot by regenerating over it.
  check(!existsSync(join(dir, 'apply-report.json')), `${dir} holds an apply report; keep it, or move it away deliberately before regenerating`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, 'after'), { recursive: true }); await mkdir(join(dir, 'base'), { recursive: true });
  const bytes = JSON.stringify(manifest, null, 2) + '\n';
  await writeFile(join(dir, 'candidate.json'), bytes);
  if (!files) return { sha256: sha256(bytes), patch: null };
  const patches = [];
  for (const k of FILE_KEYS) {
    const name = CONFIG_FILES[k].split('/').pop();
    await writeFile(join(dir, 'base', name), texts[k]); await writeFile(join(dir, 'after', name), files[k]);
    if (texts[k] === files[k]) continue;
    const diff = spawnSync('git', ['diff', '--no-index', '--no-color', '-U2', join(dir, 'base', name), join(dir, 'after', name)], { encoding: 'utf8' });
    check(diff.status === 1, `diff failed for ${name}`);
    patches.push(diff.stdout.replaceAll(join(dir, 'base') + '/', '/dataset/config/').replaceAll(join(dir, 'after') + '/', '/dataset/config/'));
  }
  await writeFile(join(dir, 'patch.diff'), patches.join(''));
  return { sha256: sha256(bytes), patch: join(dir, 'patch.diff') };
}

async function readTexts(root) { return Object.fromEntries(await Promise.all(FILE_KEYS.map(async k => [k, await readFile(join(root, CONFIG_FILES[k]), 'utf8')]))); }
async function writeAtomic(path, text) { const tmp = path + '.h27f-tmp'; await writeFile(tmp, text); await rename(tmp, path); }
async function restore(root, snapshot, expected) {
  for (const k of FILE_KEYS) await writeAtomic(join(root, CONFIG_FILES[k]), snapshot[k]);
  const now = await readTexts(root);
  const identical = FILE_KEYS.every(k => now[k] === snapshot[k] && sha256(now[k]) === expected[k]);
  check(identical, 'ROLLBACK FAILED: restored registry bytes differ from the snapshot');
  return { byteIdentical: true, sha256: Object.fromEntries(FILE_KEYS.map(k => [k, sha256(now[k])])) };
}

/**
 * Apply a reviewed candidate. `regenerate(texts, manifest)` must re-derive
 * {manifest, files} from the current base registry texts. `gates` is
 * { pre: [...], post: [...] } of { name, run: async () => ({ ok, detail }) }.
 */
export async function applyCandidate({ root, dir, reviewedBy, confirm, attestSource = null, regenerate, gates, env = process.env, faults = {} }) {
  const bytes = await readFile(join(dir, 'candidate.json'), 'utf8');
  check(typeof confirm === 'string' && sha256(bytes) === confirm, 'confirmation digest does not match candidate.json: review the exact manifest and pass its SHA-256');
  const manifest = JSON.parse(bytes);
  check(manifest.schema === CANDIDATE_SCHEMA && manifest.status === 'ready' && manifest.automaticVerdict === 'none', `candidate is not ready (${manifest.status})`);
  check(typeof reviewedBy === 'string' && reviewedBy.trim() === reviewedBy && reviewedBy.length >= 2 && !AUTOMATED_REVIEWERS.test(reviewedBy), 'a named human reviewer is required (--reviewed-by)');
  // No automatic publishing: CI may only exercise a disposable acceptance copy.
  if (env.CI || env.GITHUB_ACTIONS) check(existsSync(join(root, ACCEPTANCE_SENTINEL)), 'apply-candidate refuses to modify a real checkout in CI');
  if (manifest.evidenceOps.length) check(manifest.citeableSources.includes(attestSource), `evidence changes need --attest-source naming one of: ${manifest.citeableSources.join(', ')}`);
  const reportPath = join(dir, 'apply-report.json');
  if (existsSync(reportPath)) {
    const previous = JSON.parse(await readFile(reportPath, 'utf8')).status;
    check(!['applying', 'applied', 'needs-manual-recovery'].includes(previous), `candidate is already ${previous}; roll it back or recover it first`);
  }
  const base = await readTexts(root);
  for (const k of FILE_KEYS) check(sha256(base[k]) === manifest.base[k], `${CONFIG_FILES[k]} changed since the candidate was generated; regenerate it`);
  const files = {};
  for (const k of FILE_KEYS) {
    files[k] = await readFile(join(dir, 'after', CONFIG_FILES[k].split('/').pop()), 'utf8');
    check(sha256(files[k]) === manifest.after[k], `candidate file ${CONFIG_FILES[k]} was modified after generation`);
  }
  const results = [];
  const runGate = async gate => {
    const started = Date.now();
    let r;
    try { r = await gate.run(); } catch (error) { r = { ok: false, detail: error.message }; }
    const entry = { name: gate.name, ok: r.ok === true, ms: Date.now() - started, detail: r.detail ?? null };
    results.push(entry); return entry;
  };
  // The baseline the re-derivation reads must itself be a verified build of the base files.
  for (const gate of gates.pre ?? []) {
    const r = await runGate(gate);
    if (!r.ok) return { status: 'not-applied', failedGate: r.name, gates: results, written: false };
  }
  // Re-derive from the base files: a hand-edited digest, ID or field cannot pass.
  const again = await regenerate(base, manifest);
  check(again.manifest.status === 'ready' && sameJson(again.manifest, manifest), 'regenerated candidate manifest differs from the reviewed one');
  for (const k of FILE_KEYS) check(again.files[k] === files[k], `regenerated ${CONFIG_FILES[k]} differs from the reviewed candidate`);
  // Independent constraint checks on the bytes about to be written.
  const parsed = Object.fromEntries(FILE_KEYS.map(k => [k, JSON.parse(files[k])]));
  validateEvidence(parsed.evidence, parsed.corrections);
  const retention = identityRetentionViolations(JSON.parse(base.publication), parsed.publication);
  check(!retention.length, `published identity would change: ${retention.join('; ')}`);
  const binding = bindingViolations(parsed.evidence, parsed.publication);
  check(!binding.length, `scope binding violation: ${binding.join('; ')}`);
  const snapshotDir = join(dir, 'rollback');
  await mkdir(snapshotDir, { recursive: true });
  for (const k of FILE_KEYS) await writeFile(join(snapshotDir, CONFIG_FILES[k].split('/').pop()), base[k]);
  for (const k of FILE_KEYS) check(await readFile(join(snapshotDir, CONFIG_FILES[k].split('/').pop()), 'utf8') === base[k], 'rollback snapshot is not byte-identical');
  // Recorded before the first write, so an interrupted apply (Ctrl-C, OOM) can still be rolled back by the tool.
  const record = { schema: 'holiday-intelligence-candidate-apply-v1', candidateId: manifest.id, candidateSha256: confirm, reviewedBy, attestSource,
    base: manifest.base, after: manifest.after };
  const saveReport = async report => { await writeFile(reportPath + '.tmp', JSON.stringify(report, null, 2) + '\n'); await rename(reportPath + '.tmp', reportPath); return report; };
  await saveReport({ ...record, status: 'applying', startedAt: new Date().toISOString(), gates: results });
  try {
    for (const k of FILE_KEYS) {
      if (faults.failWrite === k) throw new Error(`injected write failure on ${CONFIG_FILES[k]}`);
      await writeAtomic(join(root, CONFIG_FILES[k]), files[k]);
    }
  } catch (error) {
    // Each file is either still the base bytes or exactly the candidate's; anything else is not ours to overwrite.
    const now = await readTexts(root);
    const ours = FILE_KEYS.every(k => now[k] === base[k] || now[k] === files[k]);
    if (!ours) return saveReport({ ...record, status: 'needs-manual-recovery', failedGate: 'write', error: error.message, gates: results });
    const rollback = await restore(root, base, manifest.base);
    return saveReport({ ...record, status: 'rolled-back', failedGate: 'write', error: error.message, gates: results, rollback });
  }
  for (const gate of gates.post ?? []) {
    const r = await runGate(gate);
    if (!r.ok) {
      // The gates take minutes: never restore over a file someone edited meanwhile.
      const now = await readTexts(root);
      const changed = FILE_KEYS.filter(k => sha256(now[k]) !== manifest.after[k]);
      if (changed.length) return saveReport({ ...record, status: 'needs-manual-recovery', failedGate: r.name, gates: results,
        error: `${changed.map(k => CONFIG_FILES[k]).join(', ')} changed while the gates ran; not restored. Snapshot: ${snapshotDir}` });
      const rollback = await restore(root, base, manifest.base);
      return saveReport({ ...record, status: 'rolled-back', failedGate: r.name, gates: results, rollback });
    }
  }
  return saveReport({ ...record, status: 'applied', appliedAt: new Date().toISOString(), gates: results });
}

/** Undo an applied candidate: only if the files are still exactly what it wrote. */
export async function rollbackCandidate({ root, dir, confirm }) {
  const report = JSON.parse(await readFile(join(dir, 'apply-report.json'), 'utf8'));
  // 'applying' is an apply that was interrupted after the first write.
  check(['applied', 'applying'].includes(report.status) && report.candidateSha256 === confirm, 'no applied candidate with this confirmation digest');
  const current = await readTexts(root);
  // An interrupted apply may have written only some files; each must be the base or the candidate bytes.
  for (const k of FILE_KEYS) check(sha256(current[k]) === report.after[k] || (report.status === 'applying' && sha256(current[k]) === report.base[k]),
    `${CONFIG_FILES[k]} changed after the candidate was applied; refusing to overwrite`);
  const snapshot = Object.fromEntries(await Promise.all(FILE_KEYS.map(async k => [k, await readFile(join(dir, 'rollback', CONFIG_FILES[k].split('/').pop()), 'utf8')])));
  for (const k of FILE_KEYS) check(sha256(snapshot[k]) === report.base[k], 'rollback snapshot does not match the recorded base');
  const rollback = await restore(root, snapshot, report.base);
  const next = { ...report, status: 'rolled-back-on-request', rolledBackAt: new Date().toISOString(), rollback };
  await writeFile(join(dir, 'apply-report.json'), JSON.stringify(next, null, 2) + '\n');
  return next;
}

// ---- Gates ------------------------------------------------------------------------
function command(name, args, { cwd, env = {}, stdout = null }) {
  return { name, run: () => new Promise(done => {
    const child = spawn(args[0], args.slice(1), { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    child.stdout.on('data', c => out.push(c)); child.stderr.on('data', c => err.push(c));
    child.on('close', async code => {
      const text = Buffer.concat(out).toString();
      if (stdout) await writeFile(stdout, text);
      const tail = (text + Buffer.concat(err).toString()).trim().split('\n').slice(-6).join('\n');
      done({ ok: code === 0, detail: tail });
    });
  }) };
}

/** Raw shards and ledgers unchanged; every published official row keeps its ID and UID. */
export async function snapshotRetention(beforeDir, afterDir) {
  const problems = [];
  let shards = 0, identical = 0, officialRows = 0;
  const countries = (await readdir(join(beforeDir, 'holidays'))).sort();
  check(isDeepStrictEqual(countries, (await readdir(join(afterDir, 'holidays'))).sort()), 'country directories differ');
  for (const c of countries) for (const f of (await readdir(join(beforeDir, 'holidays', c))).sort()) {
    shards++;
    const [a, b] = await Promise.all([readFile(join(beforeDir, 'holidays', c, f), 'utf8'), readFile(join(afterDir, 'holidays', c, f), 'utf8').catch(() => null)]);
    if (b === null) { problems.push(`${c}/${f} missing`); continue; }
    if (a === b) { identical++; continue; }
    const x = JSON.parse(a), y = JSON.parse(b);
    if (!isDeepStrictEqual(x.holidays, y.holidays) || !isDeepStrictEqual(x.regionalLedger, y.regionalLedger)) problems.push(`${c}/${f} raw rows or ledger changed`);
    const after = new Map((y.officialPublication?.scopes ?? []).flatMap(s => [...s.publicRows, ...s.excludedRows].map(r => [`${s.id}|${r.id}`, r.icsUid])));
    for (const s of x.officialPublication?.scopes ?? []) for (const r of [...s.publicRows, ...s.excludedRows]) {
      officialRows++;
      if (after.get(`${s.id}|${r.id}`) !== r.icsUid) problems.push(`${c}/${f} ${s.id}: ${r.id} lost or changed UID`);
    }
    const defaults = z => Object.fromEntries((z.officialPublication?.scopes ?? []).filter(s => s.defaultForPath !== undefined).map(s => [s.id, s.defaultForPath]));
    for (const [id, v] of Object.entries(defaults(x))) if (defaults(y)[id] !== v) problems.push(`${c}/${f} default basis of ${id} changed`);
  }
  return { ok: problems.length === 0, detail: problems.length ? problems.slice(0, 10).join('; ') : `${shards} shards, ${identical} byte-identical, ${officialRows} official rows retained in changed shards` };
}

/** The existing independent release gates, in CI order, on a fresh full build. */
export function defaultGates({ root, work, baseData, baseCache, manifest }) {
  const node = process.execPath, data = join(work, 'data'), cache = join(work, 'dataset-cache');
  const npx = resolve(root, 'node_modules', '.bin', 'vitest');
  const opts = { cwd: root };
  const surfaces = join(work, 'surfaces.json');
  return {
    pre: [command('baseline-build', [node, 'dataset/build.mjs', '--out', baseData, '--cache', baseCache], opts)],
    post: [
      command('build', [node, 'dataset/build.mjs', '--force', '--out', data, '--cache', cache], opts),
      command('identity-audit', [node, 'dataset/identity-audit.mjs', '--public-data', data, cache], opts),
      command('official-evidence-audit', [node, 'dataset/official-evidence-audit.mjs', '--cache', cache, '--public-data', data], opts),
      command('official-publication-audit', [node, 'dataset/official-publication-audit.mjs', '--cache', cache, '--public-data', data], opts),
      command('us-legal-review-audit', [node, 'dataset/us-legal-review-audit.mjs', '--cache', cache, '--public-data', data], opts),
      command('us-state-governance-audit', [node, 'dataset/us-state-governance-audit.mjs', '--cache', cache, '--public-data', data], opts),
      command('calculated-date-audit', [node, 'dataset/calculated-date-audit.mjs', data], opts),
      command('migration', [node, 'dataset/diff.mjs', baseData, data, '--regional-review-migration', 'dataset/config/regional-reviews.json', 'dataset/config/regional-reviews.json'],
        { ...opts, stdout: join(work, 'migration.json') }),
      { name: 'uid-retention', run: () => snapshotRetention(baseData, data) },
      { name: 'surface-consistency', run: async () => {
        const events = await surfaceEvents(data, manifest);
        await writeFile(surfaces, JSON.stringify({ dataDir: data, events }, null, 2) + '\n');
        return command('surface-consistency', [npx, 'run', '--config', 'dataset/intelligence/vitest.candidates.config.mjs'], { ...opts, env: { H27F_SURFACE_SPEC: surfaces } }).run();
      } },
      command('worker-publication-tests', [npx, 'run', 'worker/official-publication.test.js', 'worker/official-regional-publication.test.js'], opts)
    ]
  };
}

/** Published events of the affected scopes, with default-basis facts read from the built shards. */
export async function surfaceEvents(data, manifest) {
  const out = [];
  for (const a of manifest.affected) {
    const shard = JSON.parse(await readFile(join(data, 'holidays', a.country, `${a.year}.json`), 'utf8'));
    const group = (shard.officialPublication?.scopes ?? []).filter(s => s.path === a.path);
    const scope = group.find(s => s.id === a.scopeId);
    check(scope, `affected scope ${a.scopeId} is not published in the built shard`);
    for (const r of manifest.identities.filter(x => x.scopeId === a.scopeId && x.status !== 'excluded-retained')) {
      out.push({ scopeId: a.scopeId, country: a.country, year: a.year, path: a.path, basis: a.basis, key: r.key, date: r.date,
        eventId: r.new.eventId, icsUid: r.new.icsUid, status: r.status, multiBasis: group.length > 1,
        defaultForPath: group.length === 1 || scope.defaultForPath === true });
    }
  }
  return out;
}
