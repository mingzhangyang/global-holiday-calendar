// H2.7F candidate generation, review and rollback. Offline and deterministic;
// CI runs it in Pacific/Kiritimati and Pacific/Niue. The baseline rows come
// from a small fixture built from the committed registries (no full build),
// so every engine/published row the planner sees is the one the registry
// already binds. Most tests are negative: tampered digests, cross-year or
// cross-basis fallbacks, ID conflicts, rewritten UIDs, changed defaults and
// partial failures must all be refused or rolled back byte for byte.
import { SOURCE_VERSION } from '../lib/contract.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from '../lib/official-evidence.mjs';
import { patchJsonText, parseSpans, sameJson } from './json-text.mjs';
import { CONFIG_FILES, FILE_KEYS, sha256, listFindings, evidenceOpsFor, generateCandidate, planPublication, expectedNewIdentity,
  identityRetentionViolations, bindingViolations, findingFingerprint } from './candidates.mjs';
import { dedicatedWorkDir } from './candidate-cli.mjs';
import { ACCEPTANCE_SENTINEL, writeCandidate, applyCandidate, rollbackCandidate, snapshotRetention } from './candidate-apply.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const TEXTS = Object.fromEntries(FILE_KEYS.map(k => [k, readFileSync(join(root, CONFIG_FILES[k]), 'utf8')]));
const parsed = () => Object.fromEntries(FILE_KEYS.map(k => [k, JSON.parse(TEXTS[k])]));
const rules = JSON.parse(readFileSync(join(root, 'dataset/config/holiday-rules.json'), 'utf8'));

// ---- Baseline fixture ------------------------------------------------------------
// Engine rows: every bound event's raw row plus every excluded engine row, as
// engineScopeRows reports them. Published rows: the registry's before tuples.
// A planner that reproduces the committed registry from these is consistent.
function fixtureCtx({ evidence, corrections, publication }, tweak = {}) {
  const engine = new Map(), published = new Map();
  for (const plan of publication.scopes) {
    const scope = evidence.scopes.find(s => s.id === plan.id);
    const ex = corrections.decisions.filter(d => d.scopeId === plan.id && d.action === 'exclude-from-scope').map(d => ({ ...d.before, migration: [] }));
    const bound = plan.events.filter(e => e.before).map(e => ({ id: 'ev1-' + digest(['engine', plan.id, e.key]), date: e.before.date, name: e.before.name,
      sourceKey: 'fixture', providerType: 'public', role: e.before.role, path: scope.path, migration: [] }));
    engine.set(plan.id, [...bound, ...ex]);
    published.set(plan.id, [...plan.events.filter(e => e.before).map(e => e.before), ...plan.exclusions.map(x => x.before)]);
  }
  const shards = new Map();
  for (const plan of publication.scopes) {
    const k = `${plan.country}/${plan.year}`;
    const s = shards.get(k) ?? { country: plan.country, year: plan.year, jurisdictionInventory: [plan.country], holidays: [], regionalLedger: { records: [] } };
    if (!s.jurisdictionInventory.includes(plan.path)) s.jurisdictionInventory.push(plan.path);
    for (const b of [...plan.events.filter(e => e.before).map(e => e.before), ...plan.exclusions.map(x => x.before)]) {
      if (plan.path === plan.country) { if (!s.holidays.some(r => r.id === b.id)) s.holidays.push({ ...b, scope: 'public', substitute: b.role === 'substitute' }); }
      else {
        let r = s.regionalLedger.records.find(x => x.id === b.id);
        if (!r) { r = { id: b.id, icsUid: b.icsUid, date: b.date, role: b.role, paths: [], labels: [], legalNature: 'statutory', allocation: 'new', type: 'public', providerType: 'public',
          identity: { role: b.role }, holidayKey: 'hk1-x', occurrenceId: 'oc1-x', slot: 1, source: 'date-holidays', sourceVersion: SOURCE_VERSION, sourceKey: 'fixture', reviewReasons: [] }; s.regionalLedger.records.push(r); }
        if (!r.paths.includes(plan.path)) r.paths.push(plan.path);
        let l = r.labels.find(x => x.name === b.name); if (!l) { l = { name: b.name, localName: b.name, paths: [] }; r.labels.push(l); }
        if (!l.paths.includes(plan.path)) l.paths.push(plan.path);
      }
    }
    shards.set(k, s);
  }
  for (const s of shards.values()) for (const r of s.regionalLedger.records) r.identity = { status: 'adopted', holidayKey: r.holidayKey, occurrenceId: r.occurrenceId, role: r.role, slot: 1 };
  const get = (map, scope) => (tweak.rows?.(scope, map.get(scope.id) ?? []) ?? map.get(scope.id) ?? []).map(r => ({ ...r }));
  return {
    engineRows: scope => get(engine, scope),
    publishedRows: scope => tweak.published?.(scope, published.get(scope.id) ?? []) ?? (published.get(scope.id) ?? []).map(r => ({ ...r })),
    publicShard: (country, year) => tweak.shard?.(shards.get(`${country}/${year}`)) ?? structuredClone(shards.get(`${country}/${year}`))
  };
}
const CTX = fixtureCtx(parsed());
const ACT = 'au-2026-regional-statutory-act';
const actScope = () => parsed().evidence.scopes.find(s => s.id === ACT);
const addOp = (event = {}, at = {}) => ({ op: 'add-event', scopeId: ACT, path: 'AU/ACT', year: 2026, basis: 'regional-statutory',
  event: { key: 'test-day', date: '2026-11-02', name: 'Test Day', aliases: ['Test Day'], role: 'one-off', ...event }, from: 'rules', ...at });
