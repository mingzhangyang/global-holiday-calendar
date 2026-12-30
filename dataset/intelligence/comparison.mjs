// H2.7D two-way layer comparison. Diagnostic only: it reads the raw engine,
// acquired official sources, reviewed official evidence, reviewed rule claims
// and the historic publication, and reports every disagreement in both
// directions. It never changes publication data, never allocates an ID or
// UID, never corrects a layer and never scores a layer: authority comes only
// from reviewed official evidence, and every finding stays pending review.
import Holidays from 'date-holidays';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { reciprocalEdges, nameKey } from './pipeline.mjs';
import { evaluateRuleSet, validateRuleRegistry, legalRoleClass } from './semantics.mjs';
import { digest as evidenceDigest } from '../lib/official-evidence.mjs';
import { eventUid } from '../lib/contract.mjs';
import { validCivilDate, dayNumber } from './calendar-rules.mjs';
import { generateCountryYear, appendObservances, adaptPublished } from '../lib/generator.mjs';
import { buildIdentityShard } from '../lib/identity-candidates.mjs';
import { adoptIdentityRows } from '../lib/identity-adoption.mjs';
import { buildRegionalLedger, regionalReviewIndex } from '../lib/regional-adoption.mjs';
import { getCulturalObservances } from '../../worker/observances.js';

export const COMPARISON_SCHEMA = 'holiday-intelligence-layer-comparison-v1';
export const LAYERS = ['engine', 'source', 'evidence', 'regional-evidence', 'rules', 'publication'];
export const FINDINGS = ['onlyInA', 'onlyInB', 'name', 'date', 'scope', 'key', 'role', 'identity', 'ambiguous'];
// Same thresholds as the acquisition drift detector (acquisition-policy.mjs).
export const VOLUME_DROP = { minRows: 5, minFraction: 0.2 };
export const SOURCE_POLICY = { maxAgeDays: 365 };
const check = (ok, message) => { if (!ok) throw new Error(message); };
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sha256 = text => createHash('sha256').update(text).digest('hex');
const byItem = (a, b) => order(a.date, b.date) || order(a.key ?? '', b.key ?? '') || order(a.names[0], b.names[0]);
const unitId = u => `${u.path}|${u.year}|${u.basis}`;

// ---- Layer items ---------------------------------------------------------------
// Every layer is reduced to the same item shape. `roles` is the set of role
// readings the layer itself accepts; `identity` holds only identifiers that
// the layer actually carries.
// `requires` lists identity fields the layer must carry: an absent required
// identifier is a finding, never an agreement.
function item(layer, fields) {
  const names = [...new Set(fields.names.filter(Boolean))];
  check(validCivilDate(fields.date) && names.length > 0, `invalid ${layer} item`);
  const roles = Object.fromEntries(Object.entries(fields.roles ?? {}).filter(([, v]) => v).sort(([p], [q]) => order(p, q)));
  return { layer, key: fields.key ?? null, date: fields.date, names, roles, engineNames: fields.engineNames ?? [], dayPart: fields.dayPart ?? 'full',
    identity: fields.identity ?? {}, requires: fields.requires ?? [], binding: fields.binding ?? null, requiresBinding: fields.requiresBinding ?? false, ref: fields.ref ?? null };
}

// ---- Published identity derivation ----------------------------------------------
// The engine row's published event ID and ICS UID are derived with the build's
// own identity chain (generator, identity candidates, adoption and regional
// ledger), not re-implemented. publicShardRow mirrors build.mjs toShardRow;
// adoptIdentityRows asserts identity and UID consistency, so a drift fails closed.
function publicShardRow(h) {
  const row = { id: h.id, name: h.name, localName: h.localName, date: h.date, type: h.type, legalNature: h.legalNature, scope: h.scope,
    source: h.source, global: h.global, substitute: h.substitute, subdivisionCodes: h.subdivisionCodes, jurisdictions: h.jurisdictions };
  for (const k of ['providerType', 'subtype', 'description']) if (h[k]) row[k] = h[k];
  return row;
}
const ledgerCache = new Map();
export function publishedIdentityLedger(country, year, regionalReviews) {
  const k = country + '|' + year;
  if (!ledgerCache.has(k)) {
    const claims = [], calculated = getCulturalObservances(year, country);
    const candidate = appendObservances(generateCountryYear(Holidays, country, year, country, { onClaim: c => claims.push(c) }), calculated);
    const shard = buildIdentityShard(candidate, claims, calculated);
    const rows = adoptIdentityRows(candidate.holidays.map(publicShardRow), shard);
    ledgerCache.set(k, buildRegionalLedger(shard, rows, regionalReviewIndex(regionalReviews).get(country + '/' + year) ?? []));
  }
  return ledgerCache.get(k);
}
/** Published event IDs and UIDs the build derives for one engine row on one exact path. */
export function engineIdentity(ledger, path, date, name) {
  const records = ledger.records.filter(r => r.date === date && r.paths.includes(path) && r.labels.some(l => l.paths.includes(path) && l.name === name));
  if (records.length !== 1) return { eventId: [], icsUid: [], derivation: records.length ? 'ambiguous' : 'none' };
  const r = records[0], legacy = new Map(ledger.legacyDecisions.map(d => [d.legacyId, d.publishedUid]));
  return { eventId: [r.id, ...r.legacyIds], icsUid: [r.icsUid, ...r.legacyIds.map(id => legacy.get(id)).filter(Boolean)], derivation: 'unique' };
}

