// H2.7F candidate evidence/correction/publication changes. Offline and
// review-only: this module never writes dataset/config, never allocates an
// event ID or UID of its own and never decides that a finding is right. It
// turns selected H2.7D findings into the exact registry bytes the existing
// release system would need, derived with that system's own rules
// (official-evidence.mjs, official-publication.mjs and
// shared/official-publication.js), and refuses anything that would remove or
// rewrite a published identity, change a default basis, or bind an event to
// another path, basis or year. Applying a candidate is a separate, explicit,
// reviewed step (candidate-apply.mjs) behind the existing independent gates.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { validateEvidence, engineScopeRows, publishedScopeRows, compareScope, reconcileScope, digest } from '../lib/official-evidence.mjs';
import { indexOfficialPlans, buildOfficialPublication, officialUid } from '../../shared/official-publication.js';
import { patchJsonText, sameJson } from './json-text.mjs';
import { evaluateRuleSet } from './semantics.mjs';

export const CANDIDATE_SCHEMA = 'holiday-intelligence-publication-candidate-v1';
export const CONFIG_FILES = Object.freeze({
  evidence: 'dataset/config/official-evidence.json',
  corrections: 'dataset/config/official-corrections.json',
  publication: 'dataset/config/official-publication.json'
});
export const FILE_KEYS = Object.keys(CONFIG_FILES);
const ROLES = new Set(['nominal', 'observed', 'substitute', 'additional', 'citizens-holiday', 'one-off', 'announced']);
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const check = (ok, message) => { if (!ok) throw new Error(message); };
export const sha256 = text => createHash('sha256').update(text).digest('hex');
const hashed = (prefix, parts) => `${prefix}-${digest(parts)}`;
const officialIdFor = (scope, key) => hashed('of1', [scope.country, scope.path, scope.basis, scope.year, key]);
const tupleOf = s => ({ country: s.country, path: s.path, basis: s.basis, year: s.year });

/** The allocation official-publication.mjs requires for an unmatched reviewed addition. */
export function expectedNewIdentity(scope, event) {
  const officialId = officialIdFor(scope, event.key);
  return { id: 'ev1-' + officialId.slice(4), holidayKey: hashed('hk1', ['official', scope.country, scope.path, scope.basis, event.key]),
    occurrenceId: hashed('oc1', ['official', scope.country, scope.path, scope.basis, scope.year, event.key]),
    role: event.engineRole ?? (['substitute', 'observed'].includes(event.role) ? 'substitute' : 'nominal'), slot: 1 };
}

// ---- Findings ------------------------------------------------------------------
const brief = x => x ? { key: x.key ?? null, date: x.date, name: x.name } : null;
/** Stable fingerprint of one H2.7D finding: unit, pair, category and the items involved. */
export function findingFingerprint(unit, pair, category, entry) {
  const items = category === 'scope' ? { side: entry.side, item: brief(entry.item) }
    : entry.a || entry.b ? { a: brief(entry.a), b: brief(entry.b) } : { item: brief(entry) };
  // f2: the items are nested, so an item's own a/b fields can never replace the layer pair
  // (f1 spread them over `a` and `b`, so one difference seen in two pairs shared a fingerprint).
  return 'f2-' + digest({ path: unit.path, year: unit.year, basis: unit.basis, pair: [pair.a, pair.b], category, items }).slice(0, 24);
}
const exactScope = (evidence, unit) => evidence.scopes.filter(s => s.path === unit.path && s.year === unit.year && s.basis === unit.basis);

