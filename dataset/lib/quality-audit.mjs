// H2-A: review signals are evidence of a discrepancy, not proof that the
// engine or the official sample is wrong. Do not fix or suppress rows here.
import { assert, isCountry, isYear, isDate, nonempty, sortUnique, canonicalJson } from './contract.mjs';

export const AUDIT_SCHEMA = 'global-holiday-quality-audit-v1';
const DATE_BASES = new Set(['national-public', 'federal-observed-workdays', 'regional-bank-holidays']);
const ISSUE_RULES = [
  ['national holiday absent in ', 'national-region-gap', 'jurisdiction-conflict', 'P1', 'Compare national law and actual regional rules; do not infer which side is wrong.'],
  ['state holiday absent in region(s):', 'state-region-gap', 'jurisdiction-conflict', 'P1', 'Verify statewide coverage and any child-region exception.'],
  ['classification conflict:', 'classification-conflict', 'legal-classification', 'P1', 'Retain distinct legal variants and compare official sources.'],
  ['no English name, local name used:', 'missing-english-name', 'translation', 'P2', 'Verify the local name and add a reviewed translation.'],
  ['local name conflict:', 'local-name-conflict', 'translation', 'P2', 'Verify names by jurisdiction and preserve aliases.'],
  ['observance UID spelling collision:', 'observance-name-collision', 'identity-duplicate', 'P2', 'Compare source identities before deduplicating.']
];

export function classifyGeneratorIssue(country, year, message) {
  assert(isCountry(country) && isYear(year) && nonempty(message), 'invalid generator issue');
  const [, code, category, priority, action] = ISSUE_RULES.find(([prefix]) => message.startsWith(prefix)) ??
    ['', 'unclassified', 'unclassified', 'P1', 'Investigate the new warning; do not discard it.'];
  return { country, year, code, category, priority, action, evidence: message, status: 'needs-review' };
}

function rowEvidence(row) {
  return {
    id: row.id, date: row.date, name: row.name, localName: row.localName,
    providerType: row.providerType ?? null, type: row.type, scope: row.scope,
    global: row.global, jurisdictions: row.jurisdictions, substitute: row.substitute
  };
}

// This is diagnostic for the v1 contract only. The provider's label is not
// itself legal certification. Quantify the two different classification
// effects of the legacy majority rule without changing public assets yet.
export function auditLegacyRegionalRows(shard) {
  assert(isCountry(shard.country) && isYear(shard.year) && Array.isArray(shard.holidays), 'invalid audit shard');
  const issues = [];
  for (const row of shard.holidays) {
    if (row.global || row.providerType !== 'public') continue;
    const demoted = row.type !== 'public';
    const defaultIncluded = row.scope === 'public';
    if (demoted) issues.push({
      country: shard.country, year: shard.year, code: 'regional-public-demoted',
      category: 'legal-classification', priority: 'P1', status: 'needs-review',
      action: 'Preserve regional statutory nature independently of default visibility.', row: rowEvidence(row)
    });
    if (defaultIncluded) issues.push({
      country: shard.country, year: shard.year, code: 'regional-public-in-default',
      category: 'national-region-mixing', priority: 'P1', status: 'needs-review',
      action: 'Review country default policy separately from applicable jurisdictions.', row: rowEvidence(row)
    });
  }
  return issues;
}

function coversState(row, country, state, inventory) {
  if (row.global && row.jurisdictions.includes(country)) return true;
  const path = `${country}/${state}`;
  if (row.jurisdictions.includes(path)) return true;
  const children = inventory.filter(id => id.startsWith(`${path}/`));
  return children.length > 0 && children.every(id => row.jurisdictions.includes(id));
}