const engineCache = new Map();
/** Date-holidays rows, as this app reads them, for one exact path and civil year (public, plus bank for a bank basis). */
export function engineItems(path, year, basis, Engine = Holidays) {
  const cacheKey = [path, year, basis].join('|');
  if (Engine === Holidays && engineCache.has(cacheKey)) return engineCache.get(cacheKey);
  const [country, state, region] = path.split('/');
  const catalog = new Engine();
  if (!Object.hasOwn(catalog.getCountries('en') ?? {}, country)) return null;
  if (state && !Object.hasOwn(catalog.getStates(country, 'en') ?? {}, state)) return null;
  if (region && !Object.hasOwn(catalog.getRegions(country, state, 'en') ?? {}, region)) return null;
  const engine = new Engine(country, state, region, { languages: ['en'] });
  if (Engine === Holidays) adaptPublished.prepare(engine, country, path);
  const types = basis.includes('bank') ? ['public', 'bank'] : ['public'];
  const rows = new Map();
  for (const y of [year - 1, year, year + 1]) for (const h of engine.getHolidays(y)) {
    const event = adaptPublished(country, h);
    if (!event) continue;
    const { date, name } = event;
    if (+date.slice(0, 4) !== year || !types.includes(h.type)) continue;
    const k = date + '|' + name;
    if (rows.has(k)) continue;
    rows.set(k, item('engine', { date, names: [name], roles: { engine: h.substitute ? 'substitute' : 'nominal' },
      // A rule with a clock time (for example "12-24 18:00") is a part-day holiday.
      dayPart: /\b\d{2}:\d{2}\b/.test(h.rule) ? 'part' : 'full',
      identity: { icsUid: [eventUid({ date, name, countryCode: country })] }, ref: { rule: h.rule, type: h.type } }));
  }
  const out = [...rows.values()].sort(byItem);
  if (Engine === Holidays) engineCache.set(cacheKey, out);
  return out;
}

const officialIdFor = (scope, key) => 'of1-' + evidenceDigest([scope.country, scope.path, scope.basis, scope.year, key]);
// Role readings: 'legal' (reduced to nominal/substitute), 'designation' (the
// raw reviewed role, so additional/announced/one-off changes are visible) and
// 'engine' (the engine encoding or the reviewed expectation of it).
export function evidenceItems(scope, layer = 'evidence') {
  return scope.events.map(e => item(layer, { key: e.key, date: e.date, names: [e.name, ...e.aliases],
    // In regional-official-evidence, engineRole is not a claim about the engine:
    // its validator derives it from the legal role (nominal, else substitute).
    // Only official-evidence records the engine encoding a reviewer expects.
    roles: { legal: legalRoleClass(e.role), designation: e.role, ...(layer === 'evidence' ? { engine: e.engineRole } : {}) },
    // A new official allocation's event ID is derived from the official ID (official-publication.mjs).
    identity: layer === 'evidence' ? { officialId: officialIdFor(scope, e.key), newEventId: 'ev1-' + officialIdFor(scope, e.key).slice(4) } : {},
    requires: layer === 'evidence' ? ['officialId'] : [],
    ref: { role: e.role, engineRole: e.engineRole ?? null } })).sort(byItem);
}
export function ruleItems(claims) {
  return claims.flatMap(c => c.rows.map(r => item('rules', { key: r.key, date: r.date, names: [...Object.values(r.names), ...r.aliases.map(a => a.text)],
    roles: { claim: r.dateRole }, dayPart: c.dayPart.kind === 'part' ? 'part' : 'full', ref: { claimId: c.claimId, occurrenceKey: c.occurrenceKey } }))).sort(byItem);
}
export function publicationItems(plan) {
  // The engine name an event is explicitly bound to counts as a name only
  // against the engine layer; the binding itself is verified separately.
  return plan.events.map(e => {
    const eventId = e.before?.id ?? e.newIdentity?.id ?? null;
    return item('publication', { key: e.key, date: e.date, names: [e.name], engineNames: e.before ? [e.before.name] : [],
      roles: { legal: legalRoleClass(e.role), designation: e.role, engine: e.before?.role ?? e.newIdentity?.role },
      // A new allocation's UID is its ID at the calendar domain (shared/official-publication.js).
      identity: { officialId: e.officialId, eventId, icsUid: e.before?.icsUid ?? (e.newIdentity ? e.newIdentity.id + '@global-holiday-calendar' : null),
        ...(e.newIdentity ? { newEventId: e.newIdentity.id } : {}) },
      requires: ['officialId', 'eventId', 'icsUid'],
      // An event without a reviewed addition must be bound to an engine event.
      binding: e.before ? { date: e.before.date, name: e.before.name } : null, requiresBinding: !e.correctionId, ref: { correctionId: e.correctionId ?? null } });
  }).sort(byItem);
}
export function sourceItems(report) {
  const rows = [...report.matched.map(m => m.row), ...report.extra.map(m => m.row), ...report.ambiguous.map(m => m.row), ...report.exceptions];
  return rows.map(r => item('source', { date: r.date, names: [r.sourceName], dayPart: ['full-day-claim', 'full-day-conditional'].includes(r.kind) ? 'full' : 'part',
    ref: { locator: r.locator, kind: r.kind } })).sort(byItem);
}