/** Every finding of a comparison report with its fingerprint and candidate eligibility. */
export function listFindings(report, evidence) {
  check(report?.schema === 'holiday-intelligence-layer-comparison-v1' && Array.isArray(report.units), 'not a layer comparison report');
  const out = [];
  for (const unit of report.units) for (const pair of unit.pairs) {
    if (!pair.findings) continue;
    for (const category of ['onlyInA', 'onlyInB', 'name', 'date', 'scope', 'key', 'role', 'identity', 'ambiguous']) {
      for (const entry of pair[category] ?? []) {
        out.push({ fingerprint: findingFingerprint(unit, pair, category, entry), unit: { path: unit.path, year: unit.year, basis: unit.basis },
          a: pair.a, b: pair.b, category, entry, authority: pair.authority, eligibility: eligibility(evidence, unit, pair, category, entry) });
      }
    }
  }
  // A fingerprint names exactly one finding; a collision fails closed instead of selecting the wrong one.
  const seen = new Map();
  for (const f of out) {
    check(!seen.has(f.fingerprint), `finding fingerprint collision ${f.fingerprint}: ${seen.get(f.fingerprint)} and ${f.a}~${f.b}/${f.category}`);
    seen.set(f.fingerprint, `${f.a}~${f.b}/${f.category}`);
  }
  return out;
}
function eligibility(evidence, unit, pair, category, entry) {
  const no = reason => ({ status: 'not-eligible', reason });
  const layers = [pair.a, pair.b];
  if (layers.includes('engine')) return no('the engine is not an authority; reviewed differences are recorded as corrections against evidence');
  if (!layers.includes('evidence')) return no('only reviewed official evidence can justify a publication change; compare this layer with evidence');
  const scopes = exactScope(evidence, unit);
  // No fallback to a parent path, another basis or another year.
  if (scopes.length !== 1 || scopes[0].comparisonPolicy !== 'reviewed') return no('no reviewed evidence scope for exactly this path, year and basis');
  const other = pair.a === 'evidence' ? pair.b : pair.a, otherSide = pair.a === 'evidence' ? 'b' : 'a';
  if (other === 'publication') return { status: 'eligible', kind: 'publication-sync', scopeId: scopes[0].id };
  if (!['source', 'rules'].includes(other)) return no(`no candidate rule for evidence~${other}`);
  const evidenceOnly = category === (otherSide === 'a' ? 'onlyInB' : 'onlyInA');
  const otherOnly = category === (otherSide === 'a' ? 'onlyInA' : 'onlyInB');
  if (evidenceOnly) return no('evidence is the authority; a row missing from rules or an acquired source is a rules or acquisition matter');
  if (otherOnly) return other === 'rules'
    ? { status: 'eligible', kind: 'evidence-addition', scopeId: scopes[0].id, requires: ['official source attestation at apply'] }
    : { status: 'needs-input', kind: 'evidence-addition', scopeId: scopes[0].id, requires: ['--key', '--role', 'official source attestation at apply'] };
  if (category === 'name' && entry[otherSide] && entry[otherSide === 'a' ? 'b' : 'a']?.key) {
    return { status: 'eligible', kind: 'evidence-alias', scopeId: scopes[0].id, requires: ['official source attestation at apply'] };
  }
  return no(`a ${category} difference changes an existing reviewed event; it can rebind a published identity and needs a manual review`);
}

/** Evidence operations for selected eligible findings. Rule rows are re-derived from the reviewed rule set. */
export function evidenceOpsFor(findings, { evidence, rules = null, overrides = {} }) {
  const ops = [], provenance = [];
  for (const f of findings) {
    const e = f.eligibility;
    check(e.status === 'eligible' || (e.status === 'needs-input' && overrides.key && overrides.role), `finding ${f.fingerprint} is ${e.status}${e.reason ? ': ' + e.reason : ''}`);
    const scope = evidence.scopes.find(s => s.id === e.scopeId);
    check(scope && sameJson(tupleOf(scope), { country: scope.country, ...f.unit }), `finding ${f.fingerprint} does not name its exact scope`);
    const otherSide = f.a === 'evidence' ? 'b' : 'a', other = f[otherSide];
    const at = { scopeId: scope.id, path: scope.path, year: scope.year, basis: scope.basis };
    provenance.push({ finding: f.fingerprint, pair: [f.a, f.b], category: f.category, authority: f.authority, kind: e.kind });
    if (e.kind === 'publication-sync') continue;
    if (e.kind === 'evidence-alias') {
      const x = f.entry[otherSide], ev = f.entry[otherSide === 'a' ? 'b' : 'a'];
      ops.push({ op: 'add-alias', ...at, key: ev.key, alias: x.name, from: other });
      continue;
    }
    const item = f.entry;
    if (other === 'rules') {
      check(rules, 'rule registry required to derive an addition from a rule finding');
      const rs = rules.ruleSets.find(r => r.path === scope.path && r.basis === scope.basis && r.scopeRefs.includes('official-evidence:' + scope.id));
      check(rs, `no rule set bound to ${scope.id}`);
      const claim = evaluateRuleSet(rs, scope.year).find(c => c.rows.some(r => r.key === item.key && r.date === item.date));
      const row = claim?.rows.find(r => r.key === item.key && r.date === item.date);
      check(row, `rule row ${item.key} ${item.date} not reproduced by ${rs.id}`);
      const name = row.names.en ?? Object.values(row.names)[0];
      const role = overrides.role ?? (claim.designation === 'one-off' ? 'one-off' : row.dateRole);
      ops.push({ op: 'add-event', ...at, event: { key: overrides.key ?? row.key, date: row.date, name,
        aliases: [...new Set([name, ...row.aliases.map(a => a.text)])], role }, from: 'rules', ruleSetId: rs.id, claimId: claim.claimId });
    } else {
      ops.push({ op: 'add-event', ...at, event: { key: overrides.key, date: item.date, name: item.name, aliases: [item.name], role: overrides.role }, from: 'source' });
    }
  }
  return { ops, provenance };
}

