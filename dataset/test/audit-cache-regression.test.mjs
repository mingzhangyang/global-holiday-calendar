import { test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditPublishedCalendar, summarizeQualityReport, validateAuditReport } from '../lib/quality-audit.mjs';
import { isUpToDate, writeIntegrity } from '../lib/build-cache.mjs';

const manifest = { schema: 'global-holiday-dataset-v1', sourceVersion: '3.26.0', inputHash: 'a'.repeat(64) };
const national = { country: 'XX', year: 2027, authority: 'Fixture', reference: 'https://example.invalid', dateBasis: 'national-public', dates: ['01-01'] };
const regional = { ...national, state: 'A', dateBasis: 'regional-bank-holidays' };
const specs = [national, regional];
const checks = [{ country: 'XX', year: 2027, date: '2027-01-01', reference: national.reference }];
const row = (date, global = true, scope = 'public') => ({
  id: date, name: date, localName: date, date, global, scope, type: scope === 'public' ? 'public' : 'cultural',
  providerType: 'public', jurisdictions: global ? ['XX'] : ['XX/A'], substitute: false
});
const comparison = (spec, rows) => auditPublishedCalendar({ country: 'XX', year: 2027, holidays: rows }, spec, ['XX', 'XX/A']);
const summarize = report => { report.qualityAudit = summarizeQualityReport(report); return report; };
function fixture() {
  const rows = [row('2027-01-01'), row('2027-02-01', false)];
  const publishedCalendars = specs.map(spec => comparison(spec, rows));
  const officialCalendars = specs.map(spec => {
    const { countryDefault, verification, ...engine } = comparison(spec, [rows[0]]);
    assert.ok(countryDefault === null || Array.isArray(countryDefault.missing));
    assert.equal(verification, 'date-only-review');
    return engine;
  });
  return summarize({ ...manifest, manifest, failures: [], reviewSignals: [], legacyRegionalIssues: [],
    officialChecks: checks.map(check => ({ ...check, passed: true })), officialCalendars, publishedCalendars });
}
async function withCache(run) {
  const dir = await mkdtemp(join(tmpdir(), 'audit-cache-'));
  try {
    const out = join(dir, 'data'), integrity = join(dir, 'integrity.json'), reportPath = join(dir, 'report.json');
    await mkdir(out);
    await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest));
    const save = report => writeFile(reportPath, JSON.stringify(report));
    const record = () => writeIntegrity(out, integrity, manifest.inputHash, reportPath);
    const current = () => isUpToDate(out, integrity, manifest.inputHash, {
      reportPath, validate: (report, m) => validateAuditReport(report, m, checks, specs)
    });
    await save(fixture());
    await record();
    await run({ out, integrity, reportPath, save, record, current });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('cache requires a valid report bound to the successful asset integrity record', async () => withCache(async ({ current, save, reportPath, out, integrity }) => {
  assert.equal(await current(), true);
  const changed = fixture();
  changed.reviewSignals.push({ country: 'XX', year: 2027, issues: ['new evidence'] });
  await save(summarize(changed));
  assert.equal(validateAuditReport(changed, manifest, checks, specs), true);
  assert.equal(await current(), false);
  await save(fixture());
  await writeIntegrity(out, integrity, manifest.inputHash);
  assert.equal(await current(), false);
  await unlink(reportPath);
  assert.equal(await current(), false);
}));

test('missing legacy arrays or incomplete comparison coverage invalidate even a matching report digest', async () => withCache(async ({ save, record, current }) => {
  for (const key of ['reviewSignals', 'officialChecks', 'officialCalendars', 'legacyRegionalIssues', 'publishedCalendars']) {
    const report = fixture();
    delete report[key];
    await save(report); await record();
    assert.equal(await current(), false, key);
  }
  for (const key of ['officialCalendars', 'publishedCalendars']) {
    for (const entries of [[], [fixture()[key][0]], [fixture()[key][0], fixture()[key][0]]]) {
      const report = fixture(); report[key] = entries;
      await save(summarize(report)); await record();
      assert.equal(await current(), false, key);
    }
  }
  const incomplete = fixture(); incomplete.officialChecks = [];
  await save(summarize(incomplete)); await record();
  assert.equal(await current(), false);
}));

test('cache rejects stale summaries, missing country-default evidence, and mismatched manifests', async () => withCache(async ({ save, record, current, reportPath }) => {
  const stale = fixture(); stale.qualityAudit.generator.count++;
  await save(stale); await record(); assert.equal(await current(), false);
  const absent = fixture(); delete absent.publishedCalendars[0].countryDefault;
  await save(summarize(absent)); await record(); assert.equal(await current(), false);
  const mismatched = fixture(); mismatched.manifest = { ...manifest, rowCount: 999 };
  await save(summarize(mismatched)); await record(); assert.equal(await current(), false);
  const malformed = await readFile(reportPath, 'utf8');
  await writeFile(reportPath, malformed.slice(0, -1)); await record(); assert.equal(await current(), false);
}));

test('national exact match preserves distinct country-default extra and missing discrepancies', () => {
  const report = fixture();
  const summary = summarizeQualityReport({ ...report, publishedCalendars: [report.publishedCalendars[0]] });
  assert.equal(summary.officialPublished.exactDateMatches, 1);
  assert.equal(summary.officialPublished.extraRows, 0);
  assert.deepEqual(summary.officialReviewIssues.published, []);
  assert.equal(summary.officialPublishedCountryDefault.exactDateMatches, 0);
  assert.equal(summary.officialPublishedCountryDefault.extraRows, 1);
  const [extra] = summary.officialReviewIssues.publishedCountryDefault;
  assert.equal(extra.layer, 'published-country-default');
  assert.equal(extra.row.date, '2027-02-01');
  assert.equal(extra.reference, national.reference);
  const missing = comparison(national, [row('2027-01-01', true, 'extended')]);
  const next = summarizeQualityReport({ ...report, publishedCalendars: [missing] });
  assert.equal(next.officialPublished.exactDateMatches, 1);
  assert.equal(next.officialPublishedCountryDefault.missingDates, 1);
  assert.equal(next.officialPublishedCountryDefault.matchedDates, 0);
  assert.equal(next.officialReviewIssues.publishedCountryDefault[0].date, '2027-01-01');
});

test('country-default metrics are unmeasured for H1.5 and regional-only reports', () => {
  const report = fixture();
  for (const publishedCalendars of [undefined, [], [report.publishedCalendars[1]]]) {
    const result = summarizeQualityReport({ ...report, publishedCalendars });
    assert.equal(result.officialPublishedCountryDefault, null);
    assert.equal(result.officialReviewIssues.publishedCountryDefault, null);
  }
  assert.equal(summarizeQualityReport(report).officialPublishedCountryDefault.specs, 1);
});