// ---- Pairwise comparison -------------------------------------------------------
// Role readings are named fields: 'engine' (the date-holidays encoding or the
// reviewed expectation of it), 'legal' (the reviewed legal role) and 'claim'
// (a rule claim). Shared fields must agree; without a shared field the claim
// must agree with at least one reading, as in compareClaims.
export function roleConflict(p, q) {
  const shared = Object.keys(p).filter(k => Object.hasOwn(q, k));
  if (shared.length) return shared.some(k => p[k] !== q[k]);
  // The raw designation has its own vocabulary and is compared only with itself.
  const reading = r => Object.entries(r).filter(([k]) => k !== 'designation').map(([, v]) => v);
  const pv = reading(p), qv = reading(q);
  return pv.length > 0 && qv.length > 0 && !pv.some(v => qv.includes(v));
}
const brief = x => ({ key: x.key, date: x.date, name: x.names[0] });
export const IDENTITY_FIELDS = ['officialId', 'eventId', 'icsUid', 'newEventId'];
const valuesOf = v => v == null ? [] : Array.isArray(v) ? v : [v];
export function identityConflicts(a, b) {
  const out = [];
  for (const field of IDENTITY_FIELDS) {
    const p = valuesOf(a.identity[field]), q = valuesOf(b.identity[field]);
    // Several values are the IDs a build derives for one row (adopted ID plus retained legacy IDs).
    if (p.length && q.length) { if (!p.some(v => q.includes(v))) out.push({ field, a: a.identity[field], b: b.identity[field] }); }
    // A required identifier that is absent is a finding when the other side has one.
    else if ((p.length || q.length) && (a.requires.includes(field) && !p.length || b.requires.includes(field) && !q.length))
      out.push({ field, missing: p.length ? b.layer : a.layer, a: a.identity[field] ?? null, b: b.identity[field] ?? null });
  }
  for (const [pub, other] of [[a, b], [b, a]]) {
    if (pub.layer !== 'publication' || other.layer !== 'engine') continue;
    if (pub.binding && (pub.binding.date !== other.date || !other.names.includes(pub.binding.name)))
      out.push({ field: 'engineBinding', a: pub === a ? pub.binding : brief(other), b: pub === a ? brief(other) : pub.binding });
    else if (!pub.binding && pub.requiresBinding) out.push({ field: 'engineBinding', missing: 'publication', a: null, b: null });
  }
  return out;
}

/**
 * Compare two layers of one comparison unit in both directions. `elsewhere`
 * looks an unmatched item up in the other layer's other scopes (another path
 * or basis of the same year); a hit is a scope conflict, not a plain miss.
 */