// Compare the actual serialized shard, not a second engine call. The date
// basis is mandatory because federal observed workdays, statutory days and
// regional bank holidays are not interchangeable. A date-only match cannot
// establish name, legal category, substitute linkage or full accuracy.
export function auditPublishedCalendar(shard, spec, inventory) {
  assert(isCountry(shard.country) && isYear(shard.year) && Array.isArray(shard.holidays), 'invalid audit shard');
  assert(spec.country === shard.country && spec.year === shard.year &&
    nonempty(spec.authority) && nonempty(spec.reference) && DATE_BASES.has(spec.dateBasis), 'invalid published calendar spec');
  assert(Array.isArray(inventory) && inventory.includes(shard.country), 'invalid jurisdiction inventory');
  const regional = spec.dateBasis === 'regional-bank-holidays';
  assert(regional === Boolean(spec.state), 'calendar state/basis mismatch');
  assert(!regional || (/^[A-Z0-9_-]+$/.test(spec.state) && inventory.includes(`${spec.country}/${spec.state}`)), 'unknown calendar state');
  assert(Array.isArray(spec.dates) && spec.dates.length > 0, 'empty official dates');
  const expected = spec.dates.map(date => `${spec.year}-${date}`).sort();
  assert(new Set(expected).size === expected.length && expected.every(d => isDate(d, spec.year)), 'invalid official dates');
  const legal = shard.holidays.filter(row => row.providerType === 'public' || row.type === 'public');
  // Bank labels are potentially in-scope for the regional bank calendar;
  // do not turn this into a nationwide-public assertion.
  const eligible = regional ? shard.holidays.filter(row => legal.includes(row) || row.providerType === 'bank') : legal;
  const rows = eligible.filter(row => regional
    ? coversState(row, shard.country, spec.state, inventory)
    : row.global && row.jurisdictions.includes(shard.country));
  const actual = sortUnique(rows.map(row => row.date));
  const missing = expected.filter(date => !actual.includes(date));
  const extra = rows.filter(row => !expected.includes(row.date)).map(rowEvidence);
  // OPM compares federal observed workdays; a nominal Saturday/Sunday date
  // may legitimately coexist with its substitute. Keep it visible as an
  // unresolved scope difference, never auto-delete or claim a false holiday.
  const defaultRows = regional ? [] : shard.holidays.filter(row => row.scope === 'public');
  const defaultDates = sortUnique(defaultRows.map(row => row.date));
  return {
    country: spec.country, state: spec.state ?? null, year: spec.year,
    authority: spec.authority, reference: spec.reference, dateBasis: spec.dateBasis,
    expectedDateCount: expected.length, actualDateCount: actual.length,
    matchedDateCount: expected.length - missing.length, missing, extra,
    exactDateMatch: missing.length === 0 && extra.length === 0,
    reviewRequired: missing.length > 0 || extra.length > 0,
    countryDefault: regional ? null : {
      missing: expected.filter(date => !defaultDates.includes(date)),
      extra: defaultRows.filter(row => !expected.includes(row.date)).map(rowEvidence)
    },
    verification: 'date-only-review'
  };
}

function officialReviewIssues(calendars, layer) {
  return calendars.flatMap(calendar => {
    const base = {
      country: calendar.country, state: calendar.state ?? null, year: calendar.year,
      authority: calendar.authority, reference: calendar.reference,
      dateBasis: calendar.dateBasis ?? null, layer, status: 'needs-review'
    };
    return [
      ...calendar.missing.map(date => ({ ...base, date, code: 'official-date-missing',
        category: 'possible-missing-holiday', priority: 'P1',
        action: 'Verify legal scope, source and rule; check the final published record.' })),
      ...calendar.extra.map(row => ({ ...base, row, code: 'official-date-extra',
        category: 'possible-extra-holiday', priority: 'P1',
        action: 'Check nominal versus observed date, legal scope and annual notice before removing or reclassifying.' }))
    ];
  });
}

function countBy(rows, field) {
  const counts = new Map();
  for (const row of rows) counts.set(row[field], (counts.get(row[field]) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => String(a).localeCompare(String(b), 'en')));
}

