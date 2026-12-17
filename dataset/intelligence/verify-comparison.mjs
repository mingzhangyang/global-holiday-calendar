// H2.7D two-way layer comparison, expanded rule coverage and anomaly
// detection. Offline, deterministic, run in two extreme host timezones by CI.
// Most tests are negative: each injects one kind of error into one layer and
// requires the comparison to report it in the right pair and category.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { evaluateDateSpec, validateDateSpec } from './calendar-rules.mjs';
import { validateRuleSet, evaluateRuleSet, compareClaims, acceptRuleRegistry, ruleSetDigest, legalRoleClass } from './semantics.mjs';
import { compareLayers, compareAll, volumeAnomalies, sourceAnomalies, readCapture, roleConflict, engineItems, COMPARISON_SCHEMA, FINDINGS } from './comparison.mjs';

const config = name => JSON.parse(readFileSync(new URL('../config/' + name + '.json', import.meta.url), 'utf8'));
const rules = config('holiday-rules'), evidence = config('official-evidence'), publication = config('official-publication');
const regional = config('regional-official-evidence'), sources = config('intelligence-sources');
const inputs = () => ({ evidence: structuredClone(evidence), regional: structuredClone(regional), publication: structuredClone(publication), rules: structuredClone(rules), candidates: structuredClone(sources.candidates) });
const AS_OF = '2026-12-17';
const set = id => structuredClone(rules.ruleSets.find(r => r.id === id));
const scope = id => evidence.scopes.find(s => s.id === id);
const resign = rs => { rs.review.rulesSha256 = ruleSetDigest(rs); return rs; };
const it = (layer, date, name, extra = {}) => ({ layer, key: null, date, names: [name], roles: {}, dayPart: 'full', identity: {}, binding: null, ref: null, ...extra });
const cmp = (A, B, extra = {}) => compareLayers(A, B, { a: A[0]?.layer ?? 'a', b: B[0]?.layer ?? 'b', ...extra });
const unitOf = (report, path, year, basis) => report.units.find(u => u.path === path && u.year === year && u.basis === basis);
const pairOf = (unit, a, b) => unit.pairs.find(p => p.a === a && p.b === b);
const baseline = compareAll(inputs(), { asOf: AS_OF });

// ---- Pairwise categories ---------------------------------------------------------
test('missing and extra are reported in both directions, never merged', () => {
  const A = [it('rules', '2026-01-01', 'New Year'), it('rules', '2026-05-01', 'May Day')];
  const B = [it('evidence', '2026-01-01', 'New Year'), it('evidence', '2026-08-01', 'August Day')];
  const r = cmp(A, B);
  assert.deepEqual(r.onlyInA.map(x => x.name), ['May Day']);
  assert.deepEqual(r.onlyInB.map(x => x.name), ['August Day']);
  assert.equal(r.counts.matched, 1);
  // Swapping the layers swaps the directions exactly.
  const s = cmp(B, A);
  assert.deepEqual([s.onlyInA.map(x => x.name), s.onlyInB.map(x => x.name)], [['August Day'], ['May Day']]);
  // Same date alone never matches: different names on the only date are a name conflict, not a match.
  const n = cmp([it('rules', '2026-03-01', 'Alpha')], [it('evidence', '2026-03-01', 'Beta')]);
  assert.deepEqual([n.counts.matched, n.name.length, n.onlyInA.length, n.onlyInB.length], [0, 1, 0, 0]);
});

