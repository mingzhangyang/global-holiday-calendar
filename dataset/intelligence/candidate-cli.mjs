// H2.7F command line: candidates, apply-candidate, rollback-candidate and
// candidate-acceptance. Candidates and reports go to .cache/intelligence;
// dataset/config changes only through apply-candidate, by a named reviewer.
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { compareAll, readCaptureDirectory } from './comparison.mjs';
import { ruleSetDigest } from './semantics.mjs';
import { CONFIG_FILES, FILE_KEYS, sha256, listFindings, evidenceOpsFor, generateCandidate, loadBaseline } from './candidates.mjs';
import { ACCEPTANCE_SENTINEL, writeCandidate, applyCandidate, rollbackCandidate, defaultGates } from './candidate-apply.mjs';

const check = (ok, message) => { if (!ok) throw new Error(message); };
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const config = (root, name) => readJson(join(root, 'dataset', 'config', name + '.json'));
const texts = async root => Object.fromEntries(await Promise.all(FILE_KEYS.map(async k => [k, await readFile(join(root, CONFIG_FILES[k]), 'utf8')])));
const MULTI = new Set(['--finding']);
function parse(args, allowed, flags = []) {
  const opts = { '--finding': [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (flags.includes(a)) { opts[a] = true; continue; }
    check(allowed.includes(a) && args[i + 1] !== undefined, `unknown or incomplete option ${a}`);
    if (MULTI.has(a)) opts[a].push(args[++i]); else opts[a] = args[++i];
  }
  return opts;
}

export async function comparisonInputs(root) {
  return { evidence: await config(root, 'official-evidence'), regional: await config(root, 'regional-official-evidence'),
    publication: await config(root, 'official-publication'), rules: await config(root, 'holiday-rules'),
    candidates: (await config(root, 'intelligence-sources')).candidates, regionalReviews: await config(root, 'regional-reviews') };
}

/** Generate a candidate from findings of a comparison report against the registry texts of `root`. */
export async function candidateFor({ root, report, fingerprints, sync = false, overrides = {}, revision = null, reason, baseData, baseCache, rules }) {
  const t = await texts(root), evidence = JSON.parse(t.evidence);
  const findings = listFindings(report, evidence);
  const selected = fingerprints.map(fp => { const f = findings.find(x => x.fingerprint === fp); check(f, `unknown finding ${fp}`); return f; });
  check(selected.length || sync, 'select at least one --finding, or --sync');
  const { ops, provenance } = evidenceOpsFor(selected, { evidence, rules: rules ?? await config(root, 'holiday-rules'), overrides });
  if (sync) provenance.push({ kind: 'publication-sync', finding: null });
  const ctx = await loadBaseline({ publicData: baseData, cache: baseCache, evidence });
  return { texts: t, findings, ...generateCandidate({ texts: t, ops, provenance, ctx, revision, ...(reason ? { reason } : {}) }) };
}
const regenerator = ({ baseData, baseCache }) => async (base, manifest) => {
  const ctx = await loadBaseline({ publicData: baseData, cache: baseCache, evidence: JSON.parse(base.evidence) });
  return generateCandidate({ texts: base, ops: manifest.evidenceOps, provenance: manifest.provenance, ctx,
    revision: manifest.revisionOverride, reason: manifest.correctionReason });
};
const summary = m => ({ id: m.id, status: m.status, kind: m.kind, revision: m.revision, evidenceOps: m.evidenceOps, affected: m.affected,
  newOrChangedIdentities: m.identities.filter(r => r.status !== 'retained'), retainedIdentities: m.identities.filter(r => r.status === 'retained').length,
  blocked: m.blocked, reviewRequirements: m.reviewRequirements, citeableSources: m.citeableSources });

const inside = (parent, child) => { const r = relative(parent, child); return r !== '' && !r.startsWith('..') && !isAbsolute(r); };
/** The gate work directory is deleted before use: only a directory strictly inside the intelligence cache that does not contain the candidate qualifies. */
export function dedicatedWorkDir(cache, dir, work) {
  return inside(resolve(cache), resolve(work)) && !inside(resolve(work), resolve(dir)) && resolve(work) !== resolve(dir);
}

export async function candidateCommand(args, { root, cache }) {
  const [command, ...rest] = args;
  const dirOf = id => { check(/^c1-[a-f0-9]{20}$/.test(id ?? ''), 'invalid candidate ID'); return join(cache, 'candidates', id); };
  if (command === 'candidates') {
    const o = parse(rest, ['--report', '--finding', '--key', '--role', '--revision', '--reason', '--public-data', '--cache'], ['--sync']);
    const report = await readJson(o['--report'] ?? join(cache, 'layer-comparison.json'));
    const baseData = resolve(root, o['--public-data'] ?? 'public/data'), baseCache = resolve(root, o['--cache'] ?? '.cache/dataset');
    if (!o['--finding'].length && !o['--sync']) {
      const findings = listFindings(report, await config(root, 'official-evidence'));
      const counts = {};
      for (const f of findings) { const k = f.eligibility.status; counts[k] = (counts[k] ?? 0) + 1; }
      const out = { schema: 'holiday-intelligence-candidate-findings-v1', reportAsOf: report.asOf, counts,
        selectable: findings.filter(f => f.eligibility.status !== 'not-eligible'), notEligibleReasons: Object.entries(findings.filter(f => f.eligibility.status === 'not-eligible')
          .reduce((m, f) => ({ ...m, [f.eligibility.reason]: (m[f.eligibility.reason] ?? 0) + 1 }), {})).map(([reason, count]) => ({ reason, count })) };
      await mkdir(cache, { recursive: true });
      await writeFile(join(cache, 'candidate-findings.json'), JSON.stringify({ ...out, findings }, null, 2) + '\n');
      console.log(JSON.stringify(out, null, 2));
      return 0;
    }
    const result = await candidateFor({ root, report, fingerprints: o['--finding'], sync: !!o['--sync'], overrides: { key: o['--key'], role: o['--role'] },
      revision: o['--revision'] ?? null, reason: o['--reason'], baseData, baseCache });
    const dir = dirOf(result.manifest.id);
    const written = await writeCandidate(dir, result, result.texts);
    console.log(JSON.stringify({ ...summary(result.manifest), directory: dir, patch: written.patch, candidateSha256: written.sha256,
      next: result.manifest.status === 'ready' ? `review ${written.patch}, then: node dataset/intelligence/run.mjs apply-candidate ${result.manifest.id} --reviewed-by NAME --confirm ${written.sha256}${result.manifest.evidenceOps.length ? ' --attest-source SOURCE' : ''}` : null }, null, 2));
    return result.manifest.status === 'ready' ? 0 : 1;
  }
  if (command === 'apply-candidate') {
    const [id, ...more] = rest;
    const o = parse(more, ['--reviewed-by', '--confirm', '--attest-source', '--root', '--base-data', '--base-cache', '--work']);
    const target = resolve(o['--root'] ?? root);
    const baseData = resolve(target, o['--base-data'] ?? 'public/data'), baseCache = resolve(target, o['--base-cache'] ?? '.cache/dataset');
    const dir = dirOf(id), work = resolve(o['--work'] ?? join(dir, 'gates'));
    check(dedicatedWorkDir(cache, dir, work), '--work must be a dedicated directory under .cache/intelligence (it is deleted before use)');
    await rm(work, { recursive: true, force: true }); await mkdir(work, { recursive: true });
    const manifest = await readJson(join(dir, 'candidate.json'));
    const report = await applyCandidate({ root: target, dir, reviewedBy: o['--reviewed-by'], confirm: o['--confirm'], attestSource: o['--attest-source'] ?? null,
      regenerate: regenerator({ baseData, baseCache }), gates: defaultGates({ root: target, work, baseData, baseCache, manifest }) });
    console.log(JSON.stringify(report, null, 2));
    return report.status === 'applied' ? 0 : 1;
  }
  if (command === 'rollback-candidate') {
    const [id, ...more] = rest;
    const o = parse(more, ['--confirm', '--root']);
    const report = await rollbackCandidate({ root: resolve(o['--root'] ?? root), dir: dirOf(id), confirm: o['--confirm'] });
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  if (command === 'candidate-acceptance') {
    const o = parse(rest, ['--base-data', '--base-cache', '--as-of']);
    const result = await acceptance({ root, cache, baseData: resolve(root, o['--base-data'] ?? 'public/data'), baseCache: resolve(root, o['--base-cache'] ?? '.cache/dataset'), asOf: o['--as-of'] ?? '2026-12-17' });
    console.log(JSON.stringify(result.summary, null, 2));
    return result.summary.passed ? 0 : 1;
  }
  throw new Error('unknown candidate command');
}

// ---- Acceptance ---------------------------------------------------------------------
/** A disposable copy of the repository the gates can build. Never the real checkout. */
export async function scratchRoot(root) {
  const dir = await mkdtemp(join(tmpdir(), 'h27f-acceptance-'));
  for (const d of ['dataset', 'shared', 'worker', 'src']) await cp(join(root, d), join(dir, d), { recursive: true });
  for (const f of ['package.json', 'package-lock.json', 'vite.config.js', 'index.html']) await cp(join(root, f), join(dir, f));
  await symlink(join(root, 'node_modules'), join(dir, 'node_modules'));
  await writeFile(join(dir, ACCEPTANCE_SENTINEL), 'Disposable H2.7F acceptance copy; never a release checkout.\n');
  return dir;
}

/**
 * End to end, on disposable copies: (A) the real reviewed source~evidence
 * finding, (B) an injected rule addition that allocates a new ID/UID, and
 * (C) injected failures after files were written. Each applied candidate runs
 * every gate, is rolled back, and the copy must be byte-identical again. The
 * real dataset/config files are hashed before and after and must not change.
 */
export async function acceptance({ root, cache, baseData, baseCache, asOf }) {
  const before = await texts(root), cases = [], scratch = [];
  const out = join(cache, 'candidate-acceptance');
  await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  const inputs = await comparisonInputs(root);
  const run = async (label, fn) => { const started = Date.now(); try { cases.push({ label, ...(await fn()), ms: Date.now() - started }); } catch (error) { cases.push({ label, passed: false, error: error.message, ms: Date.now() - started }); } };
  const gatesFor = (target, dir, manifest) => defaultGates({ root: target, work: join(dir, 'gates'), baseData, baseCache, manifest });
  async function fullCycle(name, generated, attestSource) {
    const dir = join(out, name);
    const written = await writeCandidate(dir, generated, generated.texts);
    check(generated.manifest.status === 'ready', `${name}: candidate ${generated.manifest.status}: ${JSON.stringify(generated.manifest.blocked)}`);
    const target = await scratchRoot(root); scratch.push(target);
    const applied = await applyCandidate({ root: target, dir, reviewedBy: 'h27f-acceptance-reviewer', confirm: written.sha256, attestSource,
      regenerate: regenerator({ baseData, baseCache }), gates: gatesFor(target, dir, generated.manifest) });
    check(applied.status === 'applied', `${name}: ${applied.status} at ${applied.failedGate}: ${applied.gates?.find(g => !g.ok)?.detail}`);
    const rolled = await rollbackCandidate({ root: target, dir, confirm: written.sha256 });
    const after = await texts(target);
    const identical = FILE_KEYS.every(k => after[k] === before[k]);
    check(identical, `${name}: rollback is not byte-identical`);
    // Keep the gate reports (migration.json, surfaces.json); drop the rebuilt dataset itself.
    for (const big of ['data', 'dataset-cache']) await rm(join(dir, 'gates', big), { recursive: true, force: true });
    return { passed: true, candidateId: generated.manifest.id, candidateSha256: written.sha256, patch: join(dir, 'patch.diff'),
      evidenceOps: generated.manifest.evidenceOps, affected: generated.manifest.affected.map(a => ({ scopeId: a.scopeId, changes: a.changes })),
      identities: generated.manifest.identities.filter(r => r.status !== 'retained'), retained: generated.manifest.identities.filter(r => r.status === 'retained').length,
      gates: applied.gates.map(g => ({ name: g.name, ok: g.ok, ms: g.ms, detail: g.detail })), rollback: { byteIdentical: identical, sha256: rolled.rollback.sha256 } };
  }
  // (A) Real finding from the committed registries and the replayed captures.
  let realCandidate = null;
  await run('A: real source~evidence name finding (US/MD 2026)', async () => {
    const captures = await readCaptureDirectory(cache, inputs.evidence);
    check(captures.length, 'no capture pointers: run `run.mjs replay` first');
    const report = compareAll(inputs, { asOf, captures });
    const eligible = listFindings(report, inputs.evidence).filter(f => f.eligibility.status === 'eligible');
    check(eligible.length, 'no eligible real finding');
    const generated = await candidateFor({ root, report, fingerprints: eligible.map(f => f.fingerprint), baseData, baseCache });
    realCandidate = generated;
    return { findings: eligible.map(f => ({ fingerprint: f.fingerprint, unit: f.unit, pair: [f.a, f.b], category: f.category, entry: f.entry, kind: f.eligibility.kind })),
      ...(await fullCycle('A-real', generated, generated.manifest.citeableSources[0])) };
  });
  // (B) Injected reverse case: a reviewed rule predicts an extra ACT holiday in 2026.
  let injected = null;
  await run('B: injected rule addition (AU/ACT 2026, new allocation)', async () => {
    const rules = structuredClone(inputs.rules), rs = rules.ruleSets.find(r => r.id === 'au-act-statutory');
    rs.rules.push({ key: 'injected-acceptance', names: { en: 'Injected acceptance holiday' }, date: { kind: 'one-off', date: '2026-11-02' } });
    rs.review.rulesSha256 = ruleSetDigest(rs);
    const report = compareAll({ ...inputs, rules }, { asOf });
    const hits = listFindings(report, inputs.evidence).filter(f => f.eligibility.kind === 'evidence-addition' && f.entry.key === 'injected-acceptance');
    check(hits.length === 1, `expected one injected finding, got ${hits.length}`);
    const generated = await candidateFor({ root, report, fingerprints: [hits[0].fingerprint], baseData, baseCache, rules });
    injected = generated;
    check(generated.manifest.identities.some(r => r.status === 'new-allocation' && r.key === 'injected-acceptance'), 'no new allocation for the injected event');
    return { finding: { fingerprint: hits[0].fingerprint, unit: hits[0].unit, pair: [hits[0].a, hits[0].b], category: hits[0].category, entry: hits[0].entry },
      ...(await fullCycle('B-injected', generated, generated.manifest.citeableSources[0])) };
  });
  // (C) Failures after the files were written, and refusals before writing.
  await run('C: partial failures roll back; tampering is refused', async () => {
    check(injected?.manifest.status === 'ready', 'case B candidate unavailable');
    const dir = join(out, 'C-failures'), written = await writeCandidate(dir, injected, injected.texts);
    const results = {};
    const target = await scratchRoot(root); scratch.push(target);
    const base = { root: target, dir, reviewedBy: 'h27f-acceptance-reviewer', confirm: written.sha256, attestSource: injected.manifest.citeableSources[0], regenerate: regenerator({ baseData, baseCache }) };
    const gates = gatesFor(target, dir, injected.manifest);
    const failing = { name: 'injected-gate-failure', run: async () => ({ ok: false, detail: 'injected failure after the candidate files were written' }) };
    // The first post gate proves the candidate bytes were really on disk before the failure.
    const onDisk = { name: 'candidate-bytes-on-disk', run: async () => { const now = await texts(target); return { ok: FILE_KEYS.every(k => sha256(now[k]) === injected.manifest.after[k]) }; } };
    const g = await applyCandidate({ ...base, gates: { pre: gates.pre, post: [onDisk, failing] } });
    results.gateFailure = { status: g.status, failedGate: g.failedGate, byteIdentical: g.rollback?.byteIdentical === true, gatesRun: g.gates.map(x => [x.name, x.ok]) };
    const w = await applyCandidate({ ...base, gates: { pre: gates.pre, post: [] }, faults: { failWrite: 'corrections' } });
    results.writeFailure = { status: w.status, failedGate: w.failedGate, byteIdentical: w.rollback?.byteIdentical === true };
    const refusals = {};
    const refuse = async (label, args) => { try { await applyCandidate({ ...base, gates: { pre: [], post: [] }, ...args }); refusals[label] = 'NOT REFUSED'; } catch (error) { refusals[label] = error.message; } };
    await refuse('wrong confirmation digest', { confirm: '0'.repeat(64) });
    await refuse('automated reviewer', { reviewedBy: 'ci' });
    await refuse('no source attestation', { attestSource: null });
    const tampered = join(out, 'C-tampered');
    await cp(dir, tampered, { recursive: true });
    const pubPath = join(tampered, 'after', 'official-publication.json'), pub = await readFile(pubPath, 'utf8');
    await writeFile(pubPath, pub.replace(/"correctionsSha256": "[a-f0-9]{64}"/, `"correctionsSha256": "${'f'.repeat(64)}"`));
    await refuse('tampered digest in an after file', { dir: tampered });
    const forged = join(out, 'C-forged');
    await cp(tampered, forged, { recursive: true });
    const m = await readJson(join(forged, 'candidate.json'));
    m.after.publication = sha256(await readFile(join(forged, 'after', 'official-publication.json'), 'utf8'));
    const forgedBytes = JSON.stringify(m, null, 2) + '\n'; await writeFile(join(forged, 'candidate.json'), forgedBytes);
    await refuse('consistently forged manifest', { dir: forged, confirm: sha256(forgedBytes) });
    const stale = await scratchRoot(root); scratch.push(stale);
    const evPath = join(stale, CONFIG_FILES.evidence);
    await writeFile(evPath, (await readFile(evPath, 'utf8')) + '\n');
    await refuse('stale base file', { root: stale });
    const after = await texts(target);
    const identical = FILE_KEYS.every(k => after[k] === before[k]);
    const passed = results.gateFailure.status === 'rolled-back' && results.gateFailure.byteIdentical && g.gates.find(x => x.name === 'candidate-bytes-on-disk')?.ok === true && results.writeFailure.status === 'rolled-back' &&
      results.writeFailure.byteIdentical && Object.values(refusals).every(v => v !== 'NOT REFUSED') && identical;
    return { passed, ...results, refusals, finalByteIdentical: identical };
  });
  for (const dir of scratch) await rm(dir, { recursive: true, force: true });
  const untouched = await texts(root);
  const repositoryUnchanged = FILE_KEYS.every(k => untouched[k] === before[k]);
  const summary = { schema: 'holiday-intelligence-candidate-acceptance-v1', asOf, passed: repositoryUnchanged && cases.every(c => c.passed),
    repositoryConfigUnchanged: repositoryUnchanged, repositoryConfigSha256: Object.fromEntries(FILE_KEYS.map(k => [k, sha256(untouched[k])])),
    automaticPublication: 'none: every apply in this command targets a disposable copy marked ' + ACCEPTANCE_SENTINEL, cases,
    realCandidateForReview: realCandidate?.manifest.status === 'ready' ? { id: realCandidate.manifest.id, patch: join(out, 'A-real', 'patch.diff') } : null };
  await writeFile(join(cache, 'candidate-acceptance.json'), JSON.stringify(summary, null, 2) + '\n');
  check(!existsSync(join(root, ACCEPTANCE_SENTINEL)), 'the real checkout must never carry the acceptance sentinel');
  return { summary };
}
