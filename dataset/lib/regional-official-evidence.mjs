// Diagnostic-only extension. Do not feed these claims into the reviewed
// correction/publication registries or infer a complete legal calendar.
import { compareScope, digest } from './official-evidence.mjs';

export const REGIONAL_EXPANSION_SCHEMA = 'global-holiday-regional-expansion-v1';
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const text = v => typeof v === 'string' && v.trim() === v && v.length > 0;
const key = v => text(v) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
const unique = values => Array.isArray(values) && new Set(values).size === values.length;
const validDate = (d, year) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number(d.slice(0,4)) === year && Number.isFinite(Date.parse(`${d}T00:00:00Z`)) &&
  new Date(`${d}T00:00:00Z`).toISOString().slice(0,10) === d;
const secureUrl = v => {
  if (!text(v) || !/^https:\/\/[^\s]+$/.test(v)) return false;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; }
  catch { return false; }
};
const kinds = new Set(['part-day','local-only','sector-only','local-substitution','pending-date','sector-local-part-day']);
const time = v => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const tuple = scope => `${scope.path}/${scope.year}`;
const required = new Set([2026,2027].flatMap(year => ['NT','QLD','SA','TAS','VIC','WA'].map(region => `AU/${region}/${year}`)));

export function validateRegionalExpansion(expansion, existingScopes = []) {
  assert(expansion?.schema === REGIONAL_EXPANSION_SCHEMA && key(expansion.version) &&
    expansion.sources && typeof expansion.sources === 'object' && !Array.isArray(expansion.sources) &&
    Array.isArray(expansion.scopes), 'invalid regional evidence envelope');
  const usedSources = new Set();
  for (const [id, source] of Object.entries(expansion.sources)) {
    assert(key(id) && source && text(source.authority) && text(source.document) && secureUrl(source.url) &&
      validDate(source.checkedOn, Number(source.checkedOn?.slice(0,4))), `invalid regional source ${id}`);
  }
  // Preserve the C1 diagnostic archive when the same full-day evidence has
  // been explicitly promoted through the independently validated A/B registry.
  // Engine-role matching may differ after review; legal facts may not.
  const facts = events => events.map(({key,date,name,aliases,role}) => ({key,date,name,aliases,role}));
  const tuples = new Set(), scopeIds = new Set();
  for (const scope of expansion.scopes) {
    const t = tuple(scope);
    const prior = existingScopes.filter(s => s.id === scope.id || tuple(s) === t);
    const reviewed = prior[0];
    const sameReviewedScope = prior.length === 1 && reviewed.id === scope.id &&
      tuple(reviewed) === t && reviewed.country === scope.country && reviewed.basis === scope.basis &&
      reviewed.comparisonPolicy === 'reviewed' && reviewed.verification === 'official-confirmed' &&
      Array.isArray(reviewed.events) && Array.isArray(scope.events) &&
      digest(reviewed.sourceIds) === digest(scope.sourceIds) &&
      digest(facts(reviewed.events)) === digest(facts(scope.events));
    assert(key(scope.id) && !scopeIds.has(scope.id) && (prior.length === 0 || sameReviewedScope) &&
      scope.country === 'AU' && required.has(t) && !tuples.has(t) &&
      scope.basis === 'regional-statutory' && scope.comparisonPolicy === 'diagnostic' &&
      text(scope.scopeNote) && unique(scope.sourceIds) && scope.sourceIds.length > 0 &&
      scope.sourceIds.every(id => Object.hasOwn(expansion.sources,id)), `invalid or overlapping regional scope ${scope.id}`);
    assert(Array.isArray(scope.events) && scope.events.length > 0 && Array.isArray(scope.exceptions), `missing regional claims ${scope.id}`);
    scopeIds.add(scope.id); tuples.add(t); scope.sourceIds.forEach(id => usedSources.add(id));
    const keys = new Set();
    for (const event of scope.events) {
      assert(key(event.key) && !keys.has(event.key) && validDate(event.date,scope.year) && text(event.name) &&
        unique(event.aliases) && event.aliases.length > 0 && event.aliases.every(text) &&
        ['nominal','additional','substitute'].includes(event.role) &&
        event.engineRole === (event.role === 'nominal' ? 'nominal' : 'substitute') &&
        !('kind' in event) && !('startLocal' in event) && !('endLocal' in event), `invalid full-day claim ${scope.id}/${event.key}`);
      keys.add(event.key);
    }
    for (const item of scope.exceptions) {
      assert(key(item.key) && !keys.has(item.key) && text(item.name) && text(item.applicability) && kinds.has(item.kind) &&
        (item.kind === 'pending-date' ? item.date === null : validDate(item.date,scope.year)), `invalid special claim ${scope.id}/${item.key}`);
      assert(item.kind === 'part-day'
        ? time(item.startLocal) && (time(item.endLocal) || item.endLocal === '24:00') && item.startLocal < item.endLocal &&
          !(item.startLocal === '00:00' && item.endLocal === '24:00')
        : !('startLocal' in item) && !('endLocal' in item), `invalid special time interval ${scope.id}/${item.key}`);
      keys.add(item.key);
    }
  }
  assert(tuples.size === required.size && [...required].every(t => tuples.has(t)), 'incomplete AU regional expansion coverage');
  assert(usedSources.size === Object.keys(expansion.sources).length, 'unused regional evidence source');
  return true;
}

// Retain complete exact-path rows for ambiguous matches in the diagnostic
// extension only; the pinned A/B1 comparison contract remains unchanged.
export function regionalScopeComparisons(scope, engineRows, ledgerRows) {
  const compare = rows => {
    const result = compareScope(scope, rows);
    const byId = new Map(rows.map(row => [row.id,row]));
    return { ...result, ambiguous: result.ambiguous.map(item => ({
      ...item, candidateRows: item.candidateIds.map(id => byId.get(id))
    })) };
  };
  return { engineComparison: compare(engineRows), publishedComparison: ledgerRows === null ? null : {
    layer:'regional-ledger-not-endpoint', comparison:compare(ledgerRows)
  } };
}

// A same-date match is a review hint only. Never remove an extra row from
// the original bidirectional comparison or call it a valid legal match.
export function regionalSpecialHints(scope, engineRows, ledgerRows) {
  const onDate = (rows,date) => rows.filter(row => row.date === date).map(({id,date,name,role}) => ({id,date,name,role}));
  return scope.exceptions.map(item => ({ ...item,
    engineDateCandidates: item.date === null ? [] : onDate(engineRows,item.date),
    ledgerDateCandidates: ledgerRows === null ? null : item.date === null ? [] : onDate(ledgerRows,item.date)
  }));
}

export function summarizeRegionalExpansion(scopes) {
  const total = (fn) => scopes.reduce((n,s) => n + fn(s),0);
  const counts = comparison => Object.fromEntries(['matched','missing','extra','ambiguous'].map(field =>
    [field,total(s => comparison(s)[field].length)]));
  const publishedCount = total(s => Number(s.publishedComparison !== null));
  assert(publishedCount === 0 || publishedCount === scopes.length, 'partial regional snapshot comparison');
  return {scopes:scopes.length, fullDayClaims:total(s=>s.officialEvents.length),
    specialClaims:total(s=>s.specialClaims.length), pendingDates:total(s=>s.specialClaims.filter(e=>e.kind==='pending-date').length),
    engine:counts(s=>s.engineComparison), publishedComparisons:publishedCount,
    regionalLedger:publishedCount ? counts(s=>s.publishedComparison.comparison) : null};
}