test('name, date and key conflicts are classified and paired uniquely', () => {
  const key = cmp([it('rules', '2026-04-25', 'Anzac Day', { key: 'anzac' })], [it('evidence', '2026-04-25', 'Anzac Day', { key: 'anzac-day' })]);
  assert.deepEqual([key.counts.matched, key.key.length], [1, 1]);
  const date = cmp([it('rules', '2026-12-28', 'Boxing Day', { key: 'boxing' })], [it('evidence', '2026-12-26', 'Boxing Day', { key: 'boxing' })]);
  assert.deepEqual([date.date.length, date.date[0].dateDiffers, date.date[0].nameDiffers], [1, true, false]);
  // Same key, same date, different names: a renamed occurrence.
  const renamed = cmp([it('rules', '2026-02-16', "Presidents' Day", { key: 'washington' })], [it('evidence', '2026-02-16', "Washington's Birthday", { key: 'washington' })]);
  assert.deepEqual([renamed.name.length, renamed.name[0].nameDiffers], [1, true]);
  // Without keys a name match on another date is a date conflict.
  const moved = cmp([it('engine', '2027-04-26', 'Anzac Day')], [it('evidence', '2027-04-25', 'Anzac Day')]);
  assert.equal(moved.date.length, 1);
  // Two candidates on one date cannot be paired: both stay unexplained.
  const two = cmp([it('rules', '2026-03-01', 'A'), it('rules', '2026-03-01', 'B')], [it('evidence', '2026-03-01', 'C')]);
  assert.deepEqual([two.name.length, two.onlyInA.length, two.onlyInB.length], [0, 2, 1]);
  // Duplicate name edges are ambiguous, never a match.
  const dup = cmp([it('rules', '2026-03-01', 'Same')], [it('evidence', '2026-03-01', 'Same'), it('evidence', '2026-03-01', 'Same', { key: 'x' })]);
  assert.deepEqual([dup.counts.matched, dup.ambiguous.length], [0, 1]);
});

test('role conflicts compare shared role fields, and otherwise need one agreeing reading', () => {
  assert.equal(roleConflict({ engine: 'nominal' }, { engine: 'substitute', legal: 'substitute' }), true);
  assert.equal(roleConflict({ engine: 'nominal', legal: 'substitute' }, { engine: 'substitute', legal: 'substitute' }), true);
  assert.equal(roleConflict({ claim: 'substitute' }, { engine: 'nominal', legal: 'substitute' }), false);
  assert.equal(roleConflict({ claim: 'nominal' }, { engine: 'substitute', legal: 'substitute' }), true);
  assert.equal(roleConflict({}, { engine: 'substitute' }), false);
  const r = cmp([it('engine', '2027-12-28', 'Boxing Day', { roles: { engine: 'nominal' } })], [it('evidence', '2027-12-28', 'Boxing Day', { roles: { engine: 'substitute', legal: 'substitute' } })]);
  assert.equal(r.role.length, 1);
  assert.equal(legalRoleClass('observed'), 'substitute');
  assert.equal(legalRoleClass('additional'), null);
});

test('identity conflicts: official ID, event ID, legacy UID and the bound engine event', () => {
  const id = (identity, extra = {}) => ({ identity, ...extra });
  const off = cmp([it('evidence', '2026-01-01', 'X', id({ officialId: 'of1-a' }))], [it('publication', '2026-01-01', 'X', id({ officialId: 'of1-b' }))]);
  assert.deepEqual(off.identity[0].fields.map(f => f.field), ['officialId']);
  const uid = cmp([it('engine', '2026-01-01', 'X', id({ icsUid: '20260101-X-AU@g' }))], [it('publication', '2026-01-01', 'X', id({ icsUid: '20260101-Y-AU@g' }))]);
  assert.deepEqual(uid.identity[0].fields.map(f => f.field), ['icsUid']);
  // Opaque ev1 UIDs are not compared as strings, only through the bound engine event.
  const opaque = cmp([it('engine', '2026-01-01', 'X', id({ icsUid: '20260101-X-AU@g' }))], [it('publication', '2026-01-01', 'X', id({ icsUid: 'ev1-abc@g' }, { binding: { date: '2026-01-01', name: 'X' } }))]);
  assert.equal(opaque.identity.length, 0);
  const bound = cmp([it('engine', '2026-01-01', 'X')], [it('publication', '2026-01-01', 'X', { binding: { date: '2026-01-01', name: 'Other' } })]);
  assert.deepEqual(bound.identity[0].fields.map(f => f.field), ['engineBinding']);
  const ev = cmp([it('publication', '2026-01-01', 'X', id({ eventId: 'ev1-a' }))], [it('publication', '2026-01-01', 'X', id({ eventId: 'ev1-b' }))]);
  assert.deepEqual(ev.identity[0].fields.map(f => f.field), ['eventId']);
});