export function compareLayers(A, B, { a, b, elsewhereInA = () => [], elsewhereInB = () => [] }) {
  const fa = A.filter(x => x.dayPart === 'full'), fb = B.filter(x => x.dayPart === 'full');
  const namesOf = (x, other) => other === 'engine' ? [...x.names, ...(x.engineNames ?? [])] : x.names;
  const { edges, reverse } = reciprocalEdges(fa.map(x => ({ date: x.date, names: namesOf(x, b) })), fb.map(x => { const n = namesOf(x, a); return { date: x.date, name: n[0], aliases: n.slice(1) }; }));
  const out = Object.fromEntries(FINDINGS.map(k => [k, []]));
  const matched = [], usedA = new Set(), usedB = new Set();
  fa.forEach((x, i) => {
    const es = edges[i];
    if (!es.length) return;
    usedA.add(i); es.forEach(j => usedB.add(j));
    if (es.length !== 1 || reverse[es[0]].length !== 1) { out.ambiguous.push({ a: brief(x), b: es.map(j => brief(fb[j])) }); return; }
    const y = fb[es[0]];
    matched.push({ a: brief(x), b: brief(y) });
    if (x.key && y.key && x.key !== y.key) out.key.push({ date: x.date, a: brief(x), b: brief(y) });
    if (roleConflict(x.roles, y.roles)) out.role.push({ date: x.date, a: { ...brief(x), roles: x.roles }, b: { ...brief(y), roles: y.roles } });
    const ids = identityConflicts(x, y);
    if (ids.length) out.identity.push({ date: x.date, a: brief(x), b: brief(y), fields: ids });
  });
  reverse.forEach((rs, j) => { if (rs.length > 1) usedB.add(j); });
  let restA = fa.filter((_, i) => !usedA.has(i)), restB = fb.filter((_, j) => !usedB.has(j));
  const pairOff = (keyOf, kind, describe) => {
    const ka = new Map(), kb = new Map();
    // One entry per item and key: case or spelling variants of one name
    // (Anzac Day / ANZAC Day) normalise to the same key and must not make an
    // item look ambiguous with itself. Different items stay ambiguous.
    for (const x of restA) for (const k of new Set(keyOf(x))) ka.set(k, [...(ka.get(k) ?? []), x]);
    for (const y of restB) for (const k of new Set(keyOf(y))) kb.set(k, [...(kb.get(k) ?? []), y]);
    const pa = new Set(), pb = new Set();
    for (const [k, xs] of [...ka].sort(([p], [q]) => order(p, q))) {
      const ys = kb.get(k);
      if (xs.length !== 1 || ys?.length !== 1 || pa.has(xs[0]) || pb.has(ys[0])) continue;
      pa.add(xs[0]); pb.add(ys[0]);
      out[kind(xs[0], ys[0])].push(describe(xs[0], ys[0]));
    }
    restA = restA.filter(x => !pa.has(x)); restB = restB.filter(y => !pb.has(y));
  };
  const differ = (x, y) => ({ a: brief(x), b: brief(y), nameDiffers: !x.names.some(n => y.names.map(nameKey).includes(nameKey(n))), dateDiffers: x.date !== y.date });
  // 1. Same stable key: a renamed or moved occurrence of the same holiday.
  pairOff(x => x.key ? [x.key] : [], (x, y) => x.date === y.date ? 'name' : 'date', differ);
  // 2. Same date, unique on both sides: a naming conflict.
  pairOff(x => [x.date], () => 'name', differ);
  // 3. Same name, unique on both sides: a date conflict.
  pairOff(x => x.names.map(nameKey), () => 'date', differ);
  for (const [rest, own, lookup] of [[restA, 'onlyInA', elsewhereInB], [restB, 'onlyInB', elsewhereInA]]) for (const x of rest) {
    const hits = lookup(x);
    if (hits.length) out.scope.push({ side: own === 'onlyInA' ? a : b, item: brief(x), foundIn: hits });
    else out[own].push(brief(x));
  }
  const exceptions = [...A, ...B].filter(x => x.dayPart !== 'full').map(x => ({ layer: x.layer, ...brief(x) }));
  return { a, b, counts: { a: fa.length, b: fb.length, matched: matched.length, ...Object.fromEntries(FINDINGS.map(k => [k, out[k].length])), exceptions: exceptions.length },
    matched, ...out, exceptions };
}