// ---- Evidence operations -------------------------------------------------------------
function applyEvidenceOps(base, ops) {
  const after = structuredClone(base), edits = [];
  const inserts = new Map();
  for (const op of ops) {
    const si = after.scopes.findIndex(s => s.id === op.scopeId), scope = after.scopes[si];
    check(scope, `unknown evidence scope ${op.scopeId}`);
    // Exact tuple only: an operation never moves to another basis, path or year.
    check(scope.path === op.path && scope.year === op.year && scope.basis === op.basis, `operation does not match the exact scope tuple of ${op.scopeId} (no cross-basis or cross-year fallback)`);
    check(scope.comparisonPolicy === 'reviewed', `evidence scope ${scope.id} is not reviewed`);
    if (op.op === 'add-alias') {
      const ei = scope.events.findIndex(e => e.key === op.key);
      check(ei >= 0, `unknown evidence event ${scope.id}/${op.key}`);
      check(typeof op.alias === 'string' && op.alias.trim() === op.alias && op.alias && !scope.events[ei].aliases.includes(op.alias), `invalid or existing alias for ${scope.id}/${op.key}`);
      scope.events[ei].aliases.push(op.alias);
      edits.push({ op: 'replace', path: ['scopes', si, 'events', ei, 'aliases'], value: scope.events[ei].aliases });
    } else if (op.op === 'add-event') {
      const e = op.event;
      check(e && KEY.test(e.key ?? '') && !scope.events.some(x => x.key === e.key), `invalid or duplicate evidence key ${scope.id}/${e?.key}`);
      check(typeof e.date === 'string' && e.date.startsWith(scope.year + '-'), `event date outside the scope year ${scope.id} (no cross-year fallback)`);
      check(ROLES.has(e.role), `invalid evidence role ${e.role}`);
      const index = scope.events.findIndex(x => x.date > e.date);
      const at = index < 0 ? scope.events.length : index;
      const list = inserts.get(si) ?? new Map();
      // Base index in the unmodified array, so several insertions stay in order.
      const baseIndex = base.scopes[si].events.findIndex(x => x.date > e.date);
      const k = baseIndex < 0 ? base.scopes[si].events.length : baseIndex;
      list.set(k, [...(list.get(k) ?? []), e]); inserts.set(si, list);
      scope.events.splice(at, 0, e);
    } else check(false, `unknown evidence operation ${op.op}`);
  }
  for (const [si, list] of inserts) for (const [index, values] of list) edits.push({ op: 'insert-item', path: ['scopes', si, 'events'], index, values });
  return { after, edits };
}

// ---- Publication planner ---------------------------------------------------------------
/** Derive the correction and publication registries that reviewed evidence
 * requires, keeping every existing decision, event, exclusion, ID and UID.
 * Returns the edits plus `blocked` reasons for anything that would remove or
 * rewrite an existing identity. Runs over every reviewed scope, so an
 * unchanged scope must reproduce the committed registry exactly. */