test('scope conflicts are reported only when the item exists in a related scope', () => {
  const found = cmp([it('rules', '2026-07-03', 'Independence Day')], [], { a: 'rules', b: 'evidence', elsewhereInB: () => [{ path: 'US/NH', basis: 'regional-state-employee' }] });
  assert.deepEqual([found.scope.length, found.onlyInA.length, found.scope[0].side], [1, 0, 'rules']);
  const plain = cmp([it('rules', '2026-07-03', 'Independence Day')], [], { a: 'rules', b: 'evidence' });
  assert.deepEqual([plain.scope.length, plain.onlyInA.length], [0, 1]);
  // Real data: NH statutory Independence Day observed on Friday exists in the NH employee scope.
  const nh = pairOf(unitOf(baseline, 'US/NH', 2026, 'regional-statutory'), 'engine', 'evidence');
  assert.ok(nh.scope.some(f => f.item.date === '2026-07-03' && f.foundIn.some(x => x.path === 'US/NH' && x.basis === 'regional-state-employee')));
  // Unrelated sibling jurisdictions are never a scope explanation.
  assert.ok(baseline.units.every(u => u.pairs.every(p => p.scope.every(f => f.foundIn.every(x => x.path === u.path || x.path.startsWith(u.path + '/') || u.path.startsWith(x.path + '/'))))));
});

test('part-day items are exceptions, never matches or misses', () => {
  const r = cmp([it('rules', '2027-12-24', 'Christmas Eve', { dayPart: 'part' })], [it('engine', '2027-12-24', 'Christmas Eve', { dayPart: 'part' })]);
  assert.deepEqual([r.counts.matched, r.onlyInA.length, r.onlyInB.length, r.exceptions.length], [0, 0, 0, 2]);
  const qld = pairOf(unitOf(baseline, 'AU/QLD', 2027, 'regional-statutory'), 'engine', 'rules');
  assert.deepEqual(qld.exceptions.map(x => [x.layer, x.date]), [['engine', '2027-12-24'], ['rules', '2027-12-24']]);
});

// ---- Injected errors in real layers ---------------------------------------------
const mutated = (fn, opts = {}) => { const i = inputs(); fn(i); return compareAll(i, { asOf: AS_OF, ...opts }); };
const delta = (report, path, year, basis, a, b, kind) => pairOf(unitOf(report, path, year, basis), a, b)[kind].length -
  pairOf(unitOf(baseline, path, year, basis), a, b)[kind].length;

test('an error injected into the publication is caught against evidence and rules', () => {
  const pub = (id, key) => (i => i.publication.scopes.find(s => s.id === id).events.find(e => e.key === key));
  const date = mutated(i => { pub('us-2026-federal-observed', 'labor')(i).date = '2026-09-08'; });
  assert.equal(delta(date, 'US', 2026, 'federal-observed', 'evidence', 'publication', 'date'), 1);
  assert.equal(delta(date, 'US', 2026, 'federal-observed', 'rules', 'publication', 'date'), 1);
  const name = mutated(i => { pub('de-2026-national-statutory', 'unity')(i).name = 'Unity'; });
  assert.equal(delta(name, 'DE', 2026, 'national-statutory', 'evidence', 'publication', 'name'), 1);
  const key = mutated(i => { pub('fr-2027-national-statutory', 'christmas')(i).key = 'noel'; });
  assert.equal(delta(key, 'FR', 2027, 'national-statutory', 'evidence', 'publication', 'key'), 1);
  assert.equal(delta(key, 'FR', 2027, 'national-statutory', 'rules', 'publication', 'key'), 1);
  const official = mutated(i => { pub('jp-2026-national-statutory', 'new-year')(i).officialId = 'of1-' + '0'.repeat(64); });
  assert.equal(delta(official, 'JP', 2026, 'national-statutory', 'evidence', 'publication', 'identity'), 1);
  const uid = mutated(i => { const e = i.publication.scopes.find(s => s.id === 'au-2026-regional-statutory-act').events.find(e => e.key === 'australia'); e.before.icsUid = '20260126-Invasion%20Day-AU@global-holiday-calendar'; });
  assert.equal(delta(uid, 'AU/ACT', 2026, 'regional-statutory', 'engine', 'publication', 'identity'), 1);
  const binding = mutated(i => { pub('gb-2026-regional-bank-eng', 'early-may')(i).before.name = 'Spring holiday'; });
  assert.equal(delta(binding, 'GB/ENG', 2026, 'regional-bank', 'engine', 'publication', 'identity'), 1);
  const removed = mutated(i => { const s = i.publication.scopes.find(s => s.id === 'cn-2026-national-statutory'); assert.ok(s.events.some(e => e.key === 'national-1')); s.events = s.events.filter(e => e.key !== 'national-1'); });
  assert.equal(delta(removed, 'CN', 2026, 'national-statutory', 'evidence', 'publication', 'onlyInA'), 1);
  assert.equal(delta(removed, 'CN', 2026, 'national-statutory', 'rules', 'publication', 'onlyInA'), 1);
  const role = mutated(i => { const e = pub('gb-2027-regional-bank-eng', 'christmas')(i); assert.equal(e.role, 'substitute'); e.role = 'nominal'; e.before.role = 'nominal'; });
  assert.equal(delta(role, 'GB/ENG', 2027, 'regional-bank', 'evidence', 'publication', 'role'), 1);
});

