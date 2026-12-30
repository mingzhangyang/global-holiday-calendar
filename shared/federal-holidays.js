// Federal general holidays that date-holidays lists by province only. They
// belong on the national list, but bind federally regulated employers rather
// than every province, so a province without one is not a data gap.
// Reviewed dates: official-evidence.json, ca-2026-federal-entitlement-nominal
// (Canada Labour Code). `paths` adds the provinces and territories where the
// day is also a statutory holiday but the engine does not say so.
export const FEDERAL_HOLIDAYS = {
  CA: [
    { rule: 'monday before 05-25', name: 'Victoria Day', paths: ['CA'] },
    { rule: '09-30 since 2021', name: 'National Day for Truth and Reconciliation', paths: ['CA', 'CA/BC', 'CA/MB', 'CA/NT', 'CA/NU', 'CA/PE', 'CA/YT'] },
    { rule: '2nd monday after 10-01', name: 'Thanksgiving', paths: ['CA'] },
    { rule: '11-11', name: 'Remembrance Day', paths: ['CA'] },
    { rule: '12-26', name: 'Boxing Day', paths: ['CA'] }
  ]
};

export const isFederalRule = (country, rule) => (FEDERAL_HOLIDAYS[country] ?? []).some(holiday => holiday.rule === rule);
