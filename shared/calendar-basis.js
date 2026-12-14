// An explicit basis is a strict selection, not a preference or region mode.
/** @typedef {'regional-bank' | 'regional-statutory' | 'regional-state-employee'} CalendarBasis */
export const LEGAL_REVIEW_BASIS = 'regional-legal-definition';
/**
 * @param {unknown} value
 * @returns {value is CalendarBasis}
 */
export function isCalendarBasis(value) {
  return value === 'regional-bank' || value === 'regional-statutory' || value === 'regional-state-employee';
}
/**
 * @param {URLSearchParams} params
 * @param {string | null} jurisdiction
 * @param {string} scope
 * @returns {{basis: CalendarBasis | null, error: string | null}}
 */
export function parseCalendarBasis(params, jurisdiction, scope) {
  const values = params.getAll('calendarBasis');
  if (!values.length) return { basis: null, error: null };
  const scopes = params.getAll('scope');
  if (values.length !== 1 || !jurisdiction || scope !== 'public' ||
      scopes.length > 1 || (scopes.length === 1 && scopes[0] !== 'public') ||
      !isCalendarBasis(values[0])) {
    return { basis: null, error: 'Select a reviewed public regional calendar basis.' };
  }
  return { basis: values[0], error: null };
}