test('an error injected into evidence or rules is caught against the other layers', () => {
  const extra = mutated(i => { i.evidence.scopes.find(s => s.id === 'de-2027-national-statutory').events.push({ key: 'invented', date: '2027-08-08', name: 'Invented Day', aliases: ['Invented Day'], role: 'nominal' }); });
  for (const other of ['engine', 'rules']) {
    const [a, b] = other === 'engine' ? ['engine', 'evidence'] : ['evidence', 'rules'];
    assert.equal(delta(extra, 'DE', 2027, 'national-statutory', a, b, a === 'evidence' ? 'onlyInA' : 'onlyInB'), 1, other);
  }
  assert.equal(delta(extra, 'DE', 2027, 'national-statutory', 'evidence', 'publication', 'onlyInA'), 1);
  // A moved rule date in a reviewed year conflicts with evidence, publication and engine at once.
  const moved = mutated(i => { const rs = i.rules.ruleSets.find(r => r.id === 'au-nsw-statutory'); rs.rules.find(r => r.key === 'labour').date.n = 2; resign(rs); });
  for (const [a, b] of [['evidence', 'rules'], ['rules', 'publication'], ['engine', 'rules']]) assert.equal(delta(moved, 'AU/NSW', 2026, 'regional-statutory', a, b, 'date'), 1, a + b);
  // A rule edit is a different review: in an unreviewed year it surfaces only against the engine, as pending review.
  const unit = unitOf(moved, 'AU/NSW', 2029, 'regional-statutory'), p = pairOf(unit, 'engine', 'rules');
  assert.deepEqual([unit.layers.join('+'), p.date.length, p.authority, p.disposition], ['engine+rules', 1, 'no-official-evidence-for-path-year', 'pending-review']);
});

test('the source layer reproduces the known Maryland naming difference', () => {
  const md = unitOf(baseline, 'US/MD', 2026, 'regional-state-employee');
  assert.ok(!md.layers.includes('source'), 'source layer needs a capture');
  // Build a capture of the reviewed scope from the evidence itself, then rename one row.
  const report = { scopeRef: 'official-evidence:us-2026-md-state-employee', snapshotSha256: 'f'.repeat(64),
    matched: scope('us-2026-md-state-employee').events.map((e, n) => ({ row: { date: e.date, sourceName: n === 0 ? 'Year Start' : e.name, kind: 'full-day-claim', locator: 'line:' + n } })), extra: [], ambiguous: [], exceptions: [] };
  const bytes = Buffer.from(JSON.stringify(report));
  const meta = { schema: 'holiday-intelligence-capture-v1', inputKind: 'source-projection', profileId: 'md-2026-employee', sha256: 'f'.repeat(64), reportSha256: createHash('sha256').update(bytes).digest('hex'), checkedAt: '2026-12-16T00:00:00Z', changed: false, drift: { status: 'no-detected-drift', flags: [] } };
  const capture = readCapture({ meta, reportBytes: bytes }, evidence);
  const r = compareAll(inputs(), { asOf: AS_OF, captures: [capture] });
  const p = pairOf(unitOf(r, 'US/MD', 2026, 'regional-state-employee'), 'source', 'evidence');
  assert.deepEqual(p.name.map(f => [f.a.name, f.b.name]), [['Year Start', "New Year's Day"]]);
  // A tampered archived report is an integrity finding, never a silent layer.
  const bad = readCapture({ meta, reportBytes: Buffer.from('{}') }, evidence);
  assert.match(bad.integrityError, /SHA-256/);
  assert.ok(compareAll(inputs(), { asOf: AS_OF, captures: [bad] }).sources.some(s => s.kind === 'capture-integrity-failure'));
});

