// H2.3-A: independent, offline official scope reconciliation. Never mutates
// the source engine graph, v3 published rows, regional release gate or UIDs.
import { createHash } from 'node:crypto';

export const EVIDENCE_SCHEMA = 'global-holiday-official-evidence-v1';
export const REVIEW_SCHEMA = 'global-holiday-official-corrections-v1';
export const AUDIT_SCHEMA = 'global-holiday-official-scope-audit-v1';
const fail = message => { throw new Error(message); };
const assert = (condition, message) => { if (!condition) fail(message); };
const text = v => typeof v === 'string' && v.trim() === v && v.length > 0;
const key = v => text(v) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
const yearOk = y => Number.isInteger(y) && y >= 2015 && y <= 2035;
const unique = values => Array.isArray(values) && new Set(values).size === values.length;
const validDate = (d, y) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number(d.slice(0, 4)) === y && Number.isFinite(Date.parse(`${d}T00:00:00Z`)) &&
  new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const pathOk = (path, country) => typeof path === 'string' && new RegExp(`^${country}(?:/[A-Z0-9_-]+){0,2}$`).test(path);
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byEvent = (a, b) => order(a.date, b.date) || order(a.key ?? a.id, b.key ?? b.id);
const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
export const digest = v => createHash('sha256').update(typeof v === 'string' ? v : canonical(v)).digest('hex');
const idFor = (scope, event) => `of1-${digest([scope.country, scope.path, scope.basis, scope.year, event.key])}`;
const BASIS = new Set(['national-statutory', 'regional-bank', 'regional-statutory', 'regional-state-employee', 'federal-observed',
  'federal-entitlement-nominal', 'central-delhi-offices', 'printing-press-delhi']);
const ROLES = new Set(['nominal', 'observed', 'substitute', 'additional', 'citizens-holiday', 'one-off', 'announced']);
const CONFIRMATION = new Set(['official-confirmed', 'official-rule-derived', 'official-announced']);
const CANDIDATE_ID = /^ev1-[a-f0-9]{64}$/;
const sourceReferences = (ids, catalog) => unique(ids) && ids.length > 0 && ids.every(id => Object.hasOwn(catalog, id));

