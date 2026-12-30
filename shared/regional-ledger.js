// Exact-path source claims, not certified legal calendars. The country-default
// compatibility projection is independent from this versioned regional ledger.
import { countryDefaultScope, legalNatureFor, validJurisdictionInventory } from './holiday-jurisdictions.js';
import { isSafeCalendarUid } from './public-identity.js';
import { isFederalRule } from './federal-holidays.js';

export const REGIONAL_SCHEMA = 'global-holiday-regional-ledger-v1';
export const REGION_MODE = 'rule-predicted';
const hashId = (prefix, value) => typeof value === 'string' && new RegExp(`^${prefix}-[a-f0-9]{64}$`).test(value);
const text = value => typeof value === 'string' && value.trim() !== '';
const unique = list => Array.isArray(list) && new Set(list).size === list.length;
const sort = list => [...new Set(list)].sort();
const norm = name => name.trim().toLowerCase().replace(/\s+/g, ' ');
const knownTypes = new Set(['public', 'bank', 'school', 'optional', 'observance']);
const displayType = type => type === 'public' ? 'public' : ['school', 'optional'].includes(type) ? 'cultural' : 'observance';
const dateInYear = (date, year) => {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || +date.slice(0, 4) !== year) return false;
  const value = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date;
};

/** Recompute exact path readiness rather than trusting a precomputed status.
 * No parent inheritance, child-majority promotion, or name-based substitution.
 * An unobserved ancestor variant or different English label is a gap, not a
 * legal exclusion. Different legal variants do not silently resolve a gap.
 */