// ---- Real findings on the committed data ----------------------------------------------
test('committed layers: real cross-layer disagreements are reported and none is resolved', () => {
  assert.equal(baseline.schema, COMPARISON_SCHEMA);
  assert.equal(baseline.automaticVerdict, 'none');
  // Evidence and publication agree everywhere, as the publication audit requires.
  assert.ok(baseline.units.every(u => !pairOf(u, 'evidence', 'publication')?.findings));
  // ACT 2027 Anzac: rule and evidence disagree; the declared discrepancy is annotated, not hidden.
  const act = pairOf(unitOf(baseline, 'AU/ACT', 2027, 'regional-statutory'), 'evidence', 'rules');
  assert.deepEqual(act.date.map(f => f.a.key), ['anzac', 'anzac-add']);
  assert.ok(act.date.every(f => f.declaredDiscrepancy?.length));
  assert.equal(act.disposition, 'pending-review');
  // Queensland 2027 Anzac and Tasmania 2027 Boxing Day: the two evidence registries record different engine roles.
  for (const [path, date] of [['AU/QLD', '2027-04-26'], ['AU/TAS', '2027-12-28']]) {
    const p = pairOf(unitOf(baseline, path, 2027, 'regional-statutory'), 'evidence', 'regional-evidence');
    assert.deepEqual(p.role.map(f => [f.date, f.a.roles.engine, f.b.roles.engine]), [[date, 'nominal', 'substitute']]);
  }
  // Tasmania: Easter Sunday is statutory from 9 October 2026 but absent from the engine.
  const tas = pairOf(unitOf(baseline, 'AU/TAS', 2027, 'regional-statutory'), 'engine', 'evidence');
  assert.deepEqual(tas.onlyInB.map(x => x.name), ['Easter Sunday']);
  assert.ok(!pairOf(unitOf(baseline, 'AU/TAS', 2026, 'regional-statutory'), 'regional-evidence', 'rules').findings, 'effective interval honoured in 2026');
  // Rules agree with every bound evidence scope except the declared one.
  assert.deepEqual(baseline.units.filter(u => pairOf(u, 'evidence', 'rules')?.findings).map(u => u.path + ' ' + u.year), ['AU/ACT 2027']);
  // Deterministic.
  assert.deepEqual(compareAll(inputs(), { asOf: AS_OF }), baseline);
});

test('comparison is diagnostic: no score, no verdict, no mutation of its inputs', () => {
  const i = inputs(), before = structuredClone(i);
  const r = compareAll(i, { asOf: AS_OF });
  assert.deepEqual(i, before);
  const keys = new Set(); JSON.stringify(r, (k, v) => { keys.add(k); return v; });
  for (const k of keys) assert.doesNotMatch(k, /score|confidence|probability|winner|correct/i, k);
  for (const u of r.units) for (const p of u.pairs) assert.equal(p.disposition, p.findings ? 'pending-review' : 'agrees');
  for (const x of [...r.volume, ...r.sources, ...r.unevaluable]) assert.equal(x.disposition, 'pending-review');
  // Rules against the engine in a year without official evidence are never more than pending review.
  const noEvidence = r.units.filter(u => !u.meta.evidence && !u.meta['regional-evidence']).flatMap(u => u.pairs);
  assert.ok(noEvidence.length > 50 && noEvidence.every(p => p.authority === 'no-official-evidence-for-path-year'));
  // Intelligence never reaches the build or the Worker.
  for (const file of ['../build.mjs', '../../worker/index.js']) {
    let text = ''; try { text = readFileSync(new URL(file, import.meta.url), 'utf8'); } catch { continue; }
    assert.doesNotMatch(text, /intelligence/);
  }
});

