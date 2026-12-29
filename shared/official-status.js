// Shared export/validation semantics. The region request mode is not the
// verification status of each event. Regional ICS events of a reviewed calendar
// carry explicit scope and evidence fields so preflight cannot accept national fallback.
export const OFFICIAL_VERIFICATIONS = ['official-confirmed','official-rule-derived','official-announced'];
/** Calculated from reviewed holiday rules; the authority has not confirmed the dates. */
export const PROJECTED_VERIFICATION = 'rule-projected';
/** @param {unknown} value */
export function isOfficialVerification(value) {
  return typeof value==='string' && OFFICIAL_VERIFICATIONS.includes(value);
}
/** A row of a reviewed calendar, whether its dates are official or calculated.
 * @param {unknown} value */
export function isScopeVerification(value) {
  return value===PROJECTED_VERIFICATION || isOfficialVerification(value);
}
/** Dates without official confirmation are tentative in calendar clients.
 * @param {unknown} value */
export function isTentative(value) {
  return value==='rule-predicted' || value===PROJECTED_VERIFICATION;
}
/** @param {{verification?: string, jurisdiction?: string, officialEvidence?: {path?: string, status?: string, basis?: string}}} row */
export function isRegionScopeRow(row) {
  return isScopeVerification(row.verification) && typeof row.jurisdiction==='string' &&
    row.officialEvidence?.status===row.verification && row.officialEvidence?.path===row.jurisdiction &&
    ['regional-bank','regional-statutory','regional-state-employee'].includes(row.officialEvidence?.basis??'');
}
/** @param {{verification?: string, officialEvidence?: {path?: string, status?: string, basis?: string}}} row */
export function officialIcsFields(row) {
  const evidence=row.officialEvidence;
  if(!evidence || !isScopeVerification(row.verification) || evidence.status!==row.verification ||
    typeof evidence.path!=='string' || !/^[A-Z]{2}(?:\/[A-Z0-9_-]+){0,2}$/.test(evidence.path) ||
    !['national-statutory','federal-observed','regional-bank','regional-statutory','regional-state-employee'].includes(evidence.basis??'')) return [];
  return [`X-HOLIDAY-VERIFICATION:${row.verification}`,`X-HOLIDAY-SCOPE:${evidence.path}`,`X-HOLIDAY-BASIS:${evidence.basis}`];
}
/** The same row with official dates only: for pages that claim an official calendar.
 * @param {{verification?: string, jurisdiction?: string, officialEvidence?: {path?: string, status?: string, basis?: string}}} row */
export function isOfficialRegionRow(row) {
  return isOfficialVerification(row.verification) && isRegionScopeRow(row);
}
