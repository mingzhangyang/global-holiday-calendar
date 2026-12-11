// Offline report inspection, usable on H1.5 and H2 report files alike.
// node dataset/audit.mjs .cache/dataset/report.json [baseline-report.json]
import { readFile } from 'node:fs/promises';
import { summarizeQualityReport } from './lib/quality-audit.mjs';

const [reportPath = '.cache/dataset/report.json', baselinePath] = process.argv.slice(2);
const read = async path => summarizeQualityReport(JSON.parse(await readFile(path, 'utf8')));
const summary = await read(reportPath);
if (!baselinePath) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  const baseline = await read(baselinePath);
  const delta = (before, after) => Number.isFinite(before) && Number.isFinite(after) ? after - before : null;
  console.log(JSON.stringify({
    baseline, current: summary,
    delta: {
      countries: delta(baseline.manifest?.countryCount, summary.manifest?.countryCount),
      shards: delta(baseline.manifest?.shardCount, summary.manifest?.shardCount),
      rows: delta(baseline.manifest?.rowCount, summary.manifest?.rowCount),
      generatorIssues: delta(baseline.generator.count, summary.generator.count),
      affectedShards: delta(baseline.generator.affectedShards, summary.generator.affectedShards),
      engineCalendarMissing: delta(baseline.officialEngine.missingDates, summary.officialEngine.missingDates),
      engineCalendarExtraRows: delta(baseline.officialEngine.extraRows, summary.officialEngine.extraRows),
      publishedCalendarMissing: delta(baseline.officialPublished?.missingDates, summary.officialPublished?.missingDates),
      publishedCalendarExtraRows: delta(baseline.officialPublished?.extraRows, summary.officialPublished?.extraRows),
      publishedCountryDefaultMissing: delta(baseline.officialPublishedCountryDefault?.missingDates, summary.officialPublishedCountryDefault?.missingDates),
      publishedCountryDefaultExtraRows: delta(baseline.officialPublishedCountryDefault?.extraRows, summary.officialPublishedCountryDefault?.extraRows)
    }
  }, null, 2));
}