// ---- Units ---------------------------------------------------------------------
/** Read-only inputs; nothing here is written back. */
export function buildUnits({ evidence, regional, publication, rules, regionalReviews, sources = [] }) {
  validateRuleRegistry(rules, evidence);
  const units = new Map();
  const unit = (path, year, basis, country) => {
    const id = unitId({ path, year, basis });
    if (!units.has(id)) units.set(id, { path, year, basis, country, layers: {}, meta: {} });
    return units.get(id);
  };
  for (const s of evidence.scopes) {
    const u = unit(s.path, s.year, s.basis, s.country);
    u.layers.evidence = evidenceItems(s); u.meta.evidence = { scopeRef: 'official-evidence:' + s.id, comparisonPolicy: s.comparisonPolicy };
    const plan = publication.scopes.find(p => p.id === s.id);
    if (plan) { u.layers.publication = publicationItems(plan); u.meta.publication = { scopeId: plan.id }; }
  }
  for (const s of regional.scopes) {
    const u = unit(s.path, s.year, s.basis, s.country);
    u.layers['regional-evidence'] = evidenceItems(s, 'regional-evidence'); u.meta['regional-evidence'] = { scopeRef: 'regional-official-evidence:' + s.id, comparisonPolicy: s.comparisonPolicy };
  }
  for (const rs of rules.ruleSets) for (let y = rs.validYears.from; y <= rs.validYears.to; y++) {
    const u = unit(rs.path, y, rs.basis, rs.country);
    u.meta.rules = { ruleSetId: rs.id, version: rs.version, rulesSha256: rs.review.rulesSha256 };
    // An unevaluable year (for example an unreviewed cross-year observance) is
    // reported for review; the layer is absent, never guessed.
    try { u.layers.rules = ruleItems(evaluateRuleSet(rs, y)); } catch (error) { u.meta.rules.evaluationError = error.message; }
    u.declarations = (rs.discrepancies ?? []).filter(d => d.scopeRef === u.meta.evidence?.scopeRef);
  }
  const notCompared = [];
  for (const s of sources) {
    const u = units.get(unitId(s));
    check(u, 'acquired source without a matching evidence scope: ' + s.profileId);
    // One source layer per unit (sources arrive live captures first). A
    // further capture of the same scope is reported, never silently dropped.
    if (u.layers.source) { notCompared.push({ path: u.path, year: u.year, basis: u.basis, profileId: s.profileId, inputKind: s.inputKind, comparedProfileId: u.meta.source.profileId }); continue; }
    u.layers.source = s.items; u.meta.source = { profileId: s.profileId, snapshotSha256: s.snapshotSha256, inputKind: s.inputKind };
  }
  for (const u of units.values()) {
    let e = engineItems(u.path, u.year, u.basis);
    if (!e) { u.meta.engine = { unavailable: 'path not in engine catalog' }; continue; }
    // Where a publication exists, give engine rows the published identity the
    // build derives for them, so event IDs and UIDs can be compared.
    if (u.layers.publication && regionalReviews) {
      const ledger = publishedIdentityLedger(u.country, u.year, regionalReviews);
      e = e.map(x => { const id = engineIdentity(ledger, u.path, x.date, x.names[0]);
        return { ...x, identity: { eventId: id.eventId, icsUid: id.icsUid }, requires: ['eventId', 'icsUid'], ref: { ...x.ref, identityDerivation: id.derivation } }; });
    }
    u.layers.engine = e;
  }
  const out = [...units.values()].sort((p, q) => order(p.path, q.path) || p.year - q.year || order(p.basis, q.basis));
  out.notCompared = notCompared;
  return out;
}

function scopeFinder(units, unit, layer) {
  // Other scopes of the same layer in the same year: a different basis on the
  // same path, or the parent or a child path (any basis). Unrelated sibling
  // jurisdictions are never a scope explanation.
  const related = (p, q) => p === q || p.startsWith(q + '/') || q.startsWith(p + '/');
  const others = units.filter(u => u !== unit && u.year === unit.year && u.layers[layer] && related(u.path, unit.path));
  return x => others.filter(u => u.layers[layer].some(y => y.dayPart === 'full' && y.date === x.date && y.names.some(n => x.names.map(nameKey).includes(nameKey(n)))))
    .map(u => ({ path: u.path, basis: u.basis }));
}

function authorityFor(unit, a, b) {
  const pair = [a, b];
  if (pair.includes('evidence') && unit.meta.evidence.comparisonPolicy === 'reviewed') return 'reviewed-official-evidence';
  if (pair.some(l => ['evidence', 'regional-evidence', 'source'].includes(l))) return 'diagnostic-official-material';
  // Diagnostic evidence is not reviewed authority, also for pairs without it.
  if (unit.meta.evidence?.comparisonPolicy === 'reviewed') return 'reviewed-scope-without-official-layer-in-pair';
  return unit.meta.evidence || unit.meta['regional-evidence'] ? 'diagnostic-scope-without-official-layer-in-pair' : 'no-official-evidence-for-path-year';
}

function annotateDeclared(unit, result) {
  if (!unit.declarations?.length) return;
  const declared = (layer, x) => unit.declarations.find(d => d.key === x.key && d.date === x.date &&
    (layer === 'rules' ? ['extra', 'keyConflicts', 'roleConflicts'] : ['missing']).includes(d.finding));
  for (const kind of FINDINGS) for (const f of result[kind]) {
    const sides = kind === 'onlyInA' ? [[result.a, f]] : kind === 'onlyInB' ? [[result.b, f]] : kind === 'scope' ? [[f.side, f.item]] : [[result.a, f.a], [result.b, f.b]];
    const reasons = sides.flatMap(([layer, x]) => x && !Array.isArray(x) ? [declared(layer, x)?.reason].filter(Boolean) : []);
    if (reasons.length) f.declaredDiscrepancy = [...new Set(reasons)];
  }
}

