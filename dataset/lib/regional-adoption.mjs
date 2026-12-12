// Build the canonical exact-path ledger from the frozen B1 source evidence.
// Retain compatible national UIDs; every unresolved candidate is a distinct
// source/path identity, never an inferred alias or reused historical UID.
import { createHash } from 'node:crypto';
import { assert, canonicalJson, sortUnique } from './contract.mjs';
import { allocateIdentity } from './identity-adoption.mjs';
import { REGIONAL_SCHEMA, regionIssues, validRegionalLedger, validRegionalReview } from '../../shared/regional-ledger.js';

const token = (prefix, parts) => `${prefix}-${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
const add = (map, key, item) => { if (!map.has(key)) map.set(key, []); map.get(key).push(item); };
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;

// B1 slots are country-wide evidence coordinates, not regional identity
// allocations. Include every exact claim (even retained candidates) and share
// a slot across legal variants on the same date within one path/rule/role.
const pathRuleRole = (row, path) => JSON.stringify([path, row.source, row.sourceKey, row.role]);
function regionalSlots(shard) {
  const dates = new Map();
  for (const row of shard.records) for (const path of row.observedPaths) {
    const key = pathRuleRole(row, path);
    if (!dates.has(key)) dates.set(key, new Set());
    dates.get(key).add(row.date);
  }
  return new Map([...dates].map(([key, values]) => [key,
    new Map([...values].sort().map((date, index) => [date, index + 1]))]));
}

export function buildRegionalLedger(shard, publicRows, reviewedDecisions = []) {
  const allocations = allocateIdentity(shard);
  const adopted = new Map([...allocations.values()].filter(row => row.identity.status === 'adopted').map(row => [row.id, row]));
  const slots = regionalSlots(shard);
  const records = [], links = new Map();
  for (const row of shard.records) {
    const old = adopted.get(row.id);
    const base = { candidateId: row.id, date: row.date, name: row.name, localName: row.localName,
      source: row.source, sourceKey: row.sourceKey, ...(row.sourceVersion ? { sourceVersion: row.sourceVersion } : {}),
      type: row.type, providerType: row.providerType, legalNature: row.legalNature, role: row.role, slot: row.slot,
      applicability: row.applicability, verification: 'rule-predicted',
      legacyIds: [...row.legacyPublishedIds].sort(), reviewReasons: [...row.reviewReasons].sort() };
    const push = variant => { records.push(variant); for (const legacy of variant.legacyIds) add(links, legacy, variant.id); };
    const labels = row.labels.map(label => ({ name: label.name, localName: label.localName, paths: [...label.paths].sort() }));
    if (old || row.applicability === 'country-context-only') {
      const id = row.id;
      push({ ...base, id, holidayKey: row.holidayKey, occurrenceId: row.occurrenceId,
        icsUid: old?.icsUid ?? `${id}@global-holiday-calendar`, allocation: old ? 'retained' : 'new',
        paths: [...row.observedPaths].sort(), labels });
    } else {
      for (const path of row.observedPaths) {
        const label = labels.find(entry => entry.paths.includes(path));
        assert(label, 'missing path label');
        // Explicit jurisdiction anchor is required even if two rules happen
        // to share a name/date or the upstream rule string is generic.
        const holidayKey = token('hk1', ['regional-v1', shard.country, row.source, row.sourceKey, path]);
        const slot = slots.get(pathRuleRole(row, path)).get(row.date);
        const occurrenceId = token('oc1', [holidayKey, shard.year, row.role, slot]);
        const id = token('ev1', [occurrenceId, row.providerType]);
        push({ ...base, id, holidayKey, occurrenceId, slot, icsUid: `${id}@global-holiday-calendar`, allocation: 'new',
          name: label.name, localName: label.localName, paths: [path], labels: [{ ...label, paths: [path] }] });
      }
    }
  }
  const legacyDecisions = shard.migration.map(edge => ({ legacyId: edge.publishedId, publishedUid: edge.publishedUid,
    candidateIds: [...edge.candidateIds].sort(), variantIds: sortUnique(links.get(edge.publishedId) ?? []),
    action: edge.status === 'one-to-one-candidate' ? 'retain-adopted-uid' : 'retain-legacy-separate-variants',
    reasons: [...edge.reasons].sort() }));
  const ledger = { schema: REGIONAL_SCHEMA, country: shard.country, year: shard.year,
    sourceClaims: shard.sourceClaims, calculatedClaims: shard.calculatedClaims, recordCount: records.length,
    records: records.sort((a,b) => cmp(a.date,b.date) || cmp(a.id,b.id)),
    legacyDecisions: legacyDecisions.sort((a,b) => cmp(a.legacyId,b.legacyId)),
    reviewedDecisions: [...reviewedDecisions].sort((a,b) => cmp(canonicalJson(a),canonicalJson(b))) };
  assert(validRegionalLedger(ledger, shard.country, shard.year, shard.jurisdictionInventory, publicRows), 'invalid regional ledger');
  return ledger;
}

export function verifyRegionalLedger(ledger, shard, publicRows, reviews = []) {
  assert(canonicalJson(ledger) === canonicalJson(buildRegionalLedger(shard, publicRows, reviews)), 'regional evidence projection mismatch');
}

export function newRegionalSummary() {
  return { schema: REGIONAL_SCHEMA, shards: 0, sourceClaims: 0, calculatedClaims: 0, variants: 0,
    retainedVariants: 0, newVariants: 0, legacyRetained: 0, legacySeparated: 0,
    reviewedDecisions: 0, pathYears: 0, publicReady: 0, publicBlocked: 0, allReady: 0, allBlocked: 0, byCountry: {}, byIssue: {} };
}
export function addRegionalShard(summary, ledger, inventory) {
  summary.shards++; summary.sourceClaims += ledger.sourceClaims; summary.calculatedClaims += ledger.calculatedClaims;
  summary.variants += ledger.recordCount; summary.reviewedDecisions += ledger.reviewedDecisions.length;
  for (const row of ledger.records) summary[row.allocation === 'retained' ? 'retainedVariants' : 'newVariants']++;
  for (const row of ledger.legacyDecisions) summary[row.action === 'retain-adopted-uid' ? 'legacyRetained' : 'legacySeparated']++;
  const country = summary.byCountry[ledger.country] ??= { pathYears: 0, publicReady: 0, publicBlocked: 0, allReady: 0, allBlocked: 0 };
  const queue = [];
  for (const path of inventory.filter(path => path !== ledger.country).sort()) {
    summary.pathYears++; country.pathYears++;
    for (const scope of ['public', 'all']) {
      const issues = regionIssues(ledger, path, scope);
      const field = `${scope}${issues.length ? 'Blocked' : 'Ready'}`;
      summary[field]++; country[field]++;
      if (issues.length) queue.push({ path, scope, issues });
      for (const issue of issues) summary.byIssue[`${scope}:${issue.code}`] = (summary.byIssue[`${scope}:${issue.code}`] ?? 0) + 1;
    }
  }
  return { country: ledger.country, year: ledger.year, blocked: queue };
}

export function validRegionalSummary(summary, manifest, identity) {
  if (!summary || summary.schema !== REGIONAL_SCHEMA || summary.shards !== manifest.shardCount ||
      summary.sourceClaims !== identity.sourceClaims || summary.calculatedClaims !== identity.calculatedClaims ||
      summary.legacyRetained !== identity.oneToOneCandidates || summary.legacySeparated !== identity.publishedReviewRows ||
      summary.variants !== summary.retainedVariants + summary.newVariants || summary.retainedVariants !== summary.legacyRetained ||
      summary.pathYears !== summary.publicReady + summary.publicBlocked || summary.pathYears !== summary.allReady + summary.allBlocked) return false;
  return Object.keys(summary.byCountry ?? {}).length === manifest.countryCount;
}

export function regionalReviewIndex(config) {
  assert(config?.schema === 'global-holiday-regional-reviews-v1' && Array.isArray(config.decisions), 'invalid regional review registry');
  const byShard = new Map(), seen = new Set();
  for (const review of config.decisions) {
    assert(validRegionalReview(review), 'invalid reviewed regional decision');
    const key = canonicalJson([review.country, review.year, review.path, review.ancestor, review.candidateId]);
    assert(!seen.has(key), 'duplicate reviewed regional decision');
    seen.add(key);
    add(byShard, `${review.country}/${review.year}`, review);
  }
  return byShard;
}

export function validRegionalRegistry(registry, summary, manifest, identity, reviews) {
  if (!validRegionalSummary(summary, manifest, identity) || manifest.regionalSchema !== REGIONAL_SCHEMA ||
      manifest.regionalVariantCount !== summary.variants || manifest.regionalPathYears !== summary.pathYears ||
      summary.reviewedDecisions !== reviews.decisions.length || registry.regionalPolicy?.schema !== REGIONAL_SCHEMA) return false;
  return ['variants', 'retainedVariants', 'newVariants', 'legacyRetained', 'legacySeparated', 'pathYears',
    'publicReady', 'publicBlocked', 'allReady', 'allBlocked', 'reviewedDecisions'].every(field =>
    Number.isSafeInteger(summary[field]) && summary[field] >= 0 && registry.regionalPolicy[field] === summary[field]);
}