/** Validate civil-date evidence, exact paths, coverage semantics and review provenance. */
export function validateEvidence(evidence, corrections) {
  assert(evidence?.schema === EVIDENCE_SCHEMA && key(evidence.version) && evidence.sources &&
    typeof evidence.sources === 'object' && !Array.isArray(evidence.sources), 'invalid official evidence envelope');
  const sources = evidence.sources;
  for (const [id, src] of Object.entries(sources)) {
    assert(key(id) && text(src.authority) && text(src.document) && /^https:\/\/[^\s]+$/.test(src.url) &&
      validDate(src.checkedOn, Number(src.checkedOn?.slice(0, 4))), `invalid source ${id}`);
    for (const field of ['effectiveFrom', 'effectiveThrough']) if (src[field] !== undefined) {
      assert(validDate(src[field], Number(src[field]?.slice(0, 4))), `invalid source effective date ${id}`);
    }
    assert(!src.effectiveFrom || !src.effectiveThrough || src.effectiveFrom <= src.effectiveThrough, `inverted source dates ${id}`);
  }
  assert(Array.isArray(evidence.scopes) && evidence.scopes.length && Array.isArray(evidence.workSchedules), 'missing evidence scopes/schedules');
  const scopes = new Map(), tuples = new Set();
  for (const scope of evidence.scopes) {
    assert(key(scope.id) && !scopes.has(scope.id) && /^[A-Z]{2}$/.test(scope.country) && yearOk(scope.year) &&
      pathOk(scope.path, scope.country) && BASIS.has(scope.basis) && CONFIRMATION.has(scope.verification) &&
      ['reviewed', 'diagnostic'].includes(scope.comparisonPolicy) && text(scope.scopeNote) &&
      sourceReferences(scope.sourceIds, sources), `invalid scope ${scope.id}`);
    const tuple = canonical([scope.path, scope.year, scope.basis]);
    assert(!tuples.has(tuple), `duplicate scope tuple ${scope.id}`); tuples.add(tuple);
    assert(scope.basis.startsWith('regional-') ? scope.path !== scope.country :
      scope.basis === 'national-statutory' || scope.basis.startsWith('federal-') ? scope.path === scope.country : scope.path === 'IN/DL', `wrong path for scope ${scope.id}`);
    assert(!['federal-entitlement-nominal','central-delhi-offices','printing-press-delhi'].includes(scope.basis) ||
      scope.comparisonPolicy === 'diagnostic', `non-equivalent scope cannot apply engine corrections: ${scope.id}`);
    assert(scope.namePolicy===undefined || (scope.namePolicy==='official' && scope.path!==scope.country), `invalid display name policy ${scope.id}`);
    assert(scope.countryInventory===undefined || (scope.countryInventory==='exclude' && scope.path!==scope.country), `invalid country inventory policy ${scope.id}`);
    const events = new Set();
    assert(Array.isArray(scope.events) && scope.events.length > 0, `empty official scope ${scope.id}`);
    for (const event of scope.events) {
      assert(key(event.key) && !events.has(event.key) && validDate(event.date, scope.year) && text(event.name) &&
        ROLES.has(event.role) && unique(event.aliases) && event.aliases.length > 0 && event.aliases.every(text), `invalid event ${scope.id}/${event.key}`);
      assert(event.engineRole === undefined || ['nominal','substitute'].includes(event.engineRole), `bad engine role ${scope.id}/${event.key}`);
      for (const sid of scope.sourceIds) {
        const src = sources[sid];
        assert((!src.effectiveFrom || event.date >= src.effectiveFrom) && (!src.effectiveThrough || event.date <= src.effectiveThrough), `source outside effective dates ${scope.id}/${event.key}/${sid}`);
      }
      events.add(event.key);
    }
    scopes.set(scope.id, scope);
  }
  assert(corrections?.schema === REVIEW_SCHEMA && corrections.evidenceVersion === evidence.version &&
    /^\d+\.\d+\.\d+$/.test(corrections.engineVersion) && /^[a-f0-9]{64}$/.test(corrections.evidenceSha256) &&
    corrections.officialEvidenceSha256 === digest(evidence) && Array.isArray(corrections.decisions), 'invalid correction registry');
  const ids = new Set(), targets = new Set();
  for (const decision of corrections.decisions) {
    const scope = scopes.get(decision.scopeId);
    assert(key(decision.id) && !ids.has(decision.id) && scope?.comparisonPolicy === 'reviewed' &&
      ['add-to-scope','exclude-from-scope'].includes(decision.action) && text(decision.reason) &&
      sourceReferences(decision.sourceIds, sources) && decision.sourceIds.every(id => scope.sourceIds.includes(id)), `invalid correction ${decision.id}`);
    const add = decision.action === 'add-to-scope';
    const target = add ? decision.eventKey : decision.before?.id;
    assert(add ? scope.events.some(e => e.key === target && canonical(decision.after) ===
      canonical({ key:e.key, date:e.date, name:e.name, role:e.role })) && decision.before === undefined :
      CANDIDATE_ID.test(target ?? '') && validDate(decision.before?.date, scope.year) && text(decision.before?.name) &&
      text(decision.before?.sourceKey) && decision.before?.providerType === 'public' && ['nominal','substitute'].includes(decision.before?.role) &&
      decision.before?.path === scope.path && decision.eventKey === undefined && decision.after === undefined &&
      Object.keys(decision.before).length === 7, `invalid target ${decision.id}`);
    const targetKey = canonical([scope.id, decision.action, target]);
    assert(!targets.has(targetKey), `duplicate correction target ${decision.id}`);
    targets.add(targetKey); ids.add(decision.id);
  }
  const scheduleIds = new Set(), scheduleTuples = new Set();
  for (const schedule of evidence.workSchedules) {
    assert(key(schedule.id) && !scheduleIds.has(schedule.id) && schedule.country === 'CN' && yearOk(schedule.year) &&
      text(schedule.coverage) && sourceReferences(schedule.sourceIds, sources), `invalid work schedule ${schedule.id}`);
    const tuple = `${schedule.country}/${schedule.year}`;
    assert(!scheduleTuples.has(tuple), `duplicate work schedule country/year ${tuple}: ${schedule.id}`);
    const statutory = evidence.scopes.find(s => s.country === 'CN' && s.year === schedule.year && s.basis === 'national-statutory');
    assert(statutory, `work schedule lacks statutory evidence ${schedule.id}`);
    expandWorkSchedule(schedule, statutory);
    scheduleIds.add(schedule.id); scheduleTuples.add(tuple);
  }
  return true;
}