export function compareUnit(unit, units) {
  const present = LAYERS.filter(l => unit.layers[l]);
  const pairs = [];
  for (let i = 0; i < present.length; i++) for (let j = i + 1; j < present.length; j++) {
    const a = present[i], b = present[j];
    const result = compareLayers(unit.layers[a], unit.layers[b], { a, b, elsewhereInA: scopeFinder(units, unit, a), elsewhereInB: scopeFinder(units, unit, b) });
    annotateDeclared(unit, result);
    const findings = FINDINGS.reduce((n, k) => n + result[k].length, 0);
    // No layer is presumed right: authority names the strongest material in
    // the pair, and every finding stays pending review.
    pairs.push({ ...result, authority: authorityFor(unit, a, b), findings, disposition: findings ? 'pending-review' : 'agrees' });
  }
  // `occurrences` counts holidays, not rows: an engine substitute row is the
  // observed date of a holiday already counted, so it is left out.
  const full = l => unit.layers[l].filter(x => x.dayPart === 'full');
  return { path: unit.path, year: unit.year, basis: unit.basis, layers: present, meta: unit.meta,
    counts: Object.fromEntries(present.map(l => [l, full(l).length])),
    occurrences: Object.fromEntries(present.map(l => [l, full(l).filter(x => !(l === 'engine' && x.roles.engine === 'substitute')).length])), pairs };
}

// ---- Volume ------------------------------------------------------------------
const isDrop = (prev, cur) => prev > 0 && cur < prev && (prev - cur >= VOLUME_DROP.minRows || (prev - cur) / prev >= VOLUME_DROP.minFraction);
/** Sudden volume loss against the previous year and, when given, a previous report. */
export function volumeAnomalies(results, previous = null) {
  const out = [];
  const series = new Map();
  for (const r of results) for (const [layer, n] of Object.entries(r.occurrences ?? r.counts)) {
    const k = [layer, r.path, r.basis].join('|');
    series.set(k, [...(series.get(k) ?? []), { year: r.year, n }]);
  }
  for (const [k, points] of [...series].sort(([p], [q]) => order(p, q))) {
    const [layer, path, basis] = k.split('|');
    points.sort((p, q) => p.year - q.year);
    for (let i = 1; i < points.length; i++) {
      if (points[i].year !== points[i - 1].year + 1) continue;
      if (isDrop(points[i - 1].n, points[i].n)) out.push({ kind: 'year-over-year-drop', layer, path, basis, year: points[i].year, previous: points[i - 1].n, current: points[i].n, disposition: 'pending-review' });
    }
  }
  // Same-year baseline: a layer with far fewer rows than the official evidence
  // of its own unit (rows, since evidence lists observed days as rows too).
  for (const r of results) {
    const base = r.counts.evidence;
    if (!base) continue;
    for (const [layer, n] of Object.entries(r.counts).sort(([x], [y]) => order(x, y))) if (layer !== 'evidence' && isDrop(base, n))
      out.push({ kind: 'below-official-baseline', layer, path: r.path, basis: r.basis, year: r.year, previous: base, current: n, baseline: 'evidence', disposition: 'pending-review' });
  }
  if (previous) {
    check(previous.schema === COMPARISON_SCHEMA && Array.isArray(previous.units), 'previous comparison report has the wrong schema');
    const now = new Map(results.map(r => [unitId(r), r]));
    for (const p of [...previous.units].sort((x, y) => order(unitId(x), unitId(y)))) {
      const r = now.get(unitId(p));
      for (const [layer, n] of Object.entries(p.counts).sort(([x], [y]) => order(x, y))) {
        const cur = r?.counts[layer];
        if (cur === undefined) out.push({ kind: 'layer-removed-since-previous-version', layer, path: p.path, basis: p.basis, year: p.year, previous: n, current: null, disposition: 'pending-review' });
        else if (isDrop(n, cur)) out.push({ kind: 'drop-since-previous-version', layer, path: p.path, basis: p.basis, year: p.year, previous: n, current: cur, disposition: 'pending-review' });
      }
    }
  }
  return out;
}

// ---- Source freshness and change ------------------------------------------------
const ageDays = (from, asOf) => dayNumber(asOf) - dayNumber(from);
/**
 * Stale and changed sources from the material H2.7A/B already keeps: review
 * dates, capture pointers (snapshot SHA-256, ETag, Last-Modified, change and
 * drift flags) and the evidence digest bound by the publication.
 */
