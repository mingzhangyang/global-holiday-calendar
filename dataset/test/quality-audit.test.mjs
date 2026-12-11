import { test } from 'vitest';
import assert from 'node:assert/strict';
import { auditLegacyRegionalRows, auditPublishedCalendar, classifyGeneratorIssue, summarizeQualityReport } from '../lib/quality-audit.mjs';

const row = (date, name, extra = {}) => ({
  id: `${date}-${name}`, date, name, localName: name, type: 'public', scope: 'public',
  providerType: 'public', global: true, jurisdictions: ['XX'], substitute: false, ...extra
});
const shard = holidays => ({ country: 'XX', year: 2027, holidays });
const spec = (dates, extra = {}) => ({ country: 'XX', year: 2027, authority: 'Fixture authority',
  reference: 'https://example.invalid/calendar', dateBasis: 'national-public', dates, ...extra });
const regional = (date, name, jurisdictions, extra = {}) => row(date, name, { global: false, jurisdictions, ...extra });
const inventory = ['XX', 'XX/A', 'XX/A/C', 'XX/A/D', 'XX/B'];

test('classifies every known generator signal and retains unknown signals verbatim', () => {
  const cases = [
    ['national holiday absent in 2 region(s): uid XX/A,XX/B', 'national-region-gap'],
    ['state holiday absent in region(s): uid XX/A/C', 'state-region-gap'],
    ['classification conflict: uid (kept public)', 'classification-conflict'],
    ['no English name, local name used: uid', 'missing-english-name'],
    ['local name conflict: uid XX/A', 'local-name-conflict'],
    ['observance UID spelling collision: name', 'observance-name-collision'],
    ['unrecognized future signal', 'unclassified']
  ];
  for (const [message, code] of cases) {
    const issue = classifyGeneratorIssue('XX', 2027, message);
    assert.equal(issue.code, code);
    assert.equal(issue.evidence, message);
    assert.equal(issue.status, 'needs-review');
    assert.equal(issue.country, 'XX');
    assert.equal(issue.year, 2027);
  }
});

test('counts legacy demotion separately from regional rows appearing by default', () => {
  const demoted = regional('2027-03-01', 'A day', ['XX/A'], { type: 'cultural', scope: 'extended' });
  const majority = regional('2027-04-01', 'AB day', ['XX/A', 'XX/B']);
  const bank = regional('2027-05-01', 'Bank day', ['XX/A'], { type: 'observance', scope: 'extended', providerType: 'bank' });
  const data = shard([row('2027-01-01', 'New Year'), demoted, majority, bank]);
  const before = structuredClone(data);
  assert.deepEqual(auditLegacyRegionalRows(data).map(x => x.code), ['regional-public-demoted', 'regional-public-in-default']);
  assert.deepEqual(data, before);
});

test('compares national coverage against actual published rows in both directions', () => {
  const data = shard([row('2027-01-01', 'New Year'), regional('2027-02-01', 'Local only', ['XX/A']), row('2027-04-01', 'Extra')]);
  const result = auditPublishedCalendar(data, spec(['01-01', '02-01', '03-01']), inventory);
  assert.deepEqual(result.missing, ['2027-02-01', '2027-03-01']);
  assert.deepEqual(result.extra.map(x => x.date), ['2027-04-01']);
  assert.deepEqual(result.countryDefault.missing, ['2027-03-01']);
  assert.equal(result.exactDateMatch, false);
  assert.equal(result.verification, 'date-only-review');
});

test('regional audit includes inherited nationwide dates, exact state and complete child coverage, not partial coverage', () => {
  const data = shard([
    row('2027-01-01', 'New Year'),
    regional('2027-02-01', 'State day', ['XX/A'], { type: 'cultural', scope: 'extended' }),
    regional('2027-03-01', 'All children', ['XX/A/C', 'XX/A/D']),
    regional('2027-04-01', 'One child', ['XX/A/C']),
    regional('2027-05-01', 'Other state', ['XX/B']),
    regional('2027-06-01', 'Bank holiday', ['XX/A'], { providerType: 'bank', type: 'observance', scope: 'extended' })
  ]);
  const result = auditPublishedCalendar(data, spec(['01-01', '02-01', '03-01', '06-01'], { state: 'A', dateBasis: 'regional-bank-holidays' }), inventory);
  assert.equal(result.exactDateMatch, true);
  assert.equal(result.actualDateCount, 4);
  assert.equal(result.countryDefault, null);
});

test('federal nominal and observed date differences remain explicit review signals', () => {
  const data = shard([row('2027-06-18', 'Observed', { substitute: true }), row('2027-06-19', 'Nominal')]);
  const result = auditPublishedCalendar(data, spec(['06-18'], { dateBasis: 'federal-observed-workdays' }), inventory);
  assert.equal(result.matchedDateCount, 1);
  assert.equal(result.extra[0].date, '2027-06-19');
  assert.equal(result.reviewRequired, true);
  assert.equal(data.holidays.length, 2);
});

test('rejects mismatched specs, invalid dates, duplicates and absent inventory', () => {
  const data = shard([row('2027-01-01', 'New Year')]);
  assert.throws(() => auditPublishedCalendar(data, spec(['02-30']), inventory), /invalid official dates/);
  assert.throws(() => auditPublishedCalendar(data, spec(['01-01', '01-01']), inventory), /invalid official dates/);
  assert.throws(() => auditPublishedCalendar(data, spec(['01-01'], { state: 'A' }), inventory), /state\/basis mismatch/);
  assert.throws(() => auditPublishedCalendar(data, spec(['01-01'], { state: 'C', dateBasis: 'regional-bank-holidays' }), inventory), /unknown calendar state/);
  assert.throws(() => auditPublishedCalendar(data, spec(['01-01']), []), /invalid jurisdiction inventory/);
});

test('summarizes H1.5 and H2 separately without implying unmeasured checks passed', () => {
  const report = { inputHash: 'example', reviewSignals: [{ country: 'XX', year: 2027, issues: ['classification conflict: uid', 'unknown'] }],
    officialChecks: [{ passed: true }, { passed: false }], officialCalendars: [{ country: 'XX', year: 2027,
      missing: ['2027-02-01'], extra: [{ date: '2027-03-01' }], expectedDateCount: 2, matchedDateCount: 1, exactDateMatch: false }], failures: ['fixture failure'] };
  const old = summarizeQualityReport(report);
  assert.equal(old.generator.count, 2);
  assert.equal(old.generator.affectedShards, 1);
  assert.equal(old.generator.byCode.unclassified, 1);
  assert.equal(old.officialEngine.extraRows, 1);
  assert.equal(old.officialReviewIssues.engine[0].code, 'official-date-missing');
  assert.equal(old.officialReviewIssues.engine[1].code, 'official-date-extra');
  assert.equal(old.officialPublished, null);
  assert.equal(old.legacyRegional, null);
  assert.equal(old.officialSamples.passed, 1);
  assert.equal(old.buildFailures, 1);
  const data = shard([row('2027-01-01', 'New Year')]);
  const published = auditPublishedCalendar(data, spec(['01-01']), inventory);
  const next = summarizeQualityReport({ ...report, publishedCalendars: [published], legacyRegionalIssues: [] });
  assert.equal(next.officialPublished.exactDateMatches, 1);
  assert.equal(next.legacyRegional.count, 0);
});
