// H2.7D mutation self-check (developer tool, not a CI gate). Each mutation is
// applied to a temporary copy of dataset/ and shared/; the H2.7C/H2.7D suites
// and the `rules` gate must then fail. A surviving mutation means a check
// that no test can observe. The repository itself is never modified.
//   node dataset/intelligence/mutation-check.mjs
import { cp, mkdtemp, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const C = 'dataset/intelligence/comparison.mjs', S = 'dataset/intelligence/semantics.mjs', R = 'dataset/intelligence/calendar-rules.mjs';
export const MUTATIONS = [
  ['key conflict ignored', C, 'if (x.key && y.key && x.key !== y.key)', 'if (false)'],
  ['role conflict ignored', C, 'if (roleConflict(x.roles, y.roles))', 'if (false)'],
  ['shared role fields not compared', C, 'if (shared.length) return shared.some(k => p[k] !== q[k]);', ''],
  ['official ID not compared', C, "for (const field of ['officialId', 'eventId'])", "for (const field of ['eventId'])"],
  ['event ID not compared', C, "for (const field of ['officialId', 'eventId'])", "for (const field of ['officialId'])"],
  ['legacy UID not compared', C, 'a.identity.icsUid !== b.identity.icsUid) out.push', 'false) out.push'],
  ['engine binding not checked', C, "if (pub.layer === 'publication' && other.layer === 'engine' && pub.binding", 'if (false'],
  ['opaque UIDs compared as strings', C, "typeof uid === 'string' && !uid.startsWith('ev1-')", "typeof uid === 'string'"],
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
  ['authority always reviewed', C, "  return unit.meta.evidence ? 'reviewed-scope-without-official-layer-in-pair' : 'no-official-evidence-for-path-year';", "  return 'reviewed-official-evidence';"],
  ['findings marked as agreement', C, "disposition: findings ? 'pending-review' : 'agrees'", "disposition: 'agrees'"],
  ['declared discrepancies not annotated', C, 'if (!unit.declarations?.length) return;', 'return;'],
  ['bound engine name used against every layer', C, "const namesOf = (x, other) => other === 'engine' ? [...x.names, ...(x.engineNames ?? [])] : x.names;", 'const namesOf = x => [...x.names, ...(x.engineNames ?? [])];'],
  ['bank rows never compared', C, "basis.includes('bank') ? ['public', 'bank'] : ['public']", "['public']"],
  ['engine part-day not detected', C, "dayPart: /\\b\\d{2}:\\d{2}\\b/.test(h.rule) ? 'part' : 'full'", "dayPart: 'full'"],
  ['stale declaration accepted', S, 'if (index < 0) { staleDeclarations.push(d); continue; }', 'if (index < 0) continue;'],
  ['declaration ignores date', S, 'findingKey[d.finding](f) === d.key && f.date === d.date', 'findingKey[d.finding](f) === d.key'],
  ['declared scope counted as fully accepted', S, 'accepted: blocking === 0 && declared.length === 0,', 'accepted: blocking === 0,'],
  ['legal role ignored', S, '(role || legal) && role !== row.dateRole && legal !== row.dateRole', 'role && role !== row.dateRole'],
  ['diagnostic scopes may be cherry-picked', S, 's.basis === rs.basis && COMPARABLE.includes(s.comparisonPolicy) &&', "s.basis === rs.basis && s.comparisonPolicy === 'reviewed' &&"],
  ['conditional weekday always fires', R, "if (!anchors.length || !spec.weekdays.includes(weekdayOf(anchors[0]))) return [];", 'if (!anchors.length) return [];'],
  ['conditional target not validated', R, 'validateDateSpec(spec.anchor, depth + 1); validateDateSpec(spec.target, depth + 1); return;', 'validateDateSpec(spec.anchor, depth + 1); return;']
];

async function run() {
  const results = [];
  // Control: the unmodified copy must pass, otherwise every kill is vacuous.
  for (const [label, file, from, to] of [['control (no mutation)', C, '', ''], ...MUTATIONS]) {
    const dir = await mkdtemp(join(tmpdir(), 'h27d-mutation-'));
    try {
      for (const d of ['dataset', 'shared']) await cp(join(root, d), join(dir, d), { recursive: true });
      await cp(join(root, 'package.json'), join(dir, 'package.json'));
      await symlink(join(root, 'node_modules'), join(dir, 'node_modules'));
      const text = await readFile(join(dir, file), 'utf8');
      if (from && text.split(from).length !== 2) { results.push({ label, status: 'not-applied' }); continue; }
      if (from) await writeFile(join(dir, file), text.replace(from, to));
      const tests = spawnSync(process.execPath, ['--test', 'dataset/intelligence/verify-semantics.mjs', 'dataset/intelligence/verify-comparison.mjs'], { cwd: dir, encoding: 'utf8' });
      const gate = spawnSync(process.execPath, ['dataset/intelligence/run.mjs', 'rules'], { cwd: dir, encoding: 'utf8' });
      results.push({ label, status: tests.status !== 0 || gate.status !== 0 ? 'killed' : 'survived', testsFailed: tests.status !== 0, rulesGateFailed: gate.status !== 0 });
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  const control = results.shift();
  if (control.status !== 'survived') throw new Error('control copy fails without a mutation; results would be vacuous');
  const count = s => results.filter(r => r.status === s).length;
  console.log(JSON.stringify({ control: 'passed', mutations: results.length, killed: count('killed'), survived: count('survived'), notApplied: count('not-applied'), results }, null, 2));
  if (count('survived') || count('not-applied')) process.exitCode = 1;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await run();