export function sourceAnomalies({ evidence, regional, publication, rules, candidates, captures = [] }, { asOf, maxAgeDays = SOURCE_POLICY.maxAgeDays } = {}) {
  check(validCivilDate(asOf) && Number.isInteger(maxAgeDays) && maxAgeDays > 0, 'invalid source freshness policy');
  const out = [];
  const reviewed = (kind, id, checkedOn) => {
    if (!validCivilDate(checkedOn)) { out.push({ kind: 'missing-review-date', subject: kind, id, disposition: 'pending-review' }); return; }
    const age = ageDays(checkedOn, asOf);
    if (age < 0) out.push({ kind: 'review-date-in-future', subject: kind, id, checkedOn, asOf, disposition: 'pending-review' });
    else if (age > maxAgeDays) out.push({ kind: 'stale-review', subject: kind, id, checkedOn, ageDays: age, maxAgeDays, disposition: 'pending-review' });
  };
  for (const [id, s] of Object.entries(evidence.sources).sort(([p], [q]) => order(p, q))) reviewed('official-evidence-source', id, s.checkedOn);
  for (const [id, s] of Object.entries(regional.sources).sort(([p], [q]) => order(p, q))) reviewed('regional-evidence-source', id, s.checkedOn);
  for (const c of [...candidates].sort((p, q) => order(p.id, q.id))) if (c.status === 'approved-for-acquisition') reviewed('acquisition-review', c.id, c.review.checkedOn);
  for (const rs of rules.ruleSets) reviewed('rule-set-review', rs.id, rs.review.checkedOn);
  const current = evidenceDigest(evidence);
  if (publication.officialEvidenceSha256 !== current) out.push({ kind: 'evidence-changed-since-publication', subject: 'official-publication', published: publication.officialEvidenceSha256, current, disposition: 'pending-review' });
  for (const c of [...captures].sort((p, q) => order(p.inputKind + p.profileId, q.inputKind + q.profileId))) {
    const id = c.inputKind + ':' + c.profileId, meta = c.meta;
    if (c.integrityError) { out.push({ kind: 'capture-integrity-failure', subject: 'capture', id, error: c.integrityError, disposition: 'pending-review' }); continue; }
    if (meta.changed === true) out.push({ kind: 'content-changed', subject: 'capture', id, snapshotSha256: meta.sha256, lastContentChangeAt: meta.lastContentChangeAt, etag: meta.etag, lastModified: meta.lastModified, disposition: 'pending-review' });
    if (meta.sourceChanged === true) out.push({ kind: 'source-url-changed', subject: 'capture', id, disposition: 'pending-review' });
    if (meta.configChanged === true) out.push({ kind: 'configuration-changed', subject: 'capture', id, disposition: 'pending-review' });
    if (meta.drift?.status === 'review-required') out.push({ kind: 'acquisition-drift', subject: 'capture', id, flags: meta.drift.flags, disposition: 'pending-review' });
    const checked = typeof meta.checkedAt === 'string' ? meta.checkedAt.slice(0, 10) : null;
    if (!validCivilDate(checked)) out.push({ kind: 'missing-capture-time', subject: 'capture', id, disposition: 'pending-review' });
    else if (ageDays(checked, asOf) > maxAgeDays) out.push({ kind: 'stale-capture', subject: 'capture', id, checkedAt: meta.checkedAt, ageDays: ageDays(checked, asOf), maxAgeDays, disposition: 'pending-review' });
    else if (ageDays(checked, asOf) < 0) out.push({ kind: 'capture-time-in-future', subject: 'capture', id, checkedAt: meta.checkedAt, asOf, disposition: 'pending-review' });
  }
  return out;
}

/** Bind a capture pointer to its archived report; an integrity failure is a finding, not a crash. */
export function readCapture({ meta, reportBytes }, evidence) {
  const base = { inputKind: meta?.inputKind, profileId: meta?.profileId, meta };
  if (meta?.schema !== 'holiday-intelligence-capture-v1') return { ...base, integrityError: 'unknown capture schema' };
  if (!reportBytes || sha256(reportBytes) !== meta.reportSha256) return { ...base, integrityError: 'archived report does not match its SHA-256 pointer' };
  const report = JSON.parse(reportBytes.toString('utf8'));
  if (report.snapshotSha256 !== meta.sha256) return { ...base, integrityError: 'report bound to another snapshot' };
  const scope = evidence.scopes.find(s => 'official-evidence:' + s.id === report.scopeRef);
  if (!scope) return { ...base, integrityError: 'report scope is not an official-evidence scope' };
  return { ...base, source: { path: scope.path, year: scope.year, basis: scope.basis, profileId: meta.profileId, snapshotSha256: meta.sha256, inputKind: meta.inputKind, items: sourceItems(report) } };
}

/**
 * Read every capture pointer under a cache directory. Only a pointer that
 * does not exist is skipped; an unreadable or corrupt pointer becomes a
 * capture with an integrity error, so it is reported instead of vanishing.
 */