// ---- Volume and source anomalies ----------------------------------------------------
test('sudden volume loss is flagged year over year and against a previous version', () => {
  const r = (year, n, layer = 'engine') => ({ path: 'XX', basis: 'b', year, counts: { [layer]: n } });
  assert.deepEqual(volumeAnomalies([r(2026, 12), r(2027, 11)]), []);
  assert.deepEqual(volumeAnomalies([r(2026, 12), r(2027, 9)]).map(x => [x.kind, x.previous, x.current]), [['year-over-year-drop', 12, 9]]);
  assert.equal(volumeAnomalies([r(2026, 30), r(2027, 25)]).length, 1, 'five rows is a drop even under 20%');
  assert.deepEqual(volumeAnomalies([r(2026, 12), r(2028, 2)]), [], 'non-consecutive years are not compared');
  assert.deepEqual(volumeAnomalies([r(2026, 9), r(2027, 14)]), [], 'growth is not loss');
  const previous = { schema: COMPARISON_SCHEMA, units: [r(2026, 12), { path: 'XX', basis: 'b', year: 2027, counts: { publication: 8 } }] };
  const flagged = volumeAnomalies([r(2026, 9)], previous);
  assert.deepEqual(flagged.map(x => x.kind).sort(), ['drop-since-previous-version', 'layer-removed-since-previous-version']);
  assert.throws(() => volumeAnomalies([], { schema: 'other', units: [] }), /schema/);
  // Real data: a published scope losing most of its events is reported against the previous report.
  const now = mutated(i => { const s = i.publication.scopes.find(s => s.id === 'jp-2026-national-statutory'); s.events = s.events.slice(0, 5); }, { previous: baseline });
  assert.ok(now.volume.some(v => v.kind === 'drop-since-previous-version' && v.layer === 'publication' && v.path === 'JP' && v.current === 5));
  assert.ok(now.volume.some(v => v.kind === 'drop-since-previous-version' && v.layer === 'evidence') === false);
});

test('stale or changed sources and evidence drift are reported, not swallowed', () => {
  const i = inputs();
  assert.deepEqual(sourceAnomalies(i, { asOf: AS_OF }), []);
  const late = sourceAnomalies(i, { asOf: '2028-06-01' });
  for (const subject of ['official-evidence-source', 'regional-evidence-source', 'acquisition-review', 'rule-set-review'])
    assert.ok(late.some(x => x.kind === 'stale-review' && x.subject === subject), subject);
  assert.ok(sourceAnomalies(i, { asOf: '2025-01-01' }).some(x => x.kind === 'review-date-in-future'));
  const drifted = structuredClone(i); drifted.evidence.scopes[0].events[0].name = 'Changed';
  assert.deepEqual(sourceAnomalies(drifted, { asOf: AS_OF }).map(x => x.kind), ['evidence-changed-since-publication']);
  const meta = { schema: 'holiday-intelligence-capture-v1', checkedAt: '2026-12-16T10:00:00.000Z', changed: false, sourceChanged: false, configChanged: false, drift: { status: 'no-detected-drift', flags: [] } };
  const capture = m => ({ inputKind: 'live-http', profileId: 'gb-2026-eng-bank', meta: { ...meta, ...m } });
  const kinds = m => sourceAnomalies({ ...i, captures: [capture(m)] }, { asOf: AS_OF }).map(x => x.kind);
  assert.deepEqual(kinds({}), []);
  assert.deepEqual(kinds({ changed: true, sha256: 'a'.repeat(64), etag: '"v2"' }), ['content-changed']);
  assert.deepEqual(kinds({ sourceChanged: true }), ['source-url-changed']);
  assert.deepEqual(kinds({ configChanged: true }), ['configuration-changed']);
  assert.deepEqual(kinds({ drift: { status: 'review-required', flags: ['row-count-drop'] } }), ['acquisition-drift']);
  assert.deepEqual(kinds({ checkedAt: '2025-01-01T00:00:00Z' }), ['stale-capture']);
  assert.deepEqual(kinds({ checkedAt: null }), ['missing-capture-time']);
  assert.throws(() => sourceAnomalies(i, { asOf: '2026-13-01' }), /policy/);
});