const gen = (ops, extra = {}) => generateCandidate({ texts: TEXTS, ops, ctx: CTX, ...extra });
const reasons = m => m.blocked.map(b => b.reason).join(' | ');

// ---- Planner on the committed registries -----------------------------------------
test('the planner reproduces the committed correction and publication registries exactly', () => {
  const { manifest, files } = gen([]);
  assert.equal(manifest.status, 'no-change', reasons(manifest));
  assert.equal(files, null);
});

test('the derived new allocation equals every committed reviewed allocation', () => {
  const { evidence, publication } = parsed();
  let n = 0;
  for (const plan of publication.scopes) for (const e of plan.events.filter(x => x.newIdentity)) {
    const scope = evidence.scopes.find(s => s.id === plan.id);
    assert.deepEqual(expectedNewIdentity(scope, scope.events.find(x => x.key === e.key)), e.newIdentity, `${plan.id}/${e.key}`); n++;
  }
  assert.ok(n > 0);
  // Role mapping, independently of the committed data (15 of 18 committed allocations are nominal).
  const scope = actScope();
  assert.equal(expectedNewIdentity(scope, { key: 'x', role: 'observed' }).role, 'substitute');
  assert.equal(expectedNewIdentity(scope, { key: 'x', role: 'substitute' }).role, 'substitute');
  assert.equal(expectedNewIdentity(scope, { key: 'x', role: 'additional' }).role, 'nominal');
  assert.equal(expectedNewIdentity(scope, { key: 'x', role: 'observed', engineRole: 'nominal' }).role, 'nominal');
});

test('a new evidence event becomes a correction and a new allocation derived exactly as the validator requires', () => {
  const { manifest, files } = gen([addOp()]);
  assert.equal(manifest.status, 'ready', reasons(manifest));
  const after = Object.fromEntries(FILE_KEYS.map(k => [k, JSON.parse(files[k])]));
  const scope = after.evidence.scopes.find(s => s.id === ACT);
  const plan = after.publication.scopes.find(p => p.id === ACT), entry = plan.events.find(e => e.key === 'test-day');
  const officialId = 'of1-' + digest(['AU', 'AU/ACT', 'regional-statutory', 2026, 'test-day']);
  assert.equal(entry.officialId, officialId);
  assert.equal(entry.newIdentity.id, 'ev1-' + officialId.slice(4));
  assert.deepEqual(entry.newIdentity, expectedNewIdentity(scope, scope.events.find(e => e.key === 'test-day')));
  assert.equal(entry.correctionId, `${ACT}-add-test-day`);
  // Digest chain bound exactly as validateEvidence / validatePublicationRegistry recompute it.
  assert.equal(after.corrections.officialEvidenceSha256, digest(after.evidence));
  assert.equal(after.publication.officialEvidenceSha256, digest(after.evidence));
  assert.equal(after.publication.correctionsSha256, digest(after.corrections));
  assert.equal(after.publication.revision, after.evidence.version);
  assert.equal(after.corrections.evidenceVersion, after.evidence.version);
  assert.notEqual(after.evidence.version, parsed().evidence.version);
  // Every existing identity retained; exactly one new allocation reported.
  assert.deepEqual(identityRetentionViolations(parsed().publication, after.publication), []);
  assert.deepEqual(manifest.identities.filter(r => r.status !== 'retained').map(r => [r.key, r.status, r.old, r.new.eventId]), [['test-day', 'new-allocation', null, entry.newIdentity.id]]);
  assert.ok(manifest.identities.filter(r => r.status === 'retained').every(r => sameJson(r.old, r.new)));
  // Only the intended bytes change; other scopes are untouched.
  for (const k of FILE_KEYS) assert.ok(files[k].split('\n').length - TEXTS[k].split('\n').length <= 1, `${k} grew by more than one line`);
  assert.ok(Object.values(manifest.constraints).every(c => c.ok));
  // Deterministic: the same inputs give the same bytes (the apply step relies on it).
  const again = gen([addOp()]);
  assert.deepEqual(again.manifest, manifest);
  for (const k of FILE_KEYS) assert.equal(again.files[k], files[k]);
});