export function planPublication(evidence, corrections, publication, ctx, { reason }) {
  const blocked = [], cEdits = [], pEdits = [], identities = [], affected = new Map();
  const after = { corrections: structuredClone(corrections), publication: structuredClone(publication) };
  const decisions = after.corrections.decisions, plans = after.publication.scopes;
  const block = (scopeId, why) => blocked.push({ scopeId, reason: why });
  const touch = (scope, change) => {
    const a = affected.get(scope.id) ?? { scopeId: scope.id, ...tupleOf(scope), changes: [] };
    a.changes.push(change); affected.set(scope.id, a);
  };
  const reviewed = evidence.scopes.filter(s => s.comparisonPolicy === 'reviewed');
  for (const plan of publication.scopes) {
    const scope = reviewed.find(s => s.id === plan.id);
    if (!scope) block(plan.id, 'published scope is no longer reviewed evidence: removing a publication is not a candidate');
    else if (!sameJson(tupleOf(plan), tupleOf(scope))) block(plan.id, 'published scope would move to another country, path, basis or year');
  }
  const usedDecisions = new Set(), newDecisions = [], newPlans = [];
  const decisionIds = new Set(decisions.map(d => d.id));
  for (const scope of reviewed) {
    const engine = ctx.engineRows(scope), published = ctx.publishedRows(scope);
    // Exact rows only: the providers select this path and year; assert it.
    check(engine.every(r => r.path === scope.path && r.date.startsWith(scope.year + '-')), `engine rows outside ${scope.id}`);
    check(published.every(r => r.date.startsWith(scope.year + '-')), `published rows outside ${scope.id}`);
    const cmpE = compareScope(scope, engine), cmpP = compareScope(scope, published);
    if (cmpE.ambiguous.length || cmpP.ambiguous.length) { block(scope.id, 'ambiguous engine or published match'); continue; }
    const keys = list => list.map(e => e.key).sort().join('|');
    if (keys(cmpE.missing) !== keys(cmpP.missing) || cmpE.extra.length !== cmpP.extra.length) { block(scope.id, 'engine rows and the published snapshot disagree for this scope'); continue; }
    const pi = plans.findIndex(p => p.id === scope.id), plan = pi >= 0 ? plans[pi] : null;
    const target = [];
    // Events.
    const matchedP = new Map(cmpP.matched.map(m => [m.event.key, m.row]));
    for (const event of scope.events) {
      const officialId = officialIdFor(scope, event.key);
      const row = matchedP.get(event.key);
      let entry;
      if (row) {
        entry = { key: event.key, officialId, name: event.name, date: event.date, role: event.role,
          before: { id: row.id, date: row.date, name: row.name, role: row.role, icsUid: row.icsUid }, correctionId: null };
        // An engine update can move an event to another row; its published UID and name stay.
        const kept = plan?.events.find(e => e.key === event.key && e.before?.id === row.id);
        for (const field of ['retainedUid', 'retainedName']) if (kept?.[field]) entry[field] = kept[field];
      } else {
        const existing = decisions.find(d => d.scopeId === scope.id && d.action === 'add-to-scope' && d.eventKey === event.key);
        const want = { key: event.key, date: event.date, name: event.name, role: event.role };
        let id = existing?.id;
        if (existing) {
          usedDecisions.add(existing.id);
          if (!sameJson(existing.after, want)) {
            if (existing.after.date !== want.date) { block(scope.id, `reviewed addition ${existing.id} would move to another date`); continue; }
            const di = decisions.indexOf(existing);
            existing.after = want; cEdits.push({ op: 'replace', path: ['decisions', di, 'after'], value: want });
            touch(scope, { kind: 'correction-updated', correctionId: id });
          }
        } else {
          id = `${scope.id}-add-${event.key}`;
          if (decisionIds.has(id)) { block(scope.id, `correction ID conflict: ${id}`); continue; }
          decisionIds.add(id); usedDecisions.add(id);
          const d = { id, scopeId: scope.id, action: 'add-to-scope', eventKey: event.key, after: want, reason, sourceIds: [...scope.sourceIds] };
          newDecisions.push(d); touch(scope, { kind: 'correction-added', correctionId: id, action: 'add-to-scope' });
        }
        entry = { key: event.key, officialId, name: event.name, date: event.date, role: event.role, before: null, correctionId: id, newIdentity: expectedNewIdentity(scope, event) };
      }
      target.push(entry);
    }
    // Exclusions: pair each unexplained published row with its engine candidate.
    const targetExclusions = [];
    for (const pub of cmpP.extra) {
      const pubTuple = { id: pub.id, date: pub.date, name: pub.name, role: pub.role, icsUid: pub.icsUid };
      const pairs = cmpE.extra.filter(r => r.date === pub.date && r.name === pub.name && r.role === pub.role);
      if (pairs.length !== 1) { block(scope.id, `published row ${pub.id} has no unique engine candidate`); continue; }
      const row = pairs[0];
      let d = decisions.find(x => x.scopeId === scope.id && x.action === 'exclude-from-scope' && x.before.id === row.id);
      if (d) usedDecisions.add(d.id);
      else {
        const id = `${scope.id}-exclude-${row.date.slice(5)}`;
        if (decisionIds.has(id)) { block(scope.id, `correction ID conflict: ${id}`); continue; }
        decisionIds.add(id); usedDecisions.add(id);
        d = { id, scopeId: scope.id, action: 'exclude-from-scope', before: { id: row.id, date: row.date, name: row.name, sourceKey: row.sourceKey,
          providerType: row.providerType, role: row.role, path: row.path }, reason, sourceIds: [...scope.sourceIds] };
        newDecisions.push(d); touch(scope, { kind: 'correction-added', correctionId: id, action: 'exclude-from-scope' });
      }
      targetExclusions.push({ before: pubTuple, correctionId: d.id, reason: d.reason });
    }
    const meta = { id: scope.id, country: scope.country, year: scope.year, path: scope.path, basis: scope.basis, verification: scope.verification,
      scopeNote: scope.scopeNote, sourceIds: [...scope.sourceIds], ...(scope.namePolicy ? { namePolicy: scope.namePolicy } : {}),
      ...(scope.countryInventory ? { countryInventory: scope.countryInventory } : {}) };
    if (!plan) {
      const fresh = { ...meta, events: target, exclusions: targetExclusions };
      newPlans.push(fresh); touch(scope, { kind: 'scope-published' });
      for (const e of target) identities.push(identityRow(scope, e, null));
      for (const x of targetExclusions) identities.push({ ...tupleOf(scope), scopeId: scope.id, key: null, name: x.before.name, date: x.before.date,
        officialId: null, old: null, new: { eventId: x.before.id, icsUid: x.before.icsUid }, status: 'excluded-retained' });
      continue;
    }
    // Existing plan: retain every entry; only add, or update names/roles of bound entries.
    for (const field of ['verification', 'scopeNote', 'sourceIds', 'namePolicy', 'countryInventory']) {
      if (sameJson(plan[field], meta[field])) continue;
      if (meta[field] === undefined) { block(scope.id, `publication ${field} would be removed`); continue; }
      if (plan[field] === undefined) pEdits.push({ op: 'add-member', path: ['scopes', pi], key: field, value: meta[field] });
      else pEdits.push({ op: 'replace', path: ['scopes', pi, field], value: meta[field] });
      plan[field] = meta[field]; touch(scope, { kind: 'metadata', field });
    }
    const byKey = new Map(target.map(e => [e.key, e]));
    for (const [ei, old] of plan.events.entries()) {
      const next = byKey.get(old.key);
      if (!next) { block(scope.id, `published official event ${old.key} (${old.officialId}) would be removed`); continue; }
      byKey.delete(old.key);
      const oldIdentity = { retainedUid: old.retainedUid ?? null, retainedName: old.retainedName ?? null, before: old.before ?? null, correctionId: old.correctionId, newIdentity: old.newIdentity ?? null, officialId: old.officialId };
      const newIdentity = { retainedUid: next.retainedUid ?? null, retainedName: next.retainedName ?? null, before: next.before, correctionId: next.correctionId, newIdentity: next.newIdentity ?? null, officialId: next.officialId };
      if (!sameJson(oldIdentity, newIdentity)) { block(scope.id, `published identity of ${old.key} would change`); continue; }
      for (const field of ['name', 'date', 'role']) if (old[field] !== next[field]) {
        if (field === 'date') { block(scope.id, `published event ${old.key} would move to another date`); continue; }
        pEdits.push({ op: 'replace', path: ['scopes', pi, 'events', ei, field], value: next[field] });
        old[field] = next[field]; touch(scope, { kind: 'event-updated', key: old.key, field });
      }
      identities.push(identityRow(scope, next, old));
    }
    const additions = [...byKey.values()];
    if (additions.length) {
      const grouped = new Map();
      for (const e of additions) {
        const i = plan.events.findIndex(x => x.date > e.date), index = i < 0 ? plan.events.length : i;
        grouped.set(index, [...(grouped.get(index) ?? []), e]);
      }
      for (const [index, values] of grouped) pEdits.push({ op: 'insert-item', path: ['scopes', pi, 'events'], index, values });
      const placed = [...plan.events];
      for (const [index, values] of [...grouped].sort((a, b) => b[0] - a[0])) placed.splice(index, 0, ...values);
      plan.events = placed;
      for (const e of additions) { identities.push(identityRow(scope, e, null)); touch(scope, { kind: 'event-added', key: e.key, binding: e.before ? 'existing-row' : 'new-allocation' }); }
    }
    for (const x of plan.exclusions) {
      if (!targetExclusions.some(t => t.correctionId === x.correctionId && sameJson(t.before, x.before))) block(scope.id, `published exclusion ${x.correctionId} would be removed or rebound`);
    }
    const freshExclusions = targetExclusions.filter(t => !plan.exclusions.some(x => x.correctionId === t.correctionId));
    if (freshExclusions.length) {
      if (plan.exclusions.length) pEdits.push({ op: 'insert-item', path: ['scopes', pi, 'exclusions'], index: plan.exclusions.length, values: freshExclusions });
      else pEdits.push({ op: 'replace', path: ['scopes', pi, 'exclusions'], value: freshExclusions });
      plan.exclusions = [...plan.exclusions, ...freshExclusions];
      for (const x of freshExclusions) {
        identities.push({ ...tupleOf(scope), scopeId: scope.id, key: null, name: x.before.name, date: x.before.date, officialId: null,
          old: { eventId: x.before.id, icsUid: x.before.icsUid }, new: { eventId: x.before.id, icsUid: x.before.icsUid }, status: 'excluded-retained' });
        touch(scope, { kind: 'exclusion-added', correctionId: x.correctionId });
      }
    }
  }
  for (const d of decisions) if (!usedDecisions.has(d.id)) block(d.scopeId, `existing correction ${d.id} would become stale; removing it can retire a published identity`);
  if (newDecisions.length) { cEdits.push({ op: 'insert-item', path: ['decisions'], index: decisions.length, values: newDecisions }); decisions.push(...newDecisions); }
  if (newPlans.length) { pEdits.push({ op: 'insert-item', path: ['scopes'], index: plans.length, values: newPlans }); plans.push(...newPlans); }
  // Stable defaults: existing entries are never changed or removed.
  const defaults = evidence.defaultScopes ?? {}, current = publication.defaultScopes ?? {};
  for (const [k, v] of Object.entries(current)) if (defaults[k] !== v) block(null, `default official scope ${k} would change from ${v} to ${defaults[k] ?? 'none'}`);
  for (const [k, v] of Object.entries(defaults)) if (!Object.hasOwn(current, k)) {
    pEdits.push(Object.keys(current).length ? { op: 'add-member', path: ['defaultScopes'], key: k, value: v } : { op: 'replace', path: ['defaultScopes'], value: defaults });
    after.publication.defaultScopes = { ...after.publication.defaultScopes, [k]: v };
  }
  // Reference catalog: exactly the sources the plans cite, copied from evidence.
  const cited = new Set(plans.flatMap(p => p.sourceIds));
  for (const id of Object.keys(publication.sources)) if (!cited.has(id)) block(null, `publication reference ${id} would become unused`);
  for (const id of cited) {
    const src = evidence.sources[id];
    if (!src) { block(null, `unknown evidence source ${id}`); continue; }
    const want = { authority: src.authority, url: src.url, document: src.document };
    if (!publication.sources[id]) { pEdits.push({ op: 'add-member', path: ['sources'], key: id, value: want }); after.publication.sources[id] = want; }
    else if (!sameJson(publication.sources[id], want)) { pEdits.push({ op: 'replace', path: ['sources', id], value: want }); after.publication.sources[id] = want; }
  }
  return { after, edits: { corrections: cEdits, publication: pEdits }, identities, affected: [...affected.values()], blocked };
}
function identityRow(scope, next, old) {
  const ids = e => e ? { eventId: e.before?.id ?? e.newIdentity.id, icsUid: officialUid(e) } : null;
  const status = old ? 'retained' : next.before ? 'bound-existing-row' : 'new-allocation';
  return { ...tupleOf(scope), scopeId: scope.id, key: next.key, name: next.name, date: next.date, officialId: next.officialId, old: ids(old), new: ids(next), status };
}

