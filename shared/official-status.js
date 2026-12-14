// Shared export/validation semantics. The region request mode is not the
// verification status of each event. Confirmed regional ICS events carry
// explicit scope and evidence fields so preflight cannot accept national fallback.
export const OFFICIAL_VERIFICATIONS = ['official-confirmed','official-rule-derived','official-announced'];
/** @param {unknown} value */
export function isOfficialVerification(value) {
  return typeof value==='string' && OFFICIAL_VERIFICATIONS.includes(value);
}
/** @param {{verification?: string, jurisdiction?: string, officialEvidence?: {path?: string, status?: string, basis?: string}}} row */
export function isOfficialRegionRow(row) {
  return isOfficialVerification(row.verification) && typeof row.jurisdiction==='string' &&
    row.officialEvidence?.status===row.verification && row.officialEvidence?.path===row.jurisdiction &&
    ['regional-bank','regional-statutory','regional-state-employee'].includes(row.officialEvidence?.basis??'');
}
/** @param {{verification?: string, officialEvidence?: {path?: string, status?: string, basis?: string}}} row */
export function officialIcsFields(row) {
  const evidence=row.officialEvidence;
  if(!evidence || !isOfficialVerification(row.verification) || evidence.status!==row.verification ||
    typeof evidence.path!=='string' || !/^[A-Z]{2}(?:\/[A-Z0-9_-]+){0,2}$/.test(evidence.path) ||
    !['national-statutory','federal-observed','regional-bank','regional-statutory','regional-state-employee'].includes(evidence.basis??'')) return [];
  return [`X-HOLIDAY-VERIFICATION:${row.verification}`,`X-HOLIDAY-SCOPE:${evidence.path}`,`X-HOLIDAY-BASIS:${evidence.basis}`];
}