export async function readCaptureDirectory(cache, evidence) {
  const captures = [], absent = error => error?.code === 'ENOENT';
  for (const kind of ['live-http', 'source-projection']) {
    let ids = [];
    try { ids = await readdir(join(cache, kind)); } catch (error) { if (absent(error)) continue; throw error; }
    for (const id of ids.sort()) {
      let text;
      try { text = await readFile(join(cache, kind, id, 'last.json'), 'utf8'); }
      catch (error) {
        if (absent(error)) continue;
        captures.push({ inputKind: kind, profileId: id, meta: null, integrityError: 'unreadable capture pointer: ' + (error.code ?? error.message) });
        continue;
      }
      let meta;
      try { meta = JSON.parse(text); } catch { captures.push({ inputKind: kind, profileId: id, meta: null, integrityError: 'corrupt capture pointer JSON' }); continue; }
      if (!meta || typeof meta !== 'object' || typeof meta.reportSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(meta.reportSha256)) {
        captures.push({ inputKind: kind, profileId: id, meta, integrityError: 'capture pointer without a report SHA-256' }); continue;
      }
      let reportBytes = null;
      try { reportBytes = await readFile(join(cache, kind, id, 'reports', meta.reportSha256 + '.json')); } catch (error) { if (!absent(error)) throw error; }
      // The directory, not the pointer, names the capture in findings.
      const c = readCapture({ meta, reportBytes }, evidence);
      captures.push({ ...c, inputKind: kind, profileId: id });
    }
  }
  return captures;
}

// ---- Report ----------------------------------------------------------------------
export function compareAll(inputs, { asOf, previous = null, captures = [] } = {}) {
  // A live capture is compared before a projection of the same scope; then by profile.
  const rank = c => c.inputKind === 'live-http' ? 0 : 1;
  const usable = captures.filter(c => c.source).sort((p, q) => rank(p) - rank(q) || order(p.profileId, q.profileId));
  const units = buildUnits({ ...inputs, sources: usable.map(c => c.source) });
  const notCompared = units.notCompared.map(n => ({ kind: 'additional-capture-not-compared', subject: 'capture', ...n, disposition: 'pending-review' }));
  const results = units.map(u => compareUnit(u, units));
  const volume = volumeAnomalies(results, previous);
  const unevaluable = results.filter(r => r.meta.rules?.evaluationError).map(r => ({ kind: 'rule-evaluation-failure', path: r.path, year: r.year, basis: r.basis, ruleSetId: r.meta.rules.ruleSetId, error: r.meta.rules.evaluationError, disposition: 'pending-review' }));
  const sources = [...sourceAnomalies({ ...inputs, captures }, { asOf }), ...notCompared];
  const totals = {}, byAuthority = {};
  for (const r of results) for (const p of r.pairs) {
    const k = p.a + '~' + p.b;
    totals[k] ??= { units: 0, unitsWithFindings: 0, ...Object.fromEntries(FINDINGS.map(f => [f, 0])) };
    totals[k].units++; if (p.findings) totals[k].unitsWithFindings++;
    for (const f of FINDINGS) totals[k][f] += p[f].length;
    byAuthority[p.authority] = (byAuthority[p.authority] ?? 0) + p.findings;
  }
  const reviewedConflicts = results.flatMap(r => r.pairs.filter(p => p.authority === 'reviewed-official-evidence' && p.findings)
    .map(p => ({ path: r.path, year: r.year, basis: r.basis, pair: p.a + '~' + p.b, counts: Object.fromEntries(FINDINGS.filter(f => p[f].length).map(f => [f, p[f].length])) })));
  return {
    schema: COMPARISON_SCHEMA, disposition: 'diagnostic-only', automaticVerdict: 'none',
    rule: 'Findings are reported in both directions and stay pending review. No confidence score, no automatic correction, no publication change and no ID or UID allocation. Authority comes only from reviewed official evidence.',
    asOf, policy: { volumeDrop: VOLUME_DROP, source: { maxAgeDays: SOURCE_POLICY.maxAgeDays } },
    summary: { units: results.length, unitsByLayers: countBy(results.map(r => r.layers.join('+'))), pairsCompared: results.reduce((n, r) => n + r.pairs.length, 0),
      pairsWithFindings: results.reduce((n, r) => n + r.pairs.filter(p => p.findings).length, 0), findingsByAuthority: byAuthority,
      volumeAnomalies: volume.length, sourceAnomalies: sources.length, reviewedConflicts: reviewedConflicts.length, unevaluableRuleYears: unevaluable.length },
    totals, reviewedConflicts, volume, sources, unevaluable,
    units: results
  };
}
const countBy = xs => Object.fromEntries([...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())].sort(([p], [q]) => order(p, q)));