// ---- Independent constraints -----------------------------------------------------
/** Every published scope, event, exclusion, ID, UID and default of `base` must survive unchanged in `after`. */
export function identityRetentionViolations(base, after) {
  const out = [];
  for (const plan of base.scopes) {
    const next = after.scopes.find(p => p.id === plan.id);
    if (!next) { out.push(`scope ${plan.id} removed`); continue; }
    if (!sameJson(tupleOf(plan), tupleOf(next))) out.push(`scope ${plan.id} moved to another path, basis or year`);
    for (const e of plan.events) {
      const n = next.events.find(x => x.key === e.key);
      if (!n) { out.push(`event ${plan.id}/${e.key} removed`); continue; }
      for (const field of ['officialId', 'date', 'before', 'retainedUid', 'retainedName', 'correctionId', 'newIdentity']) if (!sameJson(e[field] ?? null, n[field] ?? null)) out.push(`event ${plan.id}/${e.key} ${field} changed`);
    }
    for (const x of plan.exclusions) if (!next.exclusions.some(n => sameJson(n.before, x.before) && n.correctionId === x.correctionId)) out.push(`exclusion ${plan.id}/${x.correctionId} removed or rebound`);
  }
  for (const [k, v] of Object.entries(base.defaultScopes ?? {})) if ((after.defaultScopes ?? {})[k] !== v) out.push(`default scope ${k} changed`);
  const ids = new Map();
  for (const plan of after.scopes) for (const e of plan.events) {
    const id = e.before?.id ?? e.newIdentity?.id, uid = e.before || e.newIdentity ? officialUid(e) : null;
    if (e.newIdentity && e.newIdentity.id !== 'ev1-' + e.officialId.slice(4)) out.push(`event ${plan.id}/${e.key} new identity is not derived from its official ID`);
    const k = `${plan.country}/${plan.year}/${uid}`;
    if (e.newIdentity && ids.has(k) && ids.get(k) !== id) out.push(`UID ${uid} reused`);
    ids.set(k, id);
  }
  return out;
}
/** Each published scope matches exactly one reviewed evidence scope tuple, and every date is in its year. */
export function bindingViolations(evidence, publication) {
  const out = [];
  for (const plan of publication.scopes) {
    const scope = evidence.scopes.find(s => s.id === plan.id);
    if (!scope || scope.comparisonPolicy !== 'reviewed' || !sameJson(tupleOf(scope), tupleOf(plan))) { out.push(`scope ${plan.id} is not bound to its exact reviewed evidence tuple`); continue; }
    for (const e of plan.events) {
      if (!e.date.startsWith(plan.year + '-') || (e.before && e.before.date !== e.date)) out.push(`event ${plan.id}/${e.key} is bound across years or dates`);
      if (e.officialId !== officialIdFor(scope, e.key)) out.push(`event ${plan.id}/${e.key} official ID is not derived from its exact tuple`);
    }
  }
  return out;
}

