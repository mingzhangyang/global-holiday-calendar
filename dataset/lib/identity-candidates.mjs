// Offline H2.2-B1 identity/coverage evidence. These are provider-backed
// candidates, not a canonical legal registry or public regional calendar.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { assert, canonicalJson, canonicalType, eventUid, isCountry, isYear, isDate, nonempty, SOURCE, SOURCE_VERSION, LICENSE, sortUnique } from './contract.mjs';
import { appliesToJurisdiction, countryDefaultScope, legalNatureFor, validJurisdictionInventory } from '../../shared/holiday-jurisdictions.js';

export const IDENTITY_SCHEMA = 'global-holiday-identity-candidates-v1';
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const token = (prefix, parts) => `${prefix}-${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
const keyOf = (...parts) => JSON.stringify(parts);
const normalizedName = name => name.toLowerCase().trim().replace(/\s+/g, ' ');
const legacyRuleId = (country, claim) => `dataset-${claim.date}-${encodeURIComponent(claim.name)}-${country}`;
const add = (map, key, item) => { if (!map.has(key)) map.set(key, []); map.get(key).push(item); };

// The provider's rule string is a source key, not an authoritative semantic
// holiday ID. Occurrence slots are ordered within a civil year and role.
// Rule changes, cross-year corrections and insertion/reordering of multiple
// dates require reviewed identity mappings. Never guess an alias from a name.
function identity(country, year, source, sourceKey, role, slot, variant) {
  const holidayKey = token('hk1', [country, source, sourceKey]);
  const occurrenceId = token('oc1', [holidayKey, year, role, slot]);
  return { holidayKey, occurrenceId, id: token('ev1', [occurrenceId, variant]), role, slot, civilYear: year };
}

function validYears(values, year) {
  return Array.isArray(values) && new Set(values).size === values.length &&
    values.every(value => Number.isInteger(value) && Math.abs(value - year) <= 1);
}

function providerRecords(country, year, inventory, claims) {
  const groups = new Map(), seen = new Set();
  const rolesAtDate = new Map();
  for (const claim of claims) {
    assert(inventory.includes(claim.path) && isDate(claim.date, year) && nonempty(claim.rule) &&
      nonempty(claim.name) && nonempty(claim.localName) && typeof claim.substitute === 'boolean' &&
      typeof claim.englishAvailable === 'boolean' && validYears(claim.evaluationYears, year) && claim.evaluationYears.length > 0 &&
      validYears(claim.englishEvaluationYears, year) && claim.englishAvailable === (claim.englishEvaluationYears.length > 0), 'invalid identity source claim');
    canonicalType(claim.providerType);
    const claimKey = keyOf(claim.path, claim.date, claim.rule, claim.providerType, claim.substitute);
    assert(!seen.has(claimKey), 'duplicate identity source claim');
    seen.add(claimKey);
    add(groups, keyOf(claim.rule, claim.substitute), claim);
    add(rolesAtDate, keyOf(claim.rule, claim.date), claim.substitute);
  }
  const records = [];
  for (const [key, group] of [...groups].sort(([a], [b]) => compare(a, b))) {
    const [rule, substitute] = JSON.parse(key);
    const role = substitute ? 'substitute' : 'nominal';
    const dates = sortUnique(group.map(claim => claim.date));
    const byDate = new Map();
    for (const claim of group) add(byDate, claim.date, claim);
    for (const [index, date] of dates.entries()) {
      const byType = new Map();
      const atDate = byDate.get(date);
      for (const claim of atDate) add(byType, claim.providerType, claim);
      const allNames = sortUnique(atDate.filter(c => c.englishAvailable).map(c => normalizedName(c.name)));
      for (const [providerType, list] of [...byType].sort(([a], [b]) => compare(a, b))) {
        const type = canonicalType(providerType);
        const observedPaths = sortUnique(list.map(c => c.path));
        const observed = new Set(observedPaths);
        const rootClaim = observed.has(country);
        // Record absence at *each* enumerated descendant. Absence is not an
        // official exclusion, and a parent claim does not fill in a child.
        const missingDescendantPaths = inventory.filter(path => !observed.has(path) &&
          observedPaths.some(parent => path.startsWith(`${parent}/`))).sort();
        const ordered = [...list].sort((a, b) => compare(a.path, b.path));
        const display = ordered.find(c => c.path === country) ?? ordered[0];
        const reasons = [];
        if (dates.length > 1) reasons.push('multiple-dates-for-rule-role');
        if (byType.size > 1) reasons.push('legal-variant-conflict');
        if (new Set(rolesAtDate.get(keyOf(rule, date))).size > 1) reasons.push('role-variant-conflict');
        if (allNames.length > 1) reasons.push('same-rule-different-name');
        if (ordered.some(c => !c.englishAvailable)) reasons.push('missing-english-name');
        if (missingDescendantPaths.length) reasons.push('missing-descendant-claim');
        // Group identical labels and evaluation provenance without losing any
        // path. Order is independent of engine iteration and host timezone.
        const labels = new Map();
        for (const claim of ordered) {
          const label = { name: claim.name, localName: claim.localName, englishAvailable: claim.englishAvailable,
            evaluationYears: [...claim.evaluationYears].sort((a, b) => a - b),
            englishEvaluationYears: [...claim.englishEvaluationYears].sort((a, b) => a - b) };
          const labelKey = canonicalJson(label);
          if (!labels.has(labelKey)) labels.set(labelKey, { ...label, paths: [] });
          labels.get(labelKey).paths.push(claim.path);
        }
        records.push({
          ...identity(country, year, SOURCE, rule, role, index + 1, providerType),
          country, date, source: SOURCE, sourceVersion: SOURCE_VERSION, license: LICENSE, sourceKey: rule,
          name: display.name, localName: display.localName, type, providerType, substitute,
          legalNature: legalNatureFor(type, providerType), scope: countryDefaultScope(type, rootClaim),
          verification: 'rule-predicted', rootClaim, applicability: 'exact-engine-paths',
          observedPaths, missingDescendantPaths, contextPaths: [],
          labels: [...labels].sort(([a], [b]) => compare(a, b)).map(([, label]) => label),
          legacyIdCandidates: sortUnique(ordered.map(c => legacyRuleId(country, c))), reviewReasons: reasons
        });
      }
    }
  }
  return records;
}

function calculatedRecords(country, year, calculated) {
  const seen = new Set();
  return calculated.map(row => {
    assert(row.countryCode === country && isDate(row.date, year) && nonempty(row.name) && nonempty(row.source) &&
      row.source !== SOURCE && nonempty(row.sourceKey) && /^[a-z0-9-]+$/.test(row.sourceKey) && nonempty(row.id) &&
      ['seasonal', 'cultural', 'religious', 'observance'].includes(row.type) && row.scope === 'extended', 'invalid calculated identity source');
    const key = keyOf(row.source, row.sourceKey);
    assert(!seen.has(key), 'duplicate calculated source key');
    seen.add(key);
    return {
      ...identity(country, year, row.source, row.sourceKey, 'observance', 1, 'calculated'),
      country, date: row.date, source: row.source, sourceKey: row.sourceKey,
      name: row.name, localName: row.localName || row.name, type: row.type, providerType: null, substitute: false,
      legalNature: 'none', scope: 'extended', verification: 'rule-predicted', rootClaim: false,
      applicability: 'country-context-only', observedPaths: [], missingDescendantPaths: [], contextPaths: [country],
      labels: [], legacyIdCandidates: [row.id], reviewReasons: []
    };
  });
}

// Match the exact old projection IDs only. This is a graph of candidate
// correspondences, NOT an approved migration map. A split/merge or changed
// classification/coverage must never silently inherit an existing ICS UID.
export function buildIdentityShard(candidate, claims, calculated) {
  const { country, year, jurisdictionInventory: inventory, holidays } = candidate;
  assert(candidate.status === 'candidate' && candidate.observancesIncluded === true && isCountry(country) && isYear(year) &&
    validJurisdictionInventory(country, inventory) && Array.isArray(claims) && claims.length > 0 &&
    Array.isArray(calculated) && Array.isArray(holidays) && holidays.length > 0, 'invalid identity candidate input');
  const records = [...providerRecords(country, year, inventory, claims), ...calculatedRecords(country, year, calculated)];
  const preservedClaims = records.reduce((total, row) => total + row.labels.reduce((sum, label) => sum + label.paths.length, 0), 0);
  assert(preservedClaims === claims.length && records.filter(row => row.applicability === 'country-context-only').length === calculated.length,
    'identity evidence lost source claims');
  const ids = new Set(records.map(row => row.id));
  assert(ids.size === records.length, 'duplicate candidate identity');
  const byDisplay = new Map();
  for (const row of records) {
    const names = sortUnique([row.name, ...row.labels.map(label => label.name)].map(normalizedName));
    for (const name of names) add(byDisplay, keyOf(row.date, name), row);
  }
  for (const list of byDisplay.values()) {
    if (new Set(list.map(row => row.holidayKey)).size > 1) for (const row of list) row.reviewReasons.push('same-name-date-different-source-key');
  }
  const publishedById = new Map();
  const links = new Map();
  for (const row of holidays) {
    assert(nonempty(row.id) && !publishedById.has(row.id), 'duplicate or missing published row ID');
    publishedById.set(row.id, row);
  }
  for (const row of records) {
    // An old calculated ID is not proof of identity if the actual projection
    // row is from another source or date. Keep that conflict unmatched.
    row.legacyPublishedIds = row.legacyIdCandidates.filter(id => {
      const old = publishedById.get(id);
      return old && old.source === row.source && old.date === row.date;
    });
    if (!row.legacyPublishedIds.length) row.reviewReasons.push('not-in-v2-projection');
    if (row.legacyPublishedIds.length > 1) row.reviewReasons.push('multiple-published-identities');
    row.reviewReasons = sortUnique(row.reviewReasons);
    for (const id of row.legacyPublishedIds) add(links, id, row);
  }
  const migration = [];
  for (const [id, old] of [...publishedById].sort(([a], [b]) => compare(a, b))) {
    const matches = links.get(id) ?? [];
    const reasons = [];
    if (!matches.length) reasons.push('unmatched-published-row');
    if (matches.length > 1) reasons.push('published-identity-split');
    if (matches.some(row => row.legacyPublishedIds.length > 1)) reasons.push('candidate-identity-merge');
    if (matches.some(row => row.reviewReasons.length)) reasons.push('candidate-needs-review');
    for (const row of matches) {
      if (row.type !== old.type || row.legalNature !== old.legalNature || row.scope !== old.scope ||
          row.providerType !== (old.providerType ?? null) || row.substitute !== old.substitute) reasons.push('projection-classification-change');
      if (row.name !== old.name || row.localName !== old.localName) reasons.push('projection-label-change');
      if (row.applicability === 'exact-engine-paths' && inventory.some(path =>
        appliesToJurisdiction(old, path, inventory) !== row.observedPaths.includes(path))) reasons.push('projection-coverage-change');
    }
    migration.push({ publishedId: id, publishedUid: eventUid(old), date: old.date, name: old.name,
      candidateIds: sortUnique(matches.map(row => row.id)), status: reasons.length ? 'needs-review' : 'one-to-one-candidate', reasons: sortUnique(reasons) });
  }
  // An unmatched public row is a programming/data-integrity defect, not a
  // successful migration. All ambiguous matches remain reviewable evidence.
  assert(migration.every(row => row.candidateIds.length > 0), `unmatched published identity: ${country}/${year}`);
  const sorted = records.sort((a, b) => compare(a.date, b.date) || compare(a.id, b.id));
  return { schema: IDENTITY_SCHEMA, country, year, jurisdictionInventory: [...inventory].sort(),
    sourceClaims: claims.length, calculatedClaims: calculated.length, records: sorted, migration };
}

// Internal evidence lookup, deliberately NOT the public region API. Neither
// parent inheritance nor all-child inference can manufacture an exact claim.
// Calculated country context is not an assertion about every subdivision.
export function selectObservedClaims(shard, target, scope = 'all') {
  assert(shard.jurisdictionInventory.includes(target), 'unknown evidence jurisdiction');
  return shard.records.filter(row => (scope === 'all' || row.legalNature === 'statutory') && row.observedPaths.includes(target))
    .map(row => ({ ...row, label: row.labels.find(label => label.paths.includes(target)) }));
}

export function newIdentitySummary() {
  return { schema: IDENTITY_SCHEMA, shards: 0, sourceClaims: 0, calculatedClaims: 0, candidates: 0,
    publishedRows: 0, oneToOneCandidates: 0, publishedReviewRows: 0, unpublishedCandidates: 0,
    candidateReviewRows: 0, byCandidateReason: {}, byMigrationReason: {} };
}

export function addIdentityShard(summary, shard) {
  summary.shards++;
  summary.sourceClaims += shard.sourceClaims;
  summary.calculatedClaims += shard.calculatedClaims;
  summary.candidates += shard.records.length;
  summary.publishedRows += shard.migration.length;
  for (const row of shard.records) {
    if (!row.legacyPublishedIds.length) summary.unpublishedCandidates++;
    if (row.reviewReasons.length) summary.candidateReviewRows++;
    for (const reason of row.reviewReasons) summary.byCandidateReason[reason] = (summary.byCandidateReason[reason] ?? 0) + 1;
  }
  for (const row of shard.migration) {
    if (row.status === 'one-to-one-candidate') summary.oneToOneCandidates++;
    else summary.publishedReviewRows++;
    for (const reason of row.reasons) summary.byMigrationReason[reason] = (summary.byMigrationReason[reason] ?? 0) + 1;
  }
}

export async function hashIdentityEvidence(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function validIdentitySummary(summary, manifest, digest) {
  if (!summary || summary.schema !== IDENTITY_SCHEMA || !/^[a-f0-9]{64}$/.test(digest ?? '') ||
    summary.sha256 !== digest || summary.shards !== manifest.shardCount || summary.publishedRows !== manifest.rowCount) return false;
  const fields = ['shards', 'sourceClaims', 'calculatedClaims', 'candidates', 'publishedRows', 'oneToOneCandidates',
    'publishedReviewRows', 'unpublishedCandidates', 'candidateReviewRows'];
  if (!fields.every(field => Number.isSafeInteger(summary[field]) && summary[field] >= 0)) return false;
  const validCounts = (counts, max) => counts && typeof counts === 'object' && !Array.isArray(counts) &&
    Object.values(counts).every(count => Number.isSafeInteger(count) && count > 0 && count <= max);
  return summary.shards > 0 && summary.candidates > 0 && summary.sourceClaims > 0 &&
    summary.oneToOneCandidates + summary.publishedReviewRows === summary.publishedRows &&
    summary.unpublishedCandidates <= summary.candidates && summary.candidateReviewRows <= summary.candidates &&
    validCounts(summary.byCandidateReason, summary.candidateReviewRows) && validCounts(summary.byMigrationReason, summary.publishedReviewRows);
}