/** Select exact, positive public claims only. Never infer applicability from parents. */
export function engineScopeRows(shard, scope) {
  assert(shard?.country === scope.country && shard.year === scope.year && shard.jurisdictionInventory?.includes(scope.path) &&
    Array.isArray(shard.records) && Array.isArray(shard.migration), `missing exact engine evidence ${scope.id}`);
  const rows = shard.records.filter(row => row.source === 'date-holidays' && row.providerType === 'public' &&
    row.legalNature === 'statutory' && row.observedPaths.includes(scope.path)).map(row => {
    const labels = row.labels.filter(label => label.paths.includes(scope.path));
    assert(labels.length === 1 && CANDIDATE_ID.test(row.id) && validDate(row.date, scope.year) && text(labels[0].name) && text(row.sourceKey), `invalid exact claim ${scope.id}/${row.id}`);
    const migration = shard.migration.filter(m => m.candidateIds.includes(row.id)).map(m => ({
      legacyId: m.publishedId, legacyUid: m.publishedUid, status: m.status, reasons: m.reasons
    })).sort((a,b) => order(a.legacyId,b.legacyId));
    return { id: row.id, date: row.date, name: labels[0].name, sourceKey: row.sourceKey,
      providerType: row.providerType, role: row.role, path: scope.path, migration };
  }).sort(byEvent);
  assert(unique(rows.map(row => row.id)), `duplicate source candidate ${scope.id}`);
  return rows;
}

/** Read the actual published snapshot separately from engine evidence. Regional
 * ledger rows are candidates, not proof the public endpoint is available. */
export function publishedScopeRows(shard, scope) {
  assert(shard?.country === scope.country && shard.year === scope.year && shard.jurisdictionInventory?.includes(scope.path), `invalid published scope ${scope.id}`);
  if (scope.path === scope.country) return shard.holidays.filter(row => row.scope === 'public').map(row => ({
    id: row.id, date: row.date, name: row.name, role: row.substitute ? 'substitute' : 'nominal', icsUid: row.icsUid
  })).sort(byEvent);
  assert(Array.isArray(shard.regionalLedger?.records), `missing regional ledger ${scope.id}`);
  return shard.regionalLedger.records.filter(row => row.paths.includes(scope.path) && row.legalNature === 'statutory').map(row => {
    const labels = row.labels.filter(label => label.paths.includes(scope.path));
    assert(labels.length === 1, `ambiguous regional label ${scope.id}/${row.id}`);
    return { id: row.id, date: row.date, name: labels[0].name, role: row.role, icsUid: row.icsUid };
  }).sort(byEvent);
}

function matches(event, row) {
  return row.date === event.date && event.aliases.includes(row.name) && (!event.engineRole || event.engineRole === row.role);
}

/** Reciprocal unique matching. Matching dates alone cannot hide another event. */
export function compareScope(scope, rows) {
  assert(unique(rows.map(row => row.id)), `duplicate comparison identity ${scope.id}`);
  const edges = scope.events.map(event => ({ event, rows: rows.filter(row => matches(event, row)) }));
  const uses = new Map();
  for (const edge of edges) for (const row of edge.rows) uses.set(row.id, (uses.get(row.id) ?? 0) + 1);
  const matched = [], missing = [], ambiguous = [], used = new Set(), ambiguousIds = new Set();
  for (const edge of edges) {
    if (edge.rows.length === 0) missing.push(edge.event);
    else if (edge.rows.length !== 1 || uses.get(edge.rows[0].id) !== 1) {
      ambiguous.push({ event: edge.event, candidateIds: edge.rows.map(row => row.id) });
      edge.rows.forEach(row => ambiguousIds.add(row.id));
    } else {
      matched.push({ event: edge.event, row: edge.rows[0] }); used.add(edge.rows[0].id);
    }
  }
  const extra = rows.filter(row => !used.has(row.id) && !ambiguousIds.has(row.id));
  return { matched, missing, extra, ambiguous };
}

/** Apply only source-backed reviewed actions to a separate official scope.
 * A stale decision, missing target, or new mismatch fails closed. The original
 * source graph and published ICS UID allocations are never mutated. */