// ---- Candidate generation ----------------------------------------------------------------
const DEFAULT_REASON = 'Reviewed official evidence lists this scope change; H2.7F candidate derived from the evidence registry and applied only after deliberate review.';

/**
 * Generate a candidate from the current registry texts and evidence operations.
 * Deterministic: the same inputs give byte-identical output, which is how the
 * apply step detects tampering.
 */
export function generateCandidate({ texts, ops = [], provenance = [], ctx, revision = null, reason = DEFAULT_REASON }) {
  const base = Object.fromEntries(FILE_KEYS.map(k => [k, JSON.parse(texts[k])]));
  const baseSha = Object.fromEntries(FILE_KEYS.map(k => [k, sha256(texts[k])]));
  // Everything that changes the output bytes is in the seed, so a different reason or revision is a different candidate.
  const seed = digest({ base: baseSha, ops, reason, revision });
  const blocked = [];
  let evidence = base.evidence, evidenceEdits = [];
  try { ({ after: evidence, edits: evidenceEdits } = applyEvidenceOps(base.evidence, ops)); }
  catch (error) { blocked.push({ scopeId: null, reason: error.message }); }
  if (ops.length && !blocked.length) {
    const version = revision ?? `h2-7f-${seed.slice(0, 12)}`;
    check(KEY.test(version) && version !== base.evidence.version, 'candidate evidence version must be a new key');
    evidence.version = version; evidenceEdits.push({ op: 'replace', path: ['version'], value: version });
  }
  const plan = blocked.length ? null : planPublication(evidence, base.corrections, base.publication, ctx, { reason });
  if (plan) {
    blocked.push(...plan.blocked);
    for (const op of ops) {
      let a = plan.affected.find(x => x.scopeId === op.scopeId);
      if (!a) { a = { scopeId: op.scopeId, country: evidence.scopes.find(s => s.id === op.scopeId).country, path: op.path, basis: op.basis, year: op.year, changes: [] }; plan.affected.push(a); }
      a.changes.unshift({ kind: 'evidence-' + op.op, key: op.key ?? op.event?.key, from: op.from });
    }
  }
  const manifest = { schema: CANDIDATE_SCHEMA, id: 'c1-' + seed.slice(0, 20), kind: ops.length ? 'evidence-and-publication' : 'publication-sync',
    disposition: 'pending-review', automaticVerdict: 'none', provenance, evidenceOps: ops, correctionReason: reason, revisionOverride: revision, revision: null,
    base: baseSha, after: null, affected: plan?.affected ?? [], identities: (plan?.identities ?? []).filter(r => plan.affected.some(a => a.scopeId === r.scopeId)),
    constraints: null, blocked, reviewRequirements: [], status: null };
  if (blocked.length) return { manifest: { ...manifest, status: 'blocked' }, files: null };
  const { corrections, publication } = plan.after;
  // Bind the digests exactly as the validators recompute them.
  const cEdits = [...plan.edits.corrections], pEdits = [...plan.edits.publication];
  const setTop = (obj, edits, field, value) => { if (obj[field] !== value) { obj[field] = value; edits.push({ op: 'replace', path: [field], value }); } };
  setTop(corrections, cEdits, 'evidenceVersion', evidence.version);
  setTop(corrections, cEdits, 'officialEvidenceSha256', digest(evidence));
  setTop(publication, pEdits, 'officialEvidenceSha256', digest(evidence));
  setTop(publication, pEdits, 'correctionsSha256', digest(corrections));
  const contentChanged = !sameJson(publication, base.publication);
  if (contentChanged) setTop(publication, pEdits, 'revision', evidence.version);
  const after = { evidence, corrections, publication };
  if (FILE_KEYS.every(k => sameJson(after[k], base[k]))) return { manifest: { ...manifest, status: 'no-change' }, files: null };
  if (publication.revision === base.publication.revision) blocked.push({ scopeId: null, reason: 'publication content changes but the evidence version (publication revision) did not' });
  // Self-checks with the release system's own validators and projection.
  const constraints = {};
  const run = (name, fn) => { try { const r = fn(); constraints[name] = r?.length ? { ok: false, violations: r } : { ok: true }; } catch (error) { constraints[name] = { ok: false, violations: [error.message] }; } };
  run('evidence-and-corrections-valid', () => { validateEvidence(evidence, corrections); });
  run('default-groups-valid', () => { indexOfficialPlans(publication); });
  run('identity-retention', () => identityRetentionViolations(base.publication, publication));
  run('exact-scope-binding', () => bindingViolations(evidence, publication));
  run('affected-scopes-reconcile', () => {
    const bad = [];
    for (const a of plan.affected) {
      const scope = evidence.scopes.find(s => s.id === a.scopeId);
      const result = reconcileScope(scope, ctx.engineRows(scope), corrections.decisions.filter(d => d.scopeId === scope.id));
      if (result.state !== 'scope-reconciled') bad.push(`${scope.id}: ${result.state}`);
    }
    return bad;
  });
  run('build-projection-and-uid-collisions', () => {
    const bad = [];
    for (const key of new Set(plan.affected.map(a => `${a.country}/${a.year}`))) {
      const [country, year] = key.split('/');
      const shard = ctx.publicShard(country, Number(year));
      const projected = buildOfficialPublication(shard, publication);
      const historical = new Set([...shard.holidays, ...(shard.regionalLedger?.records ?? [])].flatMap(r => [r.id, r.icsUid]));
      for (const s of projected?.scopes ?? []) for (const id of s.additions) {
        const wasPublished = base.publication.scopes.some(p => p.id === s.id && p.events.some(e => e.newIdentity?.id === id));
        if (!wasPublished && (historical.has(id) || historical.has(id + '@global-holiday-calendar'))) bad.push(`new allocation ${id} collides with a historical ID/UID`);
      }
    }
    return bad;
  });
  for (const [name, r] of Object.entries(constraints)) if (!r.ok) blocked.push({ scopeId: null, reason: `${name}: ${r.violations.join('; ')}` });
  if (blocked.length) return { manifest: { ...manifest, constraints, status: 'blocked' }, files: null };
  const files = {
    evidence: evidenceEdits.length ? patchJsonText(texts.evidence, evidenceEdits, evidence) : texts.evidence,
    corrections: patchJsonText(texts.corrections, cEdits, corrections),
    publication: patchJsonText(texts.publication, pEdits, publication)
  };
  const citeable = [...new Set(plan.affected.flatMap(a => evidence.scopes.find(s => s.id === a.scopeId).sourceIds))].sort();
  return { manifest: { ...manifest, revision: publication.revision, after: Object.fromEntries(FILE_KEYS.map(k => [k, sha256(files[k])])), constraints,
    citeableSources: citeable,
    reviewRequirements: [
      'read every hunk of patch.diff against the cited official sources',
      ...(ops.length ? ['attest at apply which cited official source confirms the evidence change (--attest-source)'] : []),
      'apply only with run.mjs apply-candidate, which re-derives the files and runs every independent release gate'
    ], status: 'ready' }, files };
}