// ---- Expanded rule coverage ---------------------------------------------------------
test('conditional-weekday rules exist only when the anchor falls on a listed weekday', () => {
  const spec = { kind: 'conditional-weekday', anchor: { kind: 'fixed', month: 4, day: 25 }, weekdays: ['saturday', 'sunday'],
    target: { kind: 'weekday-relative', anchor: { kind: 'fixed', month: 4, day: 25 }, weekday: 'monday', direction: 'after' } };
  validateDateSpec(spec);
  assert.deepEqual(evaluateDateSpec(spec, 2026), ['2026-04-27']); // Saturday
  assert.deepEqual(evaluateDateSpec(spec, 2027), ['2027-04-26']); // Sunday
  assert.deepEqual(evaluateDateSpec(spec, 2028), []); // Tuesday
  for (const bad of [{ ...spec, weekdays: [] }, { ...spec, weekdays: ['someday'] }, { ...spec, weekdays: ['monday', 'monday'] }, { ...spec, extra: 1 },
    { ...spec, weekdays: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] }])
    assert.throws(() => validateDateSpec(bad), /conditional-weekday/);
  // Nesting counts towards the depth limit.
  assert.throws(() => validateDateSpec({ ...spec, target: { kind: 'relative', anchor: { kind: 'relative', anchor: { kind: 'relative', anchor: { kind: 'fixed', month: 1, day: 1 }, offset: 1 }, offset: 1 }, offset: 1 } }), /nested/);
});

test('new rule sets: wrong transcriptions of the expanded regions fail acceptance', () => {
  const fails = (id, scopeId, edit, field) => {
    const rs = set(id); edit(rs); resign(rs);
    const r = compareClaims(rs, evaluateRuleSet(rs, scope(scopeId).year), scope(scopeId), publication);
    assert.equal(r.accepted || r.acceptedWithDeclaredDiscrepancies, false, id);
    if (field) assert.ok(r.counts[field] > 0, id + ' ' + field);
  };
  // NSW: an Anzac additional day that also fires on weekdays, or never fires.
  fails('au-nsw-statutory', 'au-2026-regional-statutory-nsw', rs => { rs.rules.find(r => r.key === 'anzac-add').date.weekdays = ['sunday']; }, 'missing');
  // QLD: keeping the nominal Sunday Anzac Day adds a row the statewide list lacks.
  fails('au-qld-statutory', 'au-2027-regional-expansion-qld', rs => { rs.rules.find(r => r.key === 'anzac').observance.keepNominal = true; }, 'extra');
  // QLD Christmas Eve as a full day.
  fails('au-qld-statutory', 'au-2027-regional-expansion-qld', rs => { delete rs.rules.find(r => r.key === 'christmas-eve').dayPart; }, 'extra');
  // TAS: Easter Sunday without its effective date would also appear in 2026 (checked against the diagnostic register below);
  // Boxing Day that keeps its nominal Sunday is not the Tasmanian rule.
  fails('au-tas-statutory', 'au-2027-regional-expansion-tas', rs => { rs.rules.find(r => r.key === 'boxing').observance = { shift: 'next-free-day', triggers: ['saturday', 'sunday'], skip: ['saturday', 'sunday'], keepNominal: true }; }, 'extra');
  // CA: Victoria Day as the last Monday of May.
  fails('ca-federal-entitlement-nominal', 'ca-2027-federal-entitlement-nominal', rs => { rs.rules.find(r => r.key === 'victoria').date = { kind: 'last-weekday', month: 5, weekday: 'monday' }; }, 'missing');
  // NH statutory: moving Saturday holidays to Friday is the employee rule, not RSA 288:2.
  fails('us-nh-statutory', 'us-2026-nh-statutory', rs => { rs.observance.previous = ['saturday']; }, 'extra');
  // NH employee: a Christmas substitute keyed like Independence Day breaks the published key.
  fails('us-nh-state-employee', 'us-2027-nh-named-employee', rs => { delete rs.rules.find(r => r.key === 'christmas').substitute; }, 'keyConflicts');
  // CA employees: a Friday closure for a Saturday holiday.
  fails('us-ca-state-employee', 'us-2026-ca-excluded-employee', rs => { rs.observance.previous = ['saturday']; }, 'missing');
  // DE: Election Day every year.
  const de = set('us-de-state-employee'); delete de.rules.find(r => r.key === 'election').cycle; resign(de);
  assert.equal(compareClaims(de, evaluateRuleSet(de, 2027), scope('us-2027-de-state-employee'), publication).counts.extra, 1);
  // AL: Confederate Memorial Day as the last Monday in April.
  // (In April 2026 the fourth and the last Monday coincide, so use the third.)
  fails('us-al-statutory', 'us-2026-al-enumerated-statutory', rs => { rs.rules.find(r => r.key === 'confederate').date.n = 3; }, 'missing');
  fails('us-al-bank', 'us-2026-al-authorized-bank', rs => { rs.rules = rs.rules.filter(r => r.key !== 'jefferson'); }, 'missing');
  // TAS Easter Sunday effective interval, checked against the diagnostic 2026 register via the comparison.
  const tas = mutated(i => { const rs = i.rules.ruleSets.find(r => r.id === 'au-tas-statutory'); delete rs.rules.find(r => r.key === 'easter-sunday').effective; resign(rs); });
  assert.deepEqual(pairOf(unitOf(tas, 'AU/TAS', 2026, 'regional-statutory'), 'regional-evidence', 'rules').onlyInB.map(x => x.name), ['Easter Sunday']);
});

