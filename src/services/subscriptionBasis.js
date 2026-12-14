import { isCalendarBasis } from '../../shared/calendar-basis.js';

// Match the Worker's multi-authority rule using the rolling years, not the
// displayed calendar. Keep the current UTC year's default order, but only
// offer an authority published for every feed year. Null means no ambiguity;
// an empty array means an explicit basis is required but none is shared.
export function rollingSubscriptionBases(qualities) {
  const choices = qualities.map(quality => quality.status === 'complete'
    ? (quality.officialScopes ?? (quality.officialScope ? [quality.officialScope] : []))
      .map(scope => scope.basis).filter(isCalendarBasis)
    : []);
  return choices.some(bases => bases.length > 1)
    ? choices[0].filter(basis => choices.every(bases => bases.includes(basis)))
    : null;
}