test('an event the engine already has binds to the existing row and keeps its ID and UID', () => {
  const ctx = fixtureCtx(parsed(), { rows: (scope, rows) => scope.id === ACT ? [...rows, { id: 'ev1-' + 'e'.repeat(64), date: '2026-11-02', name: 'Test Day', sourceKey: 'fixture', providerType: 'public', role: 'nominal', path: 'AU/ACT', migration: [] }] : rows,
    published: (scope, rows) => scope.id === ACT ? [...rows, { id: 'ev1-' + 'e'.repeat(64), date: '2026-11-02', name: 'Test Day', role: 'nominal', icsUid: 'kept-uid@global-holiday-calendar' }] : rows,
    shard: s => { const x = structuredClone(s); if (x.country === 'AU' && x.year === 2026) x.regionalLedger.records.push({ ...x.regionalLedger.records[0], id: 'ev1-' + 'e'.repeat(64),
      icsUid: 'kept-uid@global-holiday-calendar', date: '2026-11-02', role: 'nominal', identity: { ...x.regionalLedger.records[0].identity, role: 'nominal' },
      paths: ['AU/ACT'], labels: [{ name: 'Test Day', localName: 'Test Day', paths: ['AU/ACT'] }] }); return x; } });
  // Without the evidence event the row is unexplained, so the base itself is inconsistent and blocked.
  assert.equal(generateCandidate({ texts: TEXTS, ops: [], ctx }).manifest.status, 'blocked');
  const { manifest } = generateCandidate({ texts: TEXTS, ops: [addOp({ role: 'nominal', engineRole: 'nominal' })], ctx });
  assert.equal(manifest.status, 'ready', reasons(manifest));
  const row = manifest.identities.find(r => r.key === 'test-day');
  assert.deepEqual([row.status, row.new], ['bound-existing-row', { eventId: 'ev1-' + 'e'.repeat(64), icsUid: 'kept-uid@global-holiday-calendar' }]);
  assert.ok(!manifest.affected[0].changes.some(c => c.kind === 'correction-added'));
});

test('an alias candidate changes no identity and rebinds only the digests', () => {
  const op = { op: 'add-alias', scopeId: 'us-2026-md-state-employee', path: 'US/MD', year: 2026, basis: 'regional-state-employee', key: 'independence', alias: 'Independence Day', from: 'source' };
  const { manifest, files } = gen([op]);
  assert.equal(manifest.status, 'ready', reasons(manifest));
  assert.ok(manifest.identities.length > 0 && manifest.identities.every(r => r.status === 'retained'));
  const after = JSON.parse(files.publication), before = parsed().publication;
  assert.deepEqual({ ...after, revision: 0, officialEvidenceSha256: 0, correctionsSha256: 0 }, { ...before, revision: 0, officialEvidenceSha256: 0, correctionsSha256: 0 });
});

// ---- Negative: no fallback across basis, path or year ------------------------------
test('operations never fall back to another basis, path or year', () => {
  for (const [label, at, pattern] of [
    ['another year', { year: 2027 }, /exact scope tuple/],
    ['another basis', { basis: 'regional-bank' }, /exact scope tuple/],
    ['parent path', { path: 'AU' }, /exact scope tuple/]]) {
    const { manifest } = gen([addOp({}, at)]);
    assert.equal(manifest.status, 'blocked', label); assert.match(reasons(manifest), pattern, label);
  }
  const wrongYear = gen([addOp({ date: '2027-11-01' })]).manifest;
  assert.equal(wrongYear.status, 'blocked'); assert.match(reasons(wrongYear), /outside the scope year/);
  const diagnostic = parsed().evidence.scopes.find(s => s.comparisonPolicy === 'diagnostic');
  const d = gen([addOp({ date: diagnostic.year + '-11-02' }, { scopeId: diagnostic.id, path: diagnostic.path, year: diagnostic.year, basis: diagnostic.basis })]).manifest;
  assert.equal(d.status, 'blocked'); assert.match(reasons(d), /not reviewed/);
});

test('findings from a unit without an exact reviewed scope are never eligible', () => {
  const unit = { path: 'AU/ACT', year: 2035, basis: 'regional-statutory', pairs: [{ a: 'evidence', b: 'rules', findings: 1, authority: 'reviewed-official-evidence',
    onlyInB: [{ key: 'x', date: '2035-11-06', name: 'X' }] }] };
  const report = { schema: 'holiday-intelligence-layer-comparison-v1', units: [unit, { ...unit, year: 2026, basis: 'regional-bank' }, { ...unit, path: 'AU', year: 2026 }] };
  const listed = listFindings(report, parsed().evidence);
  assert.equal(listed.length, 3);
  assert.ok(listed.every(f => f.eligibility.status === 'not-eligible' && /exactly this path, year and basis/.test(f.eligibility.reason)));
  const ok = listFindings({ ...report, units: [{ ...unit, year: 2026 }] }, parsed().evidence)[0];
  assert.equal(ok.eligibility.kind, 'evidence-addition');
  // Authority: engine findings and evidence-only rows never produce candidates.
  const other = listFindings({ ...report, units: [{ ...unit, year: 2026, pairs: [{ a: 'engine', b: 'evidence', findings: 1, onlyInA: [{ key: null, date: '2026-11-03', name: 'Y' }] },
    { a: 'evidence', b: 'rules', findings: 1, onlyInA: [{ key: 'z', date: '2026-11-04', name: 'Z' }] }] }] }, parsed().evidence);
  assert.deepEqual(other.map(f => f.eligibility.status), ['not-eligible', 'not-eligible']);
  assert.match(other[0].eligibility.reason, /engine is not an authority/);
  assert.match(other[1].eligibility.reason, /evidence is the authority/);
  assert.throws(() => evidenceOpsFor(other, { evidence: parsed().evidence, rules }), /not-eligible/);
  // A source row has no key or role: it needs explicit reviewer input.
  const source = listFindings({ ...report, units: [{ ...unit, year: 2026, pairs: [{ a: 'source', b: 'evidence', findings: 1, onlyInA: [{ key: null, date: '2026-11-03', name: 'Y' }] }] }] }, parsed().evidence)[0];
  assert.equal(source.eligibility.status, 'needs-input');
  assert.throws(() => evidenceOpsFor([source], { evidence: parsed().evidence }), /needs-input/);
  assert.equal(evidenceOpsFor([source], { evidence: parsed().evidence, overrides: { key: 'y-day', role: 'one-off' } }).ops[0].event.key, 'y-day');
  // Fingerprints are stable and distinguish units.
  assert.equal(findingFingerprint(unit, unit.pairs[0], 'onlyInB', unit.pairs[0].onlyInB[0]), listed[0].fingerprint);
  assert.notEqual(listed[0].fingerprint, listed[1].fingerprint);
});

