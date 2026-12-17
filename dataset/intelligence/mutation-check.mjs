// H2.7D/H2.7F/H2.7G mutation self-check (developer tool, not a CI gate). Each mutation is
// applied to a temporary copy of dataset/, shared/, worker/, src/ and .github/; the H2.7C/H2.7D suites
// and the `rules` gate must then fail. A surviving mutation means a check
// that no test can observe. The repository itself is never modified.
//   node dataset/intelligence/mutation-check.mjs [--only 'F: ']
import { cp, mkdtemp, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const C = 'dataset/intelligence/comparison.mjs', S = 'dataset/intelligence/semantics.mjs', R = 'dataset/intelligence/calendar-rules.mjs';
const G = 'dataset/intelligence/cohort.mjs';
const K = 'dataset/intelligence/candidates.mjs', A = 'dataset/intelligence/candidate-apply.mjs', J = 'dataset/intelligence/json-text.mjs';
export const MUTATIONS = [
  ['key conflict ignored', C, 'if (x.key && y.key && x.key !== y.key)', 'if (false)'],
  ['role conflict ignored', C, 'if (roleConflict(x.roles, y.roles))', 'if (false)'],
  ['shared role fields not compared', C, 'if (shared.length) return shared.some(k => p[k] !== q[k]);', ''],
  ['no key pairing', C, "pairOff(x => x.key ? [x.key] : [], (x, y) => x.date === y.date ? 'name' : 'date', differ);", ''],
  ['no same-date pairing', C, "pairOff(x => [x.date], () => 'name', differ);", ''],
  ['no same-name pairing', C, "pairOff(x => x.names.map(nameKey), () => 'date', differ);", ''],
  ['scope lookup disabled', C, 'const hits = lookup(x);', 'const hits = [];'],
  ['unrelated jurisdictions explain scope', C, "const related = (p, q) => p === q || p.startsWith(q + '/') || q.startsWith(p + '/');", 'const related = () => true;'],
  ['part-day rows compared', C, "const fa = A.filter(x => x.dayPart === 'full'), fb = B.filter(x => x.dayPart === 'full');", 'const fa = A, fb = B;'],
  ['ambiguity treated as match', C, 'if (es.length !== 1 || reverse[es[0]].length !== 1) {', 'if (false) {'],
  ['volume threshold weakened', C, 'minRows: 5, minFraction: 0.2', 'minRows: 50, minFraction: 0.5'],
  ['non-consecutive years compared', C, 'if (points[i].year !== points[i - 1].year + 1) continue;', ''],
  ['removed layer ignored', C, "if (cur === undefined) out.push({ kind: 'layer-removed-since-previous-version'", "if (false) out.push({ kind: 'layer-removed-since-previous-version'"],
  ['stale review window widened', C, 'else if (age > maxAgeDays)', 'else if (age > maxAgeDays * 10)'],
  ['future review date ignored', C, "if (age < 0) out.push({ kind: 'review-date-in-future'", "if (false) out.push({ kind: 'review-date-in-future'"],
  ['evidence digest drift ignored', C, 'if (publication.officialEvidenceSha256 !== current)', 'if (false)'],
  ['content change ignored', C, 'if (meta.changed === true)', 'if (false)'],
  ['configuration change ignored', C, 'if (meta.configChanged === true)', 'if (false)'],
  ['acquisition drift ignored', C, "if (meta.drift?.status === 'review-required')", 'if (false)'],
  ['stale capture ignored', C, 'else if (ageDays(checked, asOf) > maxAgeDays)', 'else if (false)'],
  ['capture report hash not checked', C, '|| sha256(reportBytes) !== meta.reportSha256', ''],
  ['authority always reviewed', C, "  return unit.meta.evidence || unit.meta['regional-evidence'] ? 'diagnostic-scope-without-official-layer-in-pair' : 'no-official-evidence-for-path-year';", "  return 'reviewed-official-evidence';"],
  ['findings marked as agreement', C, "disposition: findings ? 'pending-review' : 'agrees'", "disposition: 'agrees'"],
  ['declared discrepancies not annotated', C, 'if (!unit.declarations?.length) return;', 'return;'],
  ['bound engine name used against every layer', C, "const namesOf = (x, other) => other === 'engine' ? [...x.names, ...(x.engineNames ?? [])] : x.names;", 'const namesOf = x => [...x.names, ...(x.engineNames ?? [])];'],
  ['official ID not compared', C, "export const IDENTITY_FIELDS = ['officialId', 'eventId', 'icsUid', 'newEventId'];", "export const IDENTITY_FIELDS = ['eventId', 'icsUid', 'newEventId'];"],
  ['event ID not compared', C, "export const IDENTITY_FIELDS = ['officialId', 'eventId', 'icsUid', 'newEventId'];", "export const IDENTITY_FIELDS = ['officialId', 'icsUid', 'newEventId'];"],
  ['UID not compared', C, "export const IDENTITY_FIELDS = ['officialId', 'eventId', 'icsUid', 'newEventId'];", "export const IDENTITY_FIELDS = ['officialId', 'eventId', 'newEventId'];"],
  ['new allocation ID not compared', C, "export const IDENTITY_FIELDS = ['officialId', 'eventId', 'icsUid', 'newEventId'];", "export const IDENTITY_FIELDS = ['officialId', 'eventId', 'icsUid'];"],
  ['only the first derived ID counts', C, 'if (!p.some(v => q.includes(v)))', 'if (p[0] !== q[0])'],
  ['missing required identity is agreement', C, 'else if ((p.length || q.length) && (a.requires.includes(field)', 'else if (false && (a.requires.includes(field)'],
  ['engine binding not checked', C, 'if (pub.binding && (pub.binding.date !== other.date || !other.names.includes(pub.binding.name)))', 'if (false)'],
  ['missing binding ignored', C, 'else if (!pub.binding && pub.requiresBinding)', 'else if (false)'],
  ['engine identity not derived', C, 'if (u.layers.publication && regionalReviews) {', 'if (false) {'],
  ['designation not compared', C, 'roles: { legal: legalRoleClass(e.role), designation: e.role, ...(layer', 'roles: { legal: legalRoleClass(e.role), ...(layer'],
  ['designation leaks into fallback', C, ".filter(([k]) => k !== 'designation')", '.filter(() => true)'],
  ['diagnostic scope treated as reviewed', C, "if (unit.meta.evidence?.comparisonPolicy === 'reviewed') return 'reviewed-scope-without-official-layer-in-pair';", "if (unit.meta.evidence) return 'reviewed-scope-without-official-layer-in-pair';"],
  ['report bound to another snapshot accepted', C, 'if (report.snapshotSha256 !== meta.sha256)', 'if (false)'],
  ['live capture not preferred', C, "const rank = c => c.inputKind === 'live-http' ? 0 : 1;", 'const rank = () => 0;'],
  ['future capture time ignored', C, "else if (ageDays(checked, asOf) < 0) out.push({ kind: 'capture-time-in-future'", "else if (false) out.push({ kind: 'capture-time-in-future'"],
  ['unevaluable years not reported', C, 'const unevaluable = results.filter(r => r.meta.rules?.evaluationError)', 'const unevaluable = [].filter(r => r.meta.rules?.evaluationError)'],
  ['evaluation error swallowed', C, 'catch (error) { u.meta.rules.evaluationError = error.message; }', 'catch { /* swallowed */ }'],
  ['source without a unit accepted', C, "check(u, 'acquired source without a matching evidence scope: ' + s.profileId);", 'if (!u) continue;'],
  ['second capture silently dropped', C, 'if (u.layers.source) { notCompared.push(', 'if (u.layers.source) { void ('],
  ['engine substitutes counted as occurrences', C, ".filter(x => !(l === 'engine' && x.roles.engine === 'substitute'))", ''],
  ['official baseline not checked', C, "if (layer !== 'evidence' && isDrop(base, n))", 'if (false)'],
  ['declaration ignores name', S, '&& f.date === d.date && f.name === d.name);', '&& f.date === d.date);'],
  ['open declarations accepted by the registry', S, 'accepted: reports.every(r => r.accepted),', 'accepted: reports.every(r => r.accepted || r.acceptedWithDeclaredDiscrepancies),'],
  ['declaration source not resolved', S, "check(Object.hasOwn(evidence.sources, d.source.split(':')[1]), 'declared discrepancy cites an unknown evidence source');", ''],
  ['relocated holiday becomes a substitute', S, "[o.relocated ? 'nominal' : 'substitute', o.observed]", "['substitute', o.observed]"],
  ['relocate combined with keepNominal', S, 'o.relocate === true && o.keepNominal !== true', 'o.relocate === true'],
  ['substitute labels on a relocated holiday', S, "check(!((r.observance ?? rs.observance).relocate && r.substitute), 'relocated holiday cannot carry substitute labels');", ''],
  ['one-off dates unordered', R, 'spec.dates.every((d, i) => i === 0 || spec.dates[i - 1] < d)', 'true'],
  ['name variants make an item ambiguous with itself', C, 'for (const x of restA) for (const k of new Set(keyOf(x)))', 'for (const x of restA) for (const k of keyOf(x))'],
  ['corrupt capture pointer skipped', C, "try { meta = JSON.parse(text); } catch { captures.push({ inputKind: kind, profileId: id, meta: null, integrityError: 'corrupt capture pointer JSON' }); continue; }", 'try { meta = JSON.parse(text); } catch { continue; }'],
  ['unreadable capture pointer skipped', C, "        if (absent(error)) continue;\n        captures.push(", "        if (true) continue;\n        captures.push("],
  ['pointer without report hash accepted', C, "typeof meta.reportSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(meta.reportSha256)", 'false'],
  ['derived regional engineRole read as an engine reading', C, "...(layer === 'evidence' ? { engine: e.engineRole } : {})", 'engine: e.engineRole'],
  ['bank rows never compared', C, "basis.includes('bank') ? ['public', 'bank'] : ['public']", "['public']"],
  ['engine part-day not detected', C, "dayPart: /\\b\\d{2}:\\d{2}\\b/.test(h.rule) ? 'part' : 'full'", "dayPart: 'full'"],
  ['stale declaration accepted', S, 'if (index < 0) { staleDeclarations.push(d); continue; }', 'if (index < 0) continue;'],
  ['declaration ignores date', S, 'findingKey[d.finding](f) === d.key && f.date === d.date', 'findingKey[d.finding](f) === d.key'],
  ['declared scope counted as fully accepted', S, 'accepted: blocking === 0 && declared.length === 0,', 'accepted: blocking === 0,'],
  ['legal role ignored', S, '(role || legal) && role !== row.dateRole && legal !== row.dateRole', 'role && role !== row.dateRole'],
  ['diagnostic scopes may be cherry-picked', S, 's.basis === rs.basis && COMPARABLE.includes(s.comparisonPolicy) &&', "s.basis === rs.basis && s.comparisonPolicy === 'reviewed' &&"],
  ['conditional weekday always fires', R, "if (!anchors.length || !spec.weekdays.includes(weekdayOf(anchors[0]))) return [];", 'if (!anchors.length) return [];'],
  ['conditional target not validated', R, 'validateDateSpec(spec.anchor, depth + 1); validateDateSpec(spec.target, depth + 1); return;', 'validateDateSpec(spec.anchor, depth + 1); return;'],
  // H2.7F candidate generation, review and rollback.
  ['F: fingerprint loses the layer pair', K, "pair: [pair.a, pair.b], category, items })", "a: pair.a, b: pair.b, category, ...items })"],
  ['F: fingerprint collision accepted', K, "check(!seen.has(f.fingerprint), `finding fingerprint collision", "check(true, `finding fingerprint collision"],
  ['F: new allocation role not derived', K, "role: event.engineRole ?? (['substitute', 'observed'].includes(event.role) ? 'substitute' : 'nominal'), slot: 1 };", "role: 'nominal', slot: 1 };"],
  ['F: new allocation holiday key without basis', K, "holidayKey: hashed('hk1', ['official', scope.country, scope.path, scope.basis, event.key])", "holidayKey: hashed('hk1', ['official', scope.country, scope.path, event.key])"],
  ['F: corrections digest not rebound', K, "setTop(publication, pEdits, 'correctionsSha256', digest(corrections));", ''],
  ['F: evidence digest not rebound in corrections', K, "setTop(corrections, cEdits, 'officialEvidenceSha256', digest(evidence));", ''],
  ['F: revision not bumped', K, "if (contentChanged) setTop(publication, pEdits, 'revision', evidence.version);", ''],
  ['F: operation may use another scope tuple', K, 'check(scope.path === op.path && scope.year === op.year && scope.basis === op.basis,', 'check(true,'],
  ['F: event may fall in another year', K, "check(typeof e.date === 'string' && e.date.startsWith(scope.year + '-'),", "check(typeof e.date === 'string',"],
  ['F: diagnostic scope accepts operations', K, "check(scope.comparisonPolicy === 'reviewed', `evidence scope ${scope.id} is not reviewed`);", ''],
  ['F: finding falls back to a related scope', K, "if (scopes.length !== 1 || scopes[0].comparisonPolicy !== 'reviewed') return no(", 'if (false) return no('],
  ['F: engine finding treated as authority', K, "if (layers.includes('engine')) return no(", 'if (false) return no('],
  ['F: source addition without reviewer input', K, ": { status: 'needs-input', kind: 'evidence-addition'", ": { status: 'eligible', kind: 'evidence-addition'"],
  ['F: default change allowed', K, 'for (const [k, v] of Object.entries(current)) if (defaults[k] !== v) block(', 'for (const [k, v] of Object.entries(current)) if (false) block('],
  ['F: removed published event allowed', K, "if (!next) { block(scope.id, `published official event ${old.key} (${old.officialId}) would be removed`); continue; }", 'if (!next) continue;'],
  ['F: stale correction allowed', K, 'for (const d of decisions) if (!usedDecisions.has(d.id)) block(', 'for (const d of decisions) if (false) block('],
  ['F: correction ID conflict allowed', K, "if (decisionIds.has(id)) { block(scope.id, `correction ID conflict: ${id}`); continue; }\n          decisionIds.add(id); usedDecisions.add(id);\n          const d =", "decisionIds.add(id); usedDecisions.add(id);\n          const d ="],
  ['F: retention ignores rewritten bindings', K, "for (const field of ['officialId', 'date', 'before', 'correctionId', 'newIdentity'])", "for (const field of ['officialId', 'date', 'correctionId'])"],
  ['F: retention ignores defaults', K, "if ((after.defaultScopes ?? {})[k] !== v) out.push(`default scope ${k} changed`);", ''],
  ['F: binding ignores cross-year dates', K, "if (!e.date.startsWith(plan.year + '-') || (e.before && e.before.date !== e.date))", 'if (false)'],
  ['F: JSON patch not verified', J, 'if (expected !== undefined && !sameJson(JSON.parse(out), expected))', 'if (false)'],
  ['F: confirmation digest not checked', A, "check(typeof confirm === 'string' && sha256(bytes) === confirm,", 'check(true,'],
  ['F: automated reviewer accepted', A, "check(typeof reviewedBy === 'string' && reviewedBy.trim() === reviewedBy && reviewedBy.length >= 2 && !AUTOMATED_REVIEWERS.test(reviewedBy),", 'check(true,'],
  ['F: CI may apply to a real checkout', A, 'if (env.CI || env.GITHUB_ACTIONS) check(', 'if (false) check('],
  ['F: source attestation not required', A, 'if (manifest.evidenceOps.length) check(manifest.citeableSources.includes(attestSource),', 'if (false) check(manifest.citeableSources.includes(attestSource),'],
  ['F: stale base accepted', A, 'for (const k of FILE_KEYS) check(sha256(base[k]) === manifest.base[k],', 'for (const k of FILE_KEYS) check(true,'],
  ['F: tampered after file accepted', A, 'check(sha256(files[k]) === manifest.after[k],', 'check(true,'],
  ['F: regeneration not compared', A, "check(again.manifest.status === 'ready' && sameJson(again.manifest, manifest),", 'check(true,'],
  // Not listed: dropping the byte comparison of regenerated files is equivalent, because the compared
  // manifest already carries the SHA-256 of every after file (first run: survived, as expected).
  ['F: gate failure not rolled back', A, "      const rollback = await restore(root, base, manifest.base);\n      return saveReport({ ...record, status: 'rolled-back', failedGate: r.name", "      const rollback = { byteIdentical: true };\n      return saveReport({ ...record, status: 'rolled-back', failedGate: r.name"],
  ['F: write failure not rolled back', A, "    const rollback = await restore(root, base, manifest.base);\n    return saveReport({ ...record, status: 'rolled-back', failedGate: 'write'", "    const rollback = { byteIdentical: true };\n    return saveReport({ ...record, status: 'rolled-back', failedGate: 'write'"],
  ['F: failing gate ignored', A, '    const r = await runGate(gate);\n    if (!r.ok) {', '    const r = await runGate(gate);\n    if (false) {'],
  ['F: baseline failure ignored', A, "if (!r.ok) return { status: 'not-applied'", "if (false) return { status: 'not-applied'"],
  ['F: rollback overwrites later edits', A, 'for (const k of FILE_KEYS) check(sha256(current[k]) === report.after[k] ||', 'for (const k of FILE_KEYS) check(true ||'],
  ['F: automatic rollback overwrites edits made during the gates', A, '      if (changed.length) return saveReport(', '      if (false) return saveReport('],
  ['F: no record before the first write', A, "  await saveReport({ ...record, status: 'applying', startedAt: new Date().toISOString(), gates: results });\n", ''],
  ['F: interrupted apply cannot be rolled back', A, "check(['applied', 'applying'].includes(report.status)", "check(['applied'].includes(report.status)"],
  ['F: apply over an unfinished apply', A, "check(!['applying', 'applied', 'needs-manual-recovery'].includes(previous),", 'check(true,'],
  ['F: regeneration discards an apply record', A, "check(!existsSync(join(dir, 'apply-report.json')),", 'check(true,'],
  ['F: reason and revision outside the candidate identity', K, 'const seed = digest({ base: baseSha, ops, reason, revision });', 'const seed = digest({ base: baseSha, ops });'],
  ['F: any work directory accepted', 'dataset/intelligence/candidate-cli.mjs', 'return inside(resolve(cache), resolve(work)) && !inside(resolve(work), resolve(dir)) && resolve(work) !== resolve(dir);', 'return true;'],
  ['F: snapshot gate ignores lost UIDs', A, "if (after.get(`${s.id}|${r.id}`) !== r.icsUid) problems.push(", 'if (false) problems.push('],
  ['F: snapshot gate ignores raw changes', A, "if (!isDeepStrictEqual(x.holidays, y.holidays) || !isDeepStrictEqual(x.regionalLedger, y.regionalLedger)) problems.push(", 'if (false) problems.push('],
  ['G: denominator not tied to members', G, "c.denominator.pathYears === c.paths.length * c.years.length", "true"],
  ['G: unsorted or duplicate paths accepted', G, "c.paths.every((p, i) => i === 0 || p > c.paths[i - 1])", "true"],
  ['G: governance difference ignored', G, "check(got.size === slots.length && want.size === got.size && [...want].every(k => got.has(k)), 'cohort and governance audit state path-years differ');", ""],
  ['G: rejected candidate eligible', G, "if (s.candidateStatus === 'rejected') return 'rejected by acquisition review';", ""],
  ['G: third-party reproduction eligible', G, "if (s.authorityStatus === 'third-party-or-hosted-reproduction') return 'third-party or hosted reproduction';", ""],
  ['G: pending candidate counted as approved', G, "if (source.candidateStatus === 'pending') return 'pending';", "if (source.candidateStatus === 'pending') return 'approved';"],
  ['G: profile outside the cohort planned', G, "if (!want.has(pyKey(ctx.scope.path, ctx.scope.year))) continue;", ""],
  ['G: unapproved profile planned', G, "check(ctx.source.status === 'approved-for-acquisition' && ctx.source.review && ctx.source.review.inspectionOnly !== true,", "check(true,"],
  ['G: capture result not matched to the plan', G, "check(meta?.inputKind === 'live-http' && meta.profileId === item.profileId && meta.sourceUrl === item.url, 'capture result does not match the planned attempt');", ""],
  ['G: tampered receipt trusted', G, "return sha256(bytes) === id ? JSON.parse(bytes.toString('utf8')) : null;", "return JSON.parse(bytes.toString('utf8'));"],
  ['G: projection accepted as HTTP', G, "check(a.inputKind === 'live-http', 'ledger attempt is not a live HTTP acquisition: ' + a.profileId);", ""],
  ['G: acquired without a parsed body', G, "check(body && a.parsed === true && record(a.counts)", "check(record(a.counts)"],
  ['G: attempt outside the plan accepted', G, "check(p && ['sourceRef', 'scopeRef', 'path', 'year', 'basis', 'format', 'url'].every(k => a[k] === p[k]), 'ledger attempt outside the plan: ' + a.profileId);", ""],
  ['G: failed attempt may claim an early body', G, "if (a.bodyAcquired === true) check(body && ['parse-compare', 'report-archive', 'pointer-write'].includes(a.stage)", "if (a.bodyAcquired === true) check(true"],
  ['G: missing attempts dropped from the denominator', G, "plannedNotAttempted: ledger ? count(plannedSources, s => !attemptsOfSource(s).some(Boolean)) : plannedSources.length,", "plannedNotAttempted: 0,"],
  ['G: missing ledger reported as zero acquired', G, "acquired: ledger ? acquired.length : unknown('no acquisition ledger'),", "acquired: acquired.length,"],
  ['G: unaccepted rule set counted as validated', G, "const ruleValidated = reviewed.filter(s => accepted.get(s.ref)?.accepted === true);", "const ruleValidated = reviewed;"],
  ['G: findings outside the cohort counted', G, "const findings = listFindings(comparison, evidence).filter(f => inCohort.has(pyKey(f.unit.path, f.unit.year)));", "const findings = listFindings(comparison, evidence);"],
  ['G: declared discrepancies not counted as reviewed', G, "const reviewedDecisions = [...distinct.values()].filter(f => Array.isArray(f.entry?.declaredDiscrepancy) && f.entry.declaredDiscrepancy.length);", "const reviewedDecisions = [];"],
  ['G: exceptions merged across layer pairs', G, "const distinct = new Map(findings.map(f => [f.fingerprint + '|' + f.a + '~' + f.b, f]));", "const distinct = new Map(findings.map(f => [f.fingerprint, f]));"],
  ['G: ledger cohort version not checked', G, "check(l.cohort?.id === c.id && l.cohort?.version === c.version, 'ledger belongs to another cohort version');", ""]
];

async function run() {
  const results = [];
  // Control: the unmodified copy must pass, otherwise every kill is vacuous.
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
  const selected = only ? MUTATIONS.filter(([label]) => label.startsWith(only)) : MUTATIONS;
  const suites = (only?.startsWith('G: ') ? ['verify-cohort.mjs'] : ['verify-semantics.mjs', 'verify-comparison.mjs', 'verify-candidates.mjs', 'verify-cohort.mjs']).map(f => 'dataset/intelligence/' + f);
  for (const [label, file, from, to] of [['control (no mutation)', C, '', ''], ...selected]) {
    const dir = await mkdtemp(join(tmpdir(), 'h27d-mutation-'));
    try {
      for (const d of ['dataset', 'shared', 'worker', 'src', '.github']) await cp(join(root, d), join(dir, d), { recursive: true });
      await cp(join(root, 'package.json'), join(dir, 'package.json'));
      await symlink(join(root, 'node_modules'), join(dir, 'node_modules'));
      const text = await readFile(join(dir, file), 'utf8');
      if (from && text.split(from).length !== 2) { results.push({ label, status: 'not-applied' }); continue; }
      if (from) await writeFile(join(dir, file), text.replace(from, to));
      // G mutations only touch cohort.mjs, which only verify-cohort.mjs imports.
      const tests = spawnSync(process.execPath, ['--test', ...suites], { cwd: dir, encoding: 'utf8' });
      const gate = spawnSync(process.execPath, ['dataset/intelligence/run.mjs', 'rules'], { cwd: dir, encoding: 'utf8' });
      results.push({ label, status: tests.status !== 0 || gate.status !== 0 ? 'killed' : 'survived', testsFailed: tests.status !== 0, rulesGateFailed: gate.status !== 0 });
      // Control first: stop at once if the unmodified copy does not pass.
      if (!from && results[0].status !== 'survived') throw new Error('control copy fails without a mutation; results would be vacuous\n' + tests.stdout.split('\n').filter(l => /^not ok|error/.test(l)).slice(0, 10).join('\n'));
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  const control = results.shift();
  if (control.status !== 'survived') throw new Error('control copy fails without a mutation; results would be vacuous');
  const count = s => results.filter(r => r.status === s).length;
  console.log(JSON.stringify({ control: 'passed', mutations: results.length, killed: count('killed'), survived: count('survived'), notApplied: count('not-applied'), results }, null, 2));
  if (count('survived') || count('not-applied')) process.exitCode = 1;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await run();