// Accept H1.5 reports too. If a section was not measured, return null, not
// zero. Preserve every original warning and both official comparison layers.
export function summarizeQualityReport(report) {
  assert(Array.isArray(report.reviewSignals) && Array.isArray(report.officialCalendars) &&
    Array.isArray(report.officialChecks) && Array.isArray(report.failures), 'invalid dataset report');
  const generator = report.reviewSignals.flatMap(entry => {
    assert(Array.isArray(entry.issues), 'invalid issue list');
    return entry.issues.map(message => classifyGeneratorIssue(entry.country, entry.year, message));
  });
  const regional = report.legacyRegionalIssues ?? null;
  const published = report.publishedCalendars ?? null;
  assert(regional === null || Array.isArray(regional), 'invalid regional audit');
  assert(published === null || Array.isArray(published), 'invalid published audit');
  // Country-default visibility is a different question from nationwide legal
  // coverage. Regional-only profiles never measure this layer.
  const defaults = (published ?? []).filter(x => x.countryDefault != null).map(x => ({
    ...x, ...x.countryDefault,
    matchedDateCount: x.expectedDateCount - x.countryDefault.missing.length,
    exactDateMatch: x.countryDefault.missing.length === 0 && x.countryDefault.extra.length === 0
  }));
  const stats = rows => ({
    count: rows.length, affectedShards: new Set(rows.map(row => `${row.country}/${row.year}`)).size,
    byCode: countBy(rows, 'code'), byCategory: countBy(rows, 'category'),
    byPriority: countBy(rows, 'priority'), byCountry: countBy(rows, 'country'), byYear: countBy(rows, 'year')
  });
  const officialStats = calendars => ({
    specs: calendars.length, exactDateMatches: calendars.filter(x => x.exactDateMatch).length,
    expectedDates: calendars.reduce((sum, x) => sum + x.expectedDateCount, 0),
    matchedDates: calendars.reduce((sum, x) => sum + x.matchedDateCount, 0),
    missingDates: calendars.reduce((sum, x) => sum + x.missing.length, 0),
    extraRows: calendars.reduce((sum, x) => sum + x.extra.length, 0)
  });
  return {
    schema: AUDIT_SCHEMA, inputHash: report.inputHash ?? null, manifest: report.manifest ?? null,
    generator: stats(generator), legacyRegional: regional === null ? null : stats(regional),
    officialEngine: officialStats(report.officialCalendars),
    officialPublished: published === null ? null : officialStats(published),
    officialPublishedCountryDefault: defaults.length ? officialStats(defaults) : null,
    officialSamples: { total: report.officialChecks.length, passed: report.officialChecks.filter(check => check.passed === true).length },
    buildFailures: report.failures.length,
    issues: generator,
    officialReviewIssues: { engine: officialReviewIssues(report.officialCalendars, 'engine'),
      published: published === null ? null : officialReviewIssues(published, 'published'),
      publishedCountryDefault: defaults.length ? officialReviewIssues(defaults, 'published-country-default') : null }
  };
}

// Validate the successful report against the actual manifest and configured
// comparison profiles, not just its version or the presence of a few arrays.
// The cache additionally binds the exact report bytes to the asset hashes.
export function validateAuditReport(report, manifest, checks, specs) {
  const same = (a, b) => canonicalJson(a) === canonicalJson(b);
  const identity = x => [x.country, x.state ?? null, x.year, x.authority, x.reference, x.dateBasis];
  const validDiff = (entry, expected, year) => Array.isArray(entry?.missing) && Array.isArray(entry.extra) &&
    new Set(entry.missing).size === entry.missing.length && entry.missing.every(date => expected.includes(date)) &&
    entry.extra.every(row => isDate(row?.date, year) && !expected.includes(row.date) && nonempty(row.name));
  const validCalendar = (entry, spec, published) => {
    const expected = spec.dates.map(date => `${spec.year}-${date}`);
    if (!validDiff(entry, expected, spec.year)) return false;
    const exact = entry.missing.length === 0 && entry.extra.length === 0;
    if (entry.expectedDateCount !== expected.length || entry.matchedDateCount !== expected.length - entry.missing.length ||
      entry.actualDateCount !== entry.matchedDateCount + new Set(entry.extra.map(row => row.date)).size ||
      entry.exactDateMatch !== exact || entry.reviewRequired !== !exact) return false;
    if (!published) return entry.missing.length === 0;
    return entry.verification === 'date-only-review' && (spec.state
      ? entry.countryDefault === null : validDiff(entry.countryDefault, expected, spec.year));
  };
  const covers = (entries, published) => Array.isArray(entries) && entries.length === specs.length &&
    specs.every(spec => {
      const matches = entries.filter(entry => same(identity(entry), identity(spec)));
      return matches.length === 1 && validCalendar(matches[0], spec, published);
    });
  try {
    if (!report || report.schema !== manifest.schema || report.sourceVersion !== manifest.sourceVersion ||
      report.inputHash !== manifest.inputHash || !same(report.manifest, manifest) ||
      !Array.isArray(report.failures) || report.failures.length !== 0 ||
      !Array.isArray(report.reviewSignals) || !Array.isArray(report.legacyRegionalIssues) ||
      !Array.isArray(report.officialChecks)) return false;
    if (!report.reviewSignals.every(entry => isCountry(entry.country) && isYear(entry.year) &&
      Array.isArray(entry.issues) && entry.issues.length > 0 && entry.issues.every(nonempty))) return false;
    if (!report.legacyRegionalIssues.every(entry => isCountry(entry.country) && isYear(entry.year) &&
      nonempty(entry.code) && nonempty(entry.category) && nonempty(entry.priority) && isDate(entry.row?.date, entry.year))) return false;
    const samples = entries => entries.map(entry => canonicalJson(entry)).sort();
    if (!same(samples(report.officialChecks), samples(checks.map(check => ({ ...check, passed: true }))))) return false;
    if (!covers(report.officialCalendars, false) || !covers(report.publishedCalendars, true)) return false;
    return same(report.qualityAudit, summarizeQualityReport(report));
  } catch {
    return false;
  }
}