test('fingerprints keep the layer pair: one difference seen in two pairs gets two fingerprints', () => {
  const entry = { a: { key: null, date: '2026-07-03', name: 'Independence Day' }, b: { key: 'independence', date: '2026-07-03', name: 'Independence Day (observed)' }, nameDiffers: true, dateDiffers: false };
  const unit = { path: 'US/MD', year: 2026, basis: 'regional-state-employee', pairs: [
    { a: 'source', b: 'evidence', findings: 1, authority: 'reviewed-official-evidence', name: [entry] },
    { a: 'source', b: 'publication', findings: 1, authority: 'reviewed-official-evidence', name: [entry] }] };
  const listed = listFindings({ schema: 'holiday-intelligence-layer-comparison-v1', units: [unit] }, parsed().evidence);
  assert.equal(listed.length, 2);
  assert.notEqual(listed[0].fingerprint, listed[1].fingerprint);
  assert.ok(listed.every(f => /^f2-[a-f0-9]{24}$/.test(f.fingerprint)));
  assert.deepEqual(listed.map(f => f.eligibility.kind ?? f.eligibility.status), ['evidence-alias', 'not-eligible']);
  // The same finding in the same pair keeps its fingerprint; a duplicate entry is a collision and fails closed.
  assert.equal(findingFingerprint(unit, unit.pairs[0], 'name', entry), listed[0].fingerprint);
  const dup = { ...unit, pairs: [{ ...unit.pairs[0], name: [entry, entry] }] };
  assert.throws(() => listFindings({ schema: 'holiday-intelligence-layer-comparison-v1', units: [dup] }, parsed().evidence), /fingerprint collision/);
});

// ---- Negative: published identities are only ever added --------------------------
test('an evidence edit that would remove, move or rebind a published identity is blocked', () => {
  const edit = mutate => { const e = parsed().evidence; mutate(e); return JSON.stringify(e, null, 2) + '\n'; };
  const cases = [
    ['removed event', e => { e.scopes.find(s => s.id === ACT).events.pop(); }, /would become stale|would be removed/],
    ['moved addition', e => { e.scopes.find(s => s.id === ACT).events.find(x => x.key === 'anzac-add').date = '2026-04-28'; }, /another date|stale|removed|identity/],
    ['rekeyed bound event', e => { e.scopes.find(s => s.id === ACT).events.find(x => x.key === 'canberra').key = 'canberra-day'; }, /removed|identity/],
    ['removed scope', e => { e.scopes = e.scopes.filter(s => s.id !== ACT); }, /no longer reviewed/],
    ['default basis changed', e => { e.defaultScopes['US/NH/2026'] = 'us-2026-nh-state-employee'; }, /default official scope US\/NH\/2026 would change/],
    ['default removed', e => { delete e.defaultScopes['US/NH/2026']; }, /default official scope US\/NH\/2026 would change/]];
  for (const [label, mutate, pattern] of cases) {
    const texts = { ...TEXTS, evidence: edit(e => { mutate(e); e.version = 'h2-7f-edited'; }) };
    const { manifest } = generateCandidate({ texts, ctx: CTX });
    assert.equal(manifest.status, 'blocked', label); assert.match(reasons(manifest), pattern, label);
  }
});

test('correction ID conflicts and new-allocation UID collisions are blocked', () => {
  // A decision already carries the conventional ID for an unrelated target.
  const c = parsed().corrections;
  const clash = structuredClone(c.decisions.find(d => d.action === 'exclude-from-scope'));
  const texts = { ...TEXTS };
  const ctx = fixtureCtx(parsed());
  clash.id = `${ACT}-add-test-day`;
  const corrections = { ...c, decisions: [...c.decisions, clash] };
  const result = planPublication(JSON.parse(texts.evidence), corrections, parsed().publication, ctx, { reason: 'x' });
  assert.ok(result.blocked.some(b => /stale/.test(b.reason)));
  const withEvent = structuredClone(parsed().evidence); withEvent.scopes.find(s => s.id === ACT).events.push(addOp().event);
  assert.ok(planPublication(withEvent, corrections, parsed().publication, ctx, { reason: 'x' }).blocked.some(b => /correction ID conflict/.test(b.reason)));
  // The derived new ID already exists in the shard.
  const id = 'ev1-' + ('of1-' + digest(['AU', 'AU/ACT', 'regional-statutory', 2026, 'test-day'])).slice(4);
  const colliding = fixtureCtx(parsed(), { shard: s => { const x = structuredClone(s); x.regionalLedger.records.push({ ...x.regionalLedger.records[0], id, icsUid: id + '@global-holiday-calendar', paths: ['AU/QLD'], labels: [{ name: 'Other', localName: 'Other', paths: ['AU/QLD'] }] }); return x; } });
  const { manifest } = generateCandidate({ texts: TEXTS, ops: [addOp()], ctx: colliding });
  assert.equal(manifest.status, 'blocked'); assert.match(reasons(manifest), /collides/);
});