export function rawRegionIssues(ledger, path, scope) {
  const relevant = row => scope === 'all' || row.legalNature === 'statutory';
  const exact = ledger.records.filter(row => row.paths.includes(path));
  const labelAt = (row, target) => row.labels.find(label => label.paths.includes(target));
  const byCandidate = new Map(exact.map(row => [row.candidateId, row]));
  const issues = [];
  const seen = new Set();
  for (const row of ledger.records) {
    if (!relevant(row)) continue;
    for (const ancestor of row.paths) {
      if (!path.startsWith(`${ancestor}/`)) continue;
      const other = byCandidate.get(row.candidateId);
      const same = other && norm(labelAt(row, ancestor).name) === norm(labelAt(other, path).name);
      if (same) continue;
      if (!other && ancestor === ledger.country && isFederalRule(ancestor, row.sourceKey)) continue;
      const code = other ? 'unreviewed-ancestor-alias' : 'missing-ancestor-claim';
      const key = `${code}|${row.candidateId}|${ancestor}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({ code, candidateId: row.candidateId, ancestor, date: row.date, name: labelAt(row, ancestor).name });
    }
  }
  const byDisplay = new Map();
  for (const row of exact.filter(relevant)) {
    const label = labelAt(row, path);
    const key = JSON.stringify([row.date, norm(label.name)]);
    if (!byDisplay.has(key)) byDisplay.set(key, []);
    byDisplay.get(key).push(row);
  }
  for (const list of byDisplay.values()) {
    if (list.length > 1) issues.push({ code: 'same-path-display-conflict', date: list[0].date,
      name: labelAt(list[0], path).name, ids: sort(list.map(row => row.id)) });
  }
  if (!exact.some(row => row.legalNature === 'statutory')) issues.push({ code: 'no-exact-statutory-calendar' });
  return issues;
}

/** A legal review may only adjudicate the exact, still-present ancestor gap.
 * It cannot invent a holiday, infer a child's statutory status, or suppress a
 * same-path collision. Those require reviewed source corrections in H2.3. */
export function validRegionalReview(decision) {
  return !!decision && ['exclude-ancestor-claim', 'accept-exact-local-alias'].includes(decision.action) &&
    typeof decision.country === 'string' && /^[A-Z]{2}$/.test(decision.country) && Number.isSafeInteger(decision.year) &&
    text(decision.path) && text(decision.ancestor) && decision.path.startsWith(`${decision.ancestor}/`) &&
    hashId('ev1', decision.candidateId) && dateInYear(decision.expectedDate, decision.year) && text(decision.expectedName) &&
    text(decision.authority) && text(decision.reason) && typeof decision.reference === 'string' && /^https:\/\/[^\s]+$/.test(decision.reference) &&
    typeof decision.reviewedOn === 'string' && dateInYear(decision.reviewedOn, +decision.reviewedOn.slice(0, 4)) &&
    (decision.action === 'accept-exact-local-alias' ? hashId('ev1', decision.replacementId) : decision.replacementId === undefined);
}

function matchesReview(decision, issue, path) {
  return decision.path === path && decision.ancestor === issue.ancestor && decision.candidateId === issue.candidateId &&
    decision.expectedDate === issue.date && decision.expectedName === issue.name &&
    issue.code === (decision.action === 'exclude-ancestor-claim' ? 'missing-ancestor-claim' : 'unreviewed-ancestor-alias');
}

export function regionIssues(ledger, path, scope) {
  return rawRegionIssues(ledger, path, scope).filter(issue => !(ledger.reviewedDecisions ?? []).some(decision => matchesReview(decision, issue, path)));
}

/** @param {any} ledger @param {string} country @param {number} year @param {string[]} inventory @param {any[]} publicRows */
export function validRegionalLedger(ledger, country, year, inventory, publicRows) {
  if (!ledger || ledger.schema !== REGIONAL_SCHEMA || ledger.country !== country || ledger.year !== year ||
      !validJurisdictionInventory(country, inventory) || !Array.isArray(ledger.records) || !ledger.records.length ||
      !Array.isArray(ledger.legacyDecisions) || !Array.isArray(ledger.reviewedDecisions) || !Array.isArray(publicRows)) return false;
  const byId = new Map(), uids = new Set(), publicById = new Map(publicRows.map(row => [row.id, row]));
  const publicByLegacy = new Map(publicRows.map(row => [row.legacyId, row]));
  const publicByUid = new Map(publicRows.map(row => [row.icsUid, row]));
  const candidatePaths = new Set();
  let sourceClaims = 0, calculatedClaims = 0;
  for (const row of ledger.records) {
    if (!row || !hashId('ev1', row.id) || !hashId('ev1', row.candidateId) || !hashId('hk1', row.holidayKey) ||
        !hashId('oc1', row.occurrenceId) || !isSafeCalendarUid(row.icsUid) || byId.has(row.id) || uids.has(row.icsUid) ||
        !dateInYear(row.date, year) || !text(row.source) || !text(row.sourceKey) || !text(row.name) || !text(row.localName) ||
        !['nominal', 'substitute', 'observance'].includes(row.role) || !Number.isSafeInteger(row.slot) || row.slot < 1 ||
        row.verification !== REGION_MODE || !unique(row.paths) || !unique(row.legacyIds) || !row.legacyIds.every(id => publicByLegacy.has(id)) ||
        !unique(row.reviewReasons) || !row.reviewReasons.every(text) || !Array.isArray(row.labels)) return false;
    if (row.applicability === 'exact-engine-paths') {
      if (row.source !== 'date-holidays' || row.sourceVersion !== '3.40.1' || !knownTypes.has(row.providerType) || row.type !== displayType(row.providerType) ||
          row.legalNature !== legalNatureFor(row.type, row.providerType) || row.role === 'observance' || !row.paths.length ||
          row.paths.some(path => !inventory.includes(path)) || !row.labels.length) return false;
      const labelPaths = [];
      for (const label of row.labels) {
        if (!label || !text(label.name) || !text(label.localName) || !unique(label.paths) || !label.paths.length ||
            label.paths.some(path => !row.paths.includes(path))) return false;
        labelPaths.push(...label.paths);
      }
      if (!unique(labelPaths) || labelPaths.length !== row.paths.length) return false;
      for (const path of row.paths) {
        const key = `${row.candidateId}|${path}`;
        if (candidatePaths.has(key)) return false;
        candidatePaths.add(key);
      }
      sourceClaims += row.paths.length;
    } else if (row.applicability === 'country-context-only') {
      if (row.source === 'date-holidays' || row.providerType !== null || row.legalNature !== 'none' || row.role !== 'observance' ||
          row.paths.length || row.labels.length || !['seasonal','cultural','religious','observance'].includes(row.type)) return false;
      calculatedClaims++;
    } else return false;
    if (row.allocation === 'retained') {
      const old = publicById.get(row.id);
      if (!old || old.identity?.status !== 'adopted' || old.icsUid !== row.icsUid || row.id !== row.candidateId ||
          row.legacyIds.length !== 1 || row.legacyIds[0] !== old.legacyId || old.date !== row.date ||
          old.identity.holidayKey !== row.holidayKey || old.identity.occurrenceId !== row.occurrenceId ||
          old.identity.role !== row.role || old.identity.slot !== row.slot || old.type !== row.type ||
          old.legalNature !== row.legalNature || (old.providerType ?? null) !== row.providerType) return false;
    } else if (row.allocation === 'new') {
      if (row.icsUid !== `${row.id}@global-holiday-calendar` || publicByUid.has(row.icsUid) || publicById.has(row.id) ||
          (row.applicability === 'exact-engine-paths' && row.paths.length !== 1)) return false;
    } else return false;
    byId.set(row.id, row); uids.add(row.icsUid);
  }
  if (sourceClaims !== ledger.sourceClaims || calculatedClaims !== ledger.calculatedClaims ||
      ledger.recordCount !== byId.size) return false;
  const decisions = new Set(), decisionLinks = new Map();
  for (const decision of ledger.legacyDecisions) {
    if (!decision || decisions.has(decision.legacyId) || !unique(decision.variantIds) || !decision.variantIds.length ||
        !unique(decision.candidateIds) || !decision.candidateIds.length || !unique(decision.reasons)) return false;
    const old = publicByLegacy.get(decision.legacyId);
    if (!old || old.icsUid !== decision.publishedUid) return false;
    const variants = decision.variantIds.map(id => byId.get(id));
    if (variants.some(row => !row || !row.legacyIds.includes(old.legacyId)) ||
        JSON.stringify(sort(variants.map(row => row.candidateId))) !== JSON.stringify(sort(decision.candidateIds))) return false;
    if (old.identity.status === 'adopted') {
      if (decision.action !== 'retain-adopted-uid' || decision.reasons.length || variants.length !== 1 || variants[0].id !== old.id) return false;
    } else if (old.identity.status === 'needs-review') {
      if (decision.action !== 'retain-legacy-separate-variants' || !decision.reasons.length ||
          JSON.stringify(sort(decision.candidateIds)) !== JSON.stringify(sort(old.identity.candidateIds)) ||
          JSON.stringify(sort(decision.reasons)) !== JSON.stringify(sort(old.identity.reasons)) || variants.some(row => row.allocation !== 'new')) return false;
    } else return false;
    decisions.add(decision.legacyId); decisionLinks.set(decision.legacyId, new Set(decision.variantIds));
  }
  if (decisions.size !== publicRows.length || !ledger.records.every(row =>
    row.legacyIds.every(id => decisionLinks.get(id)?.has(row.id)))) return false;
  const reviewedKeys = new Set();
  for (const decision of ledger.reviewedDecisions) {
    if (!validRegionalReview(decision) || decision.country !== country || decision.year !== year ||
        !inventory.includes(decision.path) || !inventory.includes(decision.ancestor)) return false;
    const key = JSON.stringify([decision.path, decision.ancestor, decision.candidateId]);
    if (reviewedKeys.has(key) || !rawRegionIssues(ledger, decision.path, 'all').some(issue => matchesReview(decision, issue, decision.path))) return false;
    if (decision.action === 'accept-exact-local-alias') {
      const replacement = byId.get(decision.replacementId);
      if (!replacement || !replacement.paths.includes(decision.path) || replacement.candidateId !== decision.candidateId) return false;
    }
    reviewedKeys.add(key);
  }
  return true;
}

/** Select only exact positive claims. Country-context calculations stay in the
 * country-wide view, not in a legally scoped region calendar. */
// H2.6A: optional browsing projection; the default strict selection remains
// unchanged for subscriptions, existing API consumers and official audits.
// Never inherit an ancestor claim, infer a legal alias or pick a winner among
// ambiguous exact-path rows. The latter are withheld together.
export function selectRegionalClaims(ledger, path, scope, { allowPartial = false } = {}) {
  const issues = regionIssues(ledger, path, scope);
  const blocked = { status: 'unavailable', verification: REGION_MODE, issues, holidays: [] };
  if (issues.length && (!allowPartial || issues.some(issue => issue.code === 'no-exact-statutory-calendar'))) return blocked;
  const withheld = new Set(issues.filter(issue => issue.code === 'same-path-display-conflict').flatMap(issue => issue.ids));
  const holidays = ledger.records.filter(row => row.paths.includes(path) &&
    (scope === 'all' || row.legalNature === 'statutory') && !withheld.has(row.id)).map(row => {
    const label = row.labels.find(entry => entry.paths.includes(path));
    const global = row.allocation === 'retained' && row.paths.includes(ledger.country);
    return { id: row.id, icsUid: row.icsUid, name: label.name, localName: label.localName, date: row.date,
      type: row.type, providerType: row.providerType, legalNature: row.legalNature,
      scope: countryDefaultScope(row.type, global), global, jurisdictions: global ? [ledger.country] : [path],
      subdivisionCodes: [], substitute: row.role === 'substitute', source: row.source, sourceVersion: row.sourceVersion,
      verification: REGION_MODE, applicability: 'exact-engine-path', jurisdiction: path,
      sourceKey: row.sourceKey, reviewReasons: row.reviewReasons,
      identity: { status: 'adopted', holidayKey: row.holidayKey, occurrenceId: row.occurrenceId, role: row.role, slot: row.slot } };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  if (issues.length && !holidays.length) return blocked;
  return { status: issues.length ? 'partial' : 'complete', verification: REGION_MODE, issues, holidays };
}