// ---- Baseline providers ---------------------------------------------------------------------
/** Engine and published rows for exact scopes, read from a verified build (public data + identity evidence). */
export async function loadBaseline({ publicData, cache, evidence }) {
  const wanted = new Set(evidence.scopes.map(s => `${s.country}/${s.year}`));
  const identity = new Map(), publicShards = new Map();
  const path = join(cache, 'identity-candidates.jsonl'), hash = createHash('sha256');
  const stream = createReadStream(path);
  stream.on('data', chunk => hash.update(chunk));
  for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
    const shard = JSON.parse(line), k = `${shard.country}/${shard.year}`;
    if (wanted.has(k)) identity.set(k, shard);
  }
  const identitySha256 = hash.digest('hex');
  const shardFor = async (country, year) => {
    const k = `${country}/${year}`;
    if (!publicShards.has(k)) publicShards.set(k, JSON.parse(await readFile(join(publicData, 'holidays', country, `${year}.json`), 'utf8')));
    return publicShards.get(k);
  };
  for (const k of wanted) { const [c, y] = k.split('/'); await shardFor(c, Number(y)); }
  const manifest = JSON.parse(await readFile(join(publicData, 'manifest.json'), 'utf8'));
  const get = (map, scope) => { const v = map.get(`${scope.country}/${scope.year}`); check(v, `baseline lacks ${scope.country}/${scope.year}`); return v; };
  return {
    identitySha256, manifest,
    engineRows: scope => engineScopeRows(get(identity, scope), scope),
    publishedRows: scope => publishedScopeRows(get(publicShards, scope), scope),
    publicShard: (country, year) => get(publicShards, { country, year })
  };
}