test('independent retention and binding checks catch rewritten IDs, UIDs and cross-year bindings', () => {
  const base = parsed().publication;
  const mut = fn => { const p = structuredClone(base); fn(p); return p; };
  const bound = p => p.scopes.find(s => s.events.some(e => e.before));
  assert.match(identityRetentionViolations(base, mut(p => { bound(p).events.find(e => e.before).before.icsUid = 'other@global-holiday-calendar'; })).join(), /before changed/);
  assert.match(identityRetentionViolations(base, mut(p => { bound(p).events.find(e => e.before).before.id = 'ev1-' + '0'.repeat(64); })).join(), /before changed/);
  assert.match(identityRetentionViolations(base, mut(p => { const e = p.scopes.flatMap(s => s.events).find(x => x.newIdentity); e.newIdentity.id = 'ev1-' + '1'.repeat(64); })).join(), /newIdentity changed/);
  assert.match(identityRetentionViolations(base, mut(p => { p.scopes[0].events.pop(); })).join(), /removed/);
  assert.match(identityRetentionViolations(base, mut(p => { p.scopes.find(s => s.exclusions.length).exclusions.pop(); })).join(), /exclusion/);
  assert.match(identityRetentionViolations(base, mut(p => { p.defaultScopes['US/NH/2026'] = 'x'; })).join(), /default scope/);
  assert.match(identityRetentionViolations(base, mut(p => { p.scopes.shift(); })).join(), /removed/);
  const ev = parsed().evidence;
  assert.match(bindingViolations(ev, mut(p => { p.scopes[0].year += 1; })).join(), /exact reviewed evidence tuple/);
  assert.match(bindingViolations(ev, mut(p => { p.scopes[0].basis = 'regional-bank'; })).join(), /exact reviewed evidence tuple/);
  assert.match(bindingViolations(ev, mut(p => { const e = bound(p).events.find(x => x.before); e.date = e.date.replace(/^\d{4}/, y => String(+y + 1)); })).join(), /across years/);
  assert.match(bindingViolations(ev, mut(p => { p.scopes[0].events[0].officialId = 'of1-' + '2'.repeat(64); })).join(), /official ID/);
  assert.deepEqual([identityRetentionViolations(base, base), bindingViolations(ev, base)], [[], []]);
});

// ---- Offset-preserving JSON edits ------------------------------------------------------
test('JSON text edits change only the edited bytes and are verified against the intended object', () => {
  const text = '{\n  "a": "x",\n  "list": [\n    {"k": 1},\n    {"k": 3}\n  ],\n  "m": {"p": 1}\n}\n';
  const out = patchJsonText(text, [{ op: 'insert-item', path: ['list'], index: 1, values: [{ k: 2 }] }, { op: 'replace', path: ['a'], value: 'y' }, { op: 'add-member', path: ['m'], key: 'q', value: 2 }],
    { a: 'y', list: [{ k: 1 }, { k: 2 }, { k: 3 }], m: { p: 1, q: 2 } });
  assert.equal(out, '{\n  "a": "y",\n  "list": [\n    {"k": 1},\n    {"k": 2},\n    {"k": 3}\n  ],\n  "m": {"p": 1, "q": 2}\n}\n');
  assert.throws(() => patchJsonText(text, [{ op: 'replace', path: ['a'], value: 'y' }], { a: 'z' }), /intended object/);
  assert.throws(() => patchJsonText(text, [{ op: 'replace', path: ['missing'], value: 1 }]), /not found/);
  assert.throws(() => patchJsonText(text, [{ op: 'add-member', path: ['m'], key: 'p', value: 1 }]), /already exists/);
  assert.throws(() => patchJsonText(text, [{ op: 'replace', path: ['a'], value: 1 }, { op: 'replace', path: ['a'], value: 2 }]), /duplicate/);
  for (const k of FILE_KEYS) { const r = parseSpans(TEXTS[k]); assert.equal(r.end, TEXTS[k].trimEnd().length); }
});