export function reconcileScope(scope, rows, decisions) {
  const before = compareScope(scope, rows);
  if (scope.comparisonPolicy === 'diagnostic') {
    assert(decisions.length === 0, `diagnostic scope has corrections ${scope.id}`);
    return { state: 'diagnostic-only', before, applied: [], unresolved: null, projection: null };
  }
  const added = new Map(), excluded = new Map();
  for (const decision of decisions) {
    assert(decision.scopeId === scope.id, `cross-scope decision ${decision.id}`);
    if (decision.action === 'add-to-scope') {
      const event = before.missing.find(event => event.key === decision.eventKey);
      assert(event && !added.has(event.key) && canonical(decision.after) ===
        canonical({ key:event.key, date:event.date, name:event.name, role:event.role }), `stale or duplicate add decision ${decision.id}`);
      added.set(event.key, decision);
    } else {
      const row = before.extra.find(row => row.id === decision.before.id);
      assert(row && !excluded.has(row.id) && Object.entries(decision.before).every(([k,v]) => row[k] === v), `stale or mismatched exclusion ${decision.id}`);
      excluded.set(row.id, decision);
    }
  }
  const unresolved = { missing: before.missing.filter(e => !added.has(e.key)),
    extra: before.extra.filter(r => !excluded.has(r.id)), ambiguous: before.ambiguous };
  const applied = [...added.values(), ...excluded.values()].sort((a,b) => order(a.id,b.id));
  if (Object.values(unresolved).some(v => v.length)) return { state: 'review-required', before, applied, unresolved, projection: null };
  const matched = new Map(before.matched.map(({event,row}) => [event.key,row]));
  const projection = scope.events.map(event => {
    const row = matched.get(event.key), decision = added.get(event.key);
    return { id: idFor(scope,event), key: event.key, date: event.date, name: event.name, role: event.role,
      country: scope.country, path: scope.path, basis: scope.basis, verification: scope.verification,
      sourceIds: scope.sourceIds, corrected: Boolean(decision), correctionId: decision?.id ?? null,
      sourceCandidateId: row?.id ?? null, legacyLinks: row?.migration ?? [] };
  }).sort(byEvent);
  assert(unique(projection.map(e => e.id)) && projection.length === scope.events.length, `invalid corrected projection ${scope.id}`);
  return { state: 'scope-reconciled', before, applied, unresolved, projection };
}

/** Expand civil-day ranges with UTC-only arithmetic. No implicit holiday or
 * workday on unlisted dates. The statutory and annual schedule axes coexist. */
export function expandWorkSchedule(schedule, statutoryScope) {
  assert(Array.isArray(schedule.blocks) && schedule.blocks.length && unique(schedule.makeupWorkdays) &&
    schedule.makeupWorkdays.every(date => validDate(date,schedule.year)), `invalid work schedule ${schedule.id}`);
  const rest = new Map(), keys = new Set();
  for (const block of schedule.blocks) {
    assert(key(block.key) && !keys.has(block.key) && validDate(block.from,schedule.year) && validDate(block.through,schedule.year) &&
      block.from <= block.through, `invalid rest block ${schedule.id}`);
    keys.add(block.key);
    for (let t = Date.parse(`${block.from}T00:00:00Z`); t <= Date.parse(`${block.through}T00:00:00Z`); t += 86400000) {
      const date = new Date(t).toISOString().slice(0,10);
      assert(!rest.has(date), `overlapping rest blocks ${schedule.id}/${date}`);
      rest.set(date,block.key);
    }
  }
  const legalDates = new Set(statutoryScope.events.map(e => e.date));
  assert([...legalDates].every(date => rest.has(date)), `statutory date absent from notice ${schedule.id}`);
  assert(schedule.makeupWorkdays.every(date => !rest.has(date) && !legalDates.has(date) && [0,6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())), `invalid makeup workday ${schedule.id}`);
  const days = [...rest].map(([date,block]) => ({ date, kind: 'announced-rest', block, statutory: legalDates.has(date) }));
  days.push(...schedule.makeupWorkdays.map(date => ({ date, kind: 'makeup-workday', block: null, statutory: false })));
  return { id:schedule.id, country:schedule.country, year:schedule.year, sourceIds:schedule.sourceIds,
    coverage:schedule.coverage, statutoryDays:legalDates.size, restDays:rest.size, makeupWorkdays:schedule.makeupWorkdays.length, days:days.sort((a,b)=>order(a.date,b.date)) };
}
