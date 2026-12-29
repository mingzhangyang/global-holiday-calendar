import { isCalendarBasis } from '../../shared/calendar-basis.js';

// Match the Worker's multi-authority rule using the rolling years, not the
// displayed calendar. Offer authorities of the current UTC year in its default
// order, those published for every feed year first; the Worker serves the
// others through the current year. Null means no ambiguity; an empty array
// means an explicit basis is required but the current year has none.
// Pin even a single authority while a later year has no calendar: that year may
// be published with several, and then an unpinned address would stop working.
export function rollingSubscriptionBases(qualities) {
  const choices = qualities.map(quality => quality.status === 'complete'
    ? (quality.officialScopes ?? (quality.officialScope ? [quality.officialScope] : []))
      .map(scope => scope.basis).filter(isCalendarBasis)
    : []);
  const [current] = choices;
  const pending = current.length > 0 && qualities.some(quality => quality.status !== 'complete');
  if (!pending && !choices.some(bases => bases.length > 1)) return null;
  const shared = current.filter(basis => choices.every(bases => bases.includes(basis)));
  return [...shared, ...current.filter(basis => !shared.includes(basis))];
}