// ---- Apply, gates and rollback -------------------------------------------------------
function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'h27f-verify-'));
  const target = join(dir, 'root');
  for (const k of FILE_KEYS) { mkdirSync(join(target, 'dataset/config'), { recursive: true }); writeFileSync(join(target, CONFIG_FILES[k]), TEXTS[k]); }
  return { dir, target, candidate: join(dir, 'candidate'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const regenerate = async (base, manifest) => generateCandidate({ texts: base, ops: manifest.evidenceOps, provenance: manifest.provenance, ctx: CTX,
  revision: manifest.revisionOverride, reason: manifest.correctionReason });
const NOENV = {};
async function prepared() {
  const ws = workspace(), generated = gen([addOp()]);
  const written = await writeCandidate(ws.candidate, generated, TEXTS);
  const args = { root: ws.target, dir: ws.candidate, reviewedBy: 'reviewer-a', confirm: written.sha256, attestSource: generated.manifest.citeableSources[0], regenerate, env: NOENV, gates: { pre: [], post: [] } };
  const current = async () => Object.fromEntries(await Promise.all(FILE_KEYS.map(async k => [k, await readFile(join(ws.target, CONFIG_FILES[k]), 'utf8')])));
  return { ws, generated, written, args, current };
}
const ok = name => ({ name, run: async () => ({ ok: true }) });
const bad = name => ({ name, run: async () => ({ ok: false, detail: 'failed' }) });

test('a reviewed candidate applies only with all gates green and rolls back byte for byte on request', async () => {
  const { ws, generated, args, current } = await prepared();
  try {
    const seen = [];
    const spy = name => ({ name, run: async () => { seen.push([name, sha256((await current()).publication)]); return { ok: true }; } });
    const report = await applyCandidate({ ...args, gates: { pre: [spy('baseline')], post: [spy('build'), spy('audits')] } });
    assert.equal(report.status, 'applied');
    // The pre gate saw the base bytes, the post gates the candidate bytes.
    assert.deepEqual(seen, [['baseline', generated.manifest.base.publication], ['build', generated.manifest.after.publication], ['audits', generated.manifest.after.publication]]);
    for (const k of FILE_KEYS) assert.equal(sha256((await current())[k]), generated.manifest.after[k]);
    const rolled = await rollbackCandidate({ root: ws.target, dir: ws.candidate, confirm: args.confirm });
    assert.equal(rolled.rollback.byteIdentical, true);
    const now = await current();
    for (const k of FILE_KEYS) assert.equal(now[k], TEXTS[k]);
    await assert.rejects(rollbackCandidate({ root: ws.target, dir: ws.candidate, confirm: args.confirm }), /no applied candidate/);
  } finally { ws.cleanup(); }
});

test('a gate failure after writing, or a failed write, restores the exact original bytes', async () => {
  for (const scenario of ['first post gate', 'last post gate', 'write of corrections', 'write of publication', 'throwing gate']) {
    const { ws, args, current } = await prepared();
    try {
      const gates = scenario === 'first post gate' ? { post: [bad('build'), ok('audits')] }
        : scenario === 'last post gate' ? { post: [ok('build'), ok('audits'), bad('surfaces')] }
          : scenario === 'throwing gate' ? { post: [{ name: 'boom', run: async () => { throw new Error('crash'); } }] } : { post: [ok('build')] };
      const faults = scenario.startsWith('write') ? { failWrite: scenario.split(' ').pop() } : {};
      const report = await applyCandidate({ ...args, gates, faults });
      assert.equal(report.status, 'rolled-back', scenario);
      assert.equal(report.rollback.byteIdentical, true, scenario);
      const now = await current();
      for (const k of FILE_KEYS) assert.equal(now[k], TEXTS[k], `${scenario}: ${k}`);
    } finally { ws.cleanup(); }
  }
});

test('a failing baseline gate writes nothing', async () => {
  const { ws, args, current } = await prepared();
  try {
    const report = await applyCandidate({ ...args, gates: { pre: [bad('baseline-build')], post: [ok('never')] } });
    assert.deepEqual([report.status, report.written, report.gates.map(g => g.name)], ['not-applied', false, ['baseline-build']]);
    const now = await current(); for (const k of FILE_KEYS) assert.equal(now[k], TEXTS[k]);
  } finally { ws.cleanup(); }
});

test('apply refuses tampered, forged, stale, unconfirmed or unattested candidates before writing', async () => {
  const { ws, args, current, written } = await prepared();
  try {
    const refusals = [
      [{ confirm: '0'.repeat(64) }, /confirmation digest/],
      [{ confirm: undefined }, /confirmation digest/],
      [{ reviewedBy: 'ci' }, /named human reviewer/],
      [{ reviewedBy: '' }, /named human reviewer/],
      [{ attestSource: null }, /attest-source/],
      [{ attestSource: 'not-a-cited-source' }, /attest-source/],
      [{ env: { CI: 'true' } }, /refuses to modify a real checkout in CI/],
      [{ env: { GITHUB_ACTIONS: 'true' } }, /refuses to modify a real checkout in CI/]];
    for (const [patch, pattern] of refusals) await assert.rejects(applyCandidate({ ...args, ...patch }), pattern);
    // The acceptance sentinel is the only way to apply under CI, and it marks a disposable copy.
    writeFileSync(join(ws.target, ACCEPTANCE_SENTINEL), 'x');
    assert.equal((await applyCandidate({ ...args, env: { CI: 'true' }, gates: { post: [bad('stop')] } })).status, 'rolled-back');
    rmSync(join(ws.target, ACCEPTANCE_SENTINEL));
    // Tampered digest in an after file.
    const pubPath = join(ws.candidate, 'after', 'official-publication.json'), original = readFileSync(pubPath, 'utf8');
    writeFileSync(pubPath, original.replace(/"correctionsSha256": "[a-f0-9]{64}"/, `"correctionsSha256": "${'f'.repeat(64)}"`));
    await assert.rejects(applyCandidate(args), /modified after generation/);
    // Consistently forged: manifest and confirmation updated to the tampered bytes.
    const m = JSON.parse(readFileSync(join(ws.candidate, 'candidate.json'), 'utf8'));
    m.after.publication = sha256(readFileSync(pubPath, 'utf8'));
    const forged = JSON.stringify(m, null, 2) + '\n'; writeFileSync(join(ws.candidate, 'candidate.json'), forged);
    await assert.rejects(applyCandidate({ ...args, confirm: sha256(forged) }), /regenerated candidate manifest differs/);
    // Forged identity: a hand-edited new allocation ID with a matching manifest.
    const forgedId = JSON.parse(original); forgedId.scopes.find(p => p.id === ACT).events.find(e => e.key === 'test-day').newIdentity.id = 'ev1-' + '9'.repeat(64);
    const idText = JSON.stringify(forgedId); writeFileSync(pubPath, idText); m.after.publication = sha256(idText);
    const forged2 = JSON.stringify(m, null, 2) + '\n'; writeFileSync(join(ws.candidate, 'candidate.json'), forged2);
    await assert.rejects(applyCandidate({ ...args, confirm: sha256(forged2) }), /differs/);
    // Stale base: the registry changed after generation.
    writeFileSync(pubPath, original); writeFileSync(join(ws.candidate, 'candidate.json'), JSON.stringify(JSON.parse(readFileSync(join(ws.candidate, 'candidate.json'), 'utf8')), null, 2) + '\n');
    rmSync(join(ws.candidate, 'apply-report.json'));
    await writeCandidate(ws.candidate, gen([addOp()]), TEXTS);
    writeFileSync(join(ws.target, CONFIG_FILES.evidence), TEXTS.evidence + '\n');
    await assert.rejects(applyCandidate({ ...args, confirm: written.sha256 }), /changed since the candidate was generated/);
    writeFileSync(join(ws.target, CONFIG_FILES.evidence), TEXTS.evidence);
    // A blocked candidate cannot be applied at all.
    const blocked = gen([addOp({}, { year: 2027 })]);
    const b = await writeCandidate(join(ws.dir, 'blocked'), blocked, TEXTS);
    await assert.rejects(applyCandidate({ ...args, dir: join(ws.dir, 'blocked'), confirm: b.sha256 }), /not ready/);
    const now = await current(); for (const k of FILE_KEYS) assert.equal(now[k], TEXTS[k]);
  } finally { ws.cleanup(); }
});

test('rollback on request refuses when the files changed after the apply', async () => {
  const { ws, args } = await prepared();
  try {
    assert.equal((await applyCandidate(args)).status, 'applied');
    const path = join(ws.target, CONFIG_FILES.publication);
    await writeFile(path, (await readFile(path, 'utf8')) + ' ');
    await assert.rejects(rollbackCandidate({ root: ws.target, dir: ws.candidate, confirm: args.confirm }), /changed after the candidate was applied/);
  } finally { ws.cleanup(); }
});

test('review fixes: no restore over edits made during the gates, interrupted applies can be rolled back, records are never overwritten', async () => {
  // A hand edit while the gates run is never overwritten by the automatic rollback.
  {
    const { ws, args } = await prepared();
    try {
      const path = join(ws.target, CONFIG_FILES.corrections);
      const editing = { name: 'build', run: async () => { await writeFile(path, (await readFile(path, 'utf8')) + '\n'); return { ok: false, detail: 'failed' }; } };
      const report = await applyCandidate({ ...args, gates: { post: [editing] } });
      assert.equal(report.status, 'needs-manual-recovery');
      assert.match(report.error, /changed while the gates ran/);
      assert.ok((await readFile(path, 'utf8')).endsWith('\n\n'), 'the hand edit was overwritten');
      await assert.rejects(applyCandidate(args), /already needs-manual-recovery/);
    } finally { ws.cleanup(); }
  }
  // A process killed during the gates leaves an 'applying' record; rollback-candidate restores byte for byte.
  {
    const { ws, args, current } = await prepared();
    try {
      const script = join(ws.dir, 'killed.mjs');
      const manifest = JSON.parse(readFileSync(join(ws.candidate, 'candidate.json'), 'utf8'));
      const files = Object.fromEntries(FILE_KEYS.map(k => [k, readFileSync(join(ws.candidate, 'after', CONFIG_FILES[k].split('/').pop()), 'utf8')]));
      writeFileSync(join(ws.dir, 'killed.json'), JSON.stringify({ manifest, files, root: ws.target, dir: ws.candidate, confirm: args.confirm, attestSource: args.attestSource }));
      writeFileSync(script, `import { readFileSync } from 'node:fs';
import { applyCandidate } from ${JSON.stringify(new URL('./candidate-apply.mjs', import.meta.url).href)};
const c = JSON.parse(readFileSync(${JSON.stringify(join(ws.dir, 'killed.json'))}, 'utf8'));
await applyCandidate({ root: c.root, dir: c.dir, reviewedBy: 'reviewer-a', confirm: c.confirm, attestSource: c.attestSource, env: {},
  regenerate: async () => ({ manifest: c.manifest, files: c.files }), gates: { post: [{ name: 'build', run: async () => process.exit(137) }] } });
`);
      const { spawnSync } = await import('node:child_process');
      assert.equal(spawnSync(process.execPath, [script]).status, 137);
      const record = JSON.parse(readFileSync(join(ws.candidate, 'apply-report.json'), 'utf8'));
      assert.equal(record.status, 'applying');
      for (const k of FILE_KEYS) assert.equal(sha256((await current())[k]), record.after[k], 'the interrupted apply had written the candidate');
      await assert.rejects(applyCandidate(args), /already applying/);
      const rolled = await rollbackCandidate({ root: ws.target, dir: ws.candidate, confirm: args.confirm });
      assert.equal(rolled.rollback.byteIdentical, true);
      for (const k of FILE_KEYS) assert.equal((await current())[k], TEXTS[k]);
      // The apply record and snapshot survive: regenerating into the same directory is refused.
      await assert.rejects(writeCandidate(ws.candidate, gen([addOp()]), TEXTS), /holds an apply report/);
    } finally { ws.cleanup(); }
  }
  // Reason and revision are part of the candidate identity.
  const a = gen([addOp()]).manifest, b = gen([addOp()], { reason: 'Another reviewed reason.' }).manifest, c = gen([addOp()], { revision: 'h2-7f-explicit' }).manifest;
  assert.equal(new Set([a.id, b.id, c.id]).size, 3);
  assert.equal(c.revision, 'h2-7f-explicit');
});

test('the gate work directory must be a dedicated directory inside the intelligence cache', () => {
  const cache = '/repo/.cache/intelligence', dir = cache + '/candidates/c1-x';
  assert.equal(dedicatedWorkDir(cache, dir, dir + '/gates'), true);
  assert.equal(dedicatedWorkDir(cache, dir, cache + '/my-gates'), true);
  for (const work of ['/repo', '/repo/public', '/repo/.cache', cache, cache + '/candidates', dir, '/tmp/elsewhere', cache + '/../dataset'])
    assert.equal(dedicatedWorkDir(cache, dir, work), false, work);
});

test('snapshot retention gate detects lost UIDs, raw row changes and default changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'h27f-snap-'));
  try {
    const shard = { holidays: [{ id: 'a', icsUid: 'a@x' }], regionalLedger: { records: [] },
      officialPublication: { scopes: [{ id: 's', defaultForPath: true, publicRows: [{ id: 'p', icsUid: 'p@x' }], excludedRows: [] }] } };
    const put = (side, value) => { mkdirSync(join(dir, side, 'holidays', 'XX'), { recursive: true }); writeFileSync(join(dir, side, 'holidays', 'XX', '2026.json'), JSON.stringify(value)); };
    put('before', shard);
    const check = async (mutate, pattern) => { const s = structuredClone(shard); mutate(s); put('after', s); const r = await snapshotRetention(join(dir, 'before'), join(dir, 'after')); if (pattern) { assert.equal(r.ok, false); assert.match(r.detail, pattern); } else assert.equal(r.ok, true, r.detail); };
    await check(() => {}, null);
    await check(s => { s.officialPublication.scopes[0].publicRows.push({ id: 'n', icsUid: 'n@x' }); }, null);
    await check(s => { s.officialPublication.scopes[0].publicRows[0].icsUid = 'q@x'; }, /lost or changed UID/);
    await check(s => { s.officialPublication.scopes[0].publicRows = []; }, /lost or changed UID/);
    await check(s => { s.holidays[0].icsUid = 'b@x'; }, /raw rows/);
    await check(s => { s.officialPublication.scopes[0].defaultForPath = false; }, /default basis/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- Boundaries --------------------------------------------------------------------
test('no build, Worker, browser or CI path applies a candidate automatically', () => {
  const read = p => readFileSync(join(root, p), 'utf8');
  for (const p of ['dataset/build.mjs', 'worker/index.js', 'worker/holidays.js', 'worker/ics.js', 'worker/search.js', 'shared/official-publication.js', 'src/services/holidayApi.ts']) {
    assert.doesNotMatch(read(p), /intelligence\//, `${p} must not import intelligence code`);
  }
  for (const workflow of ['ci.yml', 'intelligence-pilot.yml', 'intelligence-xlsx-probe.yml']) {
    const text = read('.github/workflows/' + workflow);
    assert.doesNotMatch(text, /apply-candidate|rollback-candidate/, `${workflow} must not apply candidates`);
  }
  // The generator and the CLI never write dataset/config themselves; only candidate-apply.mjs does, behind review.
  for (const p of ['dataset/intelligence/candidates.mjs', 'dataset/intelligence/candidate-cli.mjs', 'dataset/intelligence/json-text.mjs']) {
    assert.doesNotMatch(read(p), /writeFile\([^)]*CONFIG_FILES/, `${p} writes a registry`);
  }
  const pkg = JSON.parse(read('package.json'));
  assert.ok(!Object.values(pkg.scripts).some(s => /apply-candidate/.test(s)));
});

test('the candidate manifest carries no score or verdict and stays pending review', () => {
  const { manifest } = gen([addOp()]);
  assert.equal(manifest.disposition, 'pending-review');
  assert.equal(manifest.automaticVerdict, 'none');
  assert.doesNotMatch(JSON.stringify(manifest), /"(?:score|confidence|winner|approved)"/);
});
