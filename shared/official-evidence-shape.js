// Runtime validation for provenance received from API responses or caches.
import { OFFICIAL_VERIFICATIONS, PROJECTED_VERIFICATION } from './official-status.js';
const text = value => typeof value === 'string' && value.trim().length > 0;
const bases = ['national-statutory', 'federal-observed', 'regional-bank', 'regional-statutory', 'regional-state-employee'];
const statuses = [...OFFICIAL_VERIFICATIONS, PROJECTED_VERIFICATION];
const nullableText = value => value === null || text(value);
const secureUrl = value => {
  if (!text(value) || !/^https:\/\/[^\s]+$/.test(value)) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
};

/** @param {any} scope @param {string} path */
export function validOfficialRegionScope(scope, path) {
  return !!scope && scope.path === path && text(scope.id) && text(scope.revision) &&
    (scope.projected === undefined || scope.projected === true) &&
    ['regional-bank', 'regional-statutory', 'regional-state-employee'].includes(scope.basis);
}

/** @param {any} evidence */
export function validOfficialEvidence(evidence) {
  if (!evidence || !text(evidence.scopeId) || !text(evidence.revision) ||
      !text(evidence.path) || !/^[A-Z]{2}(?:\/[A-Z0-9_-]+){0,2}$/.test(evidence.path) ||
      !bases.includes(evidence.basis) || !text(evidence.scopeNote) ||
      !nullableText(evidence.correctionId) || !Array.isArray(evidence.sourceIds) ||
      !evidence.sourceIds.length || !evidence.sourceIds.every(text) ||
      new Set(evidence.sourceIds).size !== evidence.sourceIds.length ||
      !Array.isArray(evidence.references) || evidence.references.length !== evidence.sourceIds.length) return false;
  const ids = new Set(evidence.sourceIds);
  if (!evidence.references.every(ref => ref && text(ref.id) && ids.delete(ref.id) &&
      text(ref.authority) && text(ref.document) && secureUrl(ref.url))) return false;
  return evidence.status === 'outside-reviewed-scope'
    ? evidence.officialId === null && evidence.officialRole === null && text(evidence.correctionId) && text(evidence.reason)
    : statuses.includes(evidence.status) && text(evidence.officialId) && text(evidence.officialRole);
}
