// Read-only legal evidence preview, never a holiday/ICS publication.
import registry from '../dataset/config/us-legal-review.json' with { type: 'json' };
import { validateUsLegalEvidence, sundayObserved } from '../dataset/lib/us-legal-review.mjs';
import { LEGAL_REVIEW_BASIS } from '../shared/calendar-basis.js';
import { parsePublicJurisdictionSelection } from '../shared/holiday-jurisdictions.js';
import { parseYearParam } from './holidays.js';
import { apiError, guardReadRequest, READ_CORS_HEADERS } from './http.js';

export function handleLegalReview(request) {
  const guarded = guardReadRequest(request);
  if (guarded) return guarded;
  const params = new URL(request.url).searchParams;
  const countries = params.getAll('country');
  const bases = params.getAll('calendarBasis');
  if (countries.length !== 1 || countries[0] !== 'US' || params.has('countries') ||
      bases.length !== 1 || bases[0] !== LEGAL_REVIEW_BASIS || params.has('scope') ||
      params.getAll('year').length !== 1) return apiError('Select an exact legal evidence preview.', 400);
  const { jurisdiction, error } = parsePublicJurisdictionSelection(params, countries);
  const year = parseYearParam(params);
  if (error || !jurisdiction || year === null) return apiError('Invalid legal review selection.', 400);
  const scope = registry.scopes.find(entry => entry.path === jurisdiction && entry.year === year);
  if (!scope) return apiError('No legal evidence preview for this region and year.', 404);
  try { validateUsLegalEvidence(registry); }
  catch { return apiError('Legal review evidence is invalid.', 503); }
  return new Response(JSON.stringify({
    schema: 'global-holiday-legal-preview-v1', revision: registry.revision,
    countryCode: scope.country, jurisdiction: scope.path, year: scope.year,
    calendarBasis: LEGAL_REVIEW_BASIS, state: scope.state, coverage: scope.coverage,
    designationStatus: scope.designations.status, checkedOn: registry.checkedOn,
    sources: scope.sourceIds.map(id => ({ id, ...registry.sources[id] })),
    events: scope.events.map(event => ({ key: event.key, clause: event.clause, name: event.name,
      nominalDate: event.nominalDate, statuteDate: sundayObserved(event.nominalDate), manualDate: event.manualDate,
      dateDisagreement: Boolean(event.reviewReason) }))
  }), { headers: { ...READ_CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