test('declared discrepancies must match an observed finding exactly and stay visible', () => {
  const act = set('au-act-statutory');
  const run = rs => compareClaims(rs, evaluateRuleSet(rs, 2027), scope('au-2027-regional-statutory-act'), publication);
  const ok = run(act);
  assert.deepEqual([ok.accepted, ok.acceptedWithDeclaredDiscrepancies, ok.counts.declaredDiscrepancies, ok.counts.missing, ok.counts.extra], [false, true, 4, 0, 0]);
  // Without the declarations the same rule set is rejected outright.
  const none = set('au-act-statutory'); delete none.discrepancies; resign(none);
  assert.deepEqual([run(none).accepted, run(none).acceptedWithDeclaredDiscrepancies, run(none).counts.missing, run(none).counts.extra], [false, false, 2, 2]);
  // A declaration that no longer matches anything is stale and blocks acceptance.
  const stale = set('au-act-statutory'); stale.discrepancies[0].date = '2027-04-24'; resign(stale);
  assert.deepEqual([run(stale).acceptedWithDeclaredDiscrepancies, run(stale).counts.staleDeclarations, run(stale).counts.extra], [false, 1, 1]);
  // Declarations cannot point outside the rule set's bound scopes, and are digest-bound.
  const outside = set('au-act-statutory'); outside.discrepancies[0].scopeRef = 'official-evidence:au-2026-regional-statutory-nsw'; resign(outside);
  assert.throws(() => validateRuleSet(outside, evidence.scopes), /declared discrepancy/);
  const unsigned = set('au-act-statutory'); unsigned.discrepancies.pop();
  assert.throws(() => validateRuleSet(unsigned, evidence.scopes), /changed after review/);
  const dup = set('au-act-statutory'); dup.discrepancies.push(dup.discrepancies[0]); resign(dup);
  assert.throws(() => validateRuleSet(dup, evidence.scopes), /duplicate declared/);
  // The registry acceptance lists every declaration for review.
  const all = acceptRuleRegistry(rules, evidence, publication);
  assert.deepEqual(all.declaredDiscrepancies.map(d => d.key + '@' + d.date), ['anzac@2027-04-25', 'anzac-add@2027-04-26', 'anzac-add@2027-04-25', 'anzac@2027-04-26']);
});

test('engine layer: exact path, part-day detection and unknown paths', () => {
  assert.equal(engineItems('ZZ', 2026, 'national-statutory'), null);
  assert.equal(engineItems('AU/ZZ', 2026, 'regional-statutory'), null);
  const qld = engineItems('AU/QLD', 2027, 'regional-statutory');
  assert.deepEqual(qld.filter(x => x.dayPart === 'part').map(x => x.date), ['2027-12-24']);
  // Bank rows enter only for a bank basis.
  const nsw = d => engineItems('AU/NSW', 2027, d).some(x => x.names.includes('Bank Holiday'));
  assert.deepEqual([nsw('regional-statutory'), nsw('regional-bank')], [false, true]);
  assert.ok(FINDINGS.includes('scope') && FINDINGS.includes('identity'));
});
