// H2.7G commands. Writes only .cache/intelligence/cohort*. cohort-acquire is
// the only command that uses the network, and only through the existing
// collector for already approved live profiles; it is run by the isolated
// pilot workflow, never by regular CI.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { capture } from './collector.mjs';
import { acceptRuleRegistry } from './semantics.mjs';
import { compareAll, readCaptureDirectory } from './comparison.mjs';
import { validateCohort, discoverCohort, proposeConfiguration, planAcquisition, acquireCohort, cohortReport, renderReport, parseBuildLog, directoryBytes, validateLedger } from './cohort.mjs';

const usage = 'usage: cohort-discover | cohort-acquire | cohort-report [--ledger FILE] [--build-log FILE] [--as-of YYYY-MM-DD]';
const json = async p => JSON.parse(await readFile(p, 'utf8'));
async function optional(path) {
  try { return await json(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
const write = async (path, value) => { await writeFile(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'); };

export async function cohortCommand(args, { root, cache, catalog, config, contextFor }) {
  const cohort = validateCohort(await json(join(root, 'dataset', 'config', 'intelligence-cohort.json')));
  const dir = join(cache, 'cohort');
  await mkdir(dir, { recursive: true });
  const discovery = discoverCohort(cohort, { catalog, config });
  const plan = planAcquisition(cohort, { config, contextFor });
  if (args[0] === 'cohort-discover') {
    assert.equal(args.length, 1, usage);
    const proposals = proposeConfiguration(discovery);
    await write(join(dir, 'discovery.json'), { ...discovery, plan });
    await write(join(dir, 'proposed-configuration.json'), proposals);
    const S = discovery.sources;
    console.log(JSON.stringify({ cohort: discovery.cohort, pathYears: discovery.units.length, pathYearsWithScopes: discovery.units.filter(u => u.scopes.length).length,
      pathYearsWithSources: discovery.units.filter(u => u.sources.length).length, discoveredSources: S.length, eligible: S.filter(s => s.eligible).length,
      registered: S.filter(s => s.eligible && s.registered).length, plannedAttempts: plan.length, proposals: proposals.proposals.length }, null, 2));
    return 0;
  }
  if (args[0] === 'cohort-acquire') {
    assert.equal(args.length, 1, usage);
    const ledger = await acquireCohort(cohort, plan, { contextFor, capture, cache, env: process.env });
    await write(join(dir, 'acquisition-ledger.json'), ledger);
    const failed = ledger.attempts.filter(a => a.outcome !== 'acquired');
    console.log(JSON.stringify({ planned: ledger.planned, acquired: ledger.attempts.length - failed.length, failed: failed.map(a => ({ profileId: a.profileId, stage: a.stage, reason: a.reason, httpStatus: a.httpStatus })) }, null, 2));
    // The ledger records every failure; the job still fails so it is visible.
    return failed.length ? 1 : 0;
  }
  if (args[0] === 'cohort-report') {
    const opts = {};
    for (let i = 1; i < args.length; i += 2) { assert.ok(['--ledger', '--build-log', '--as-of'].includes(args[i]) && args[i + 1], usage); opts[args[i]] = args[i + 1]; }
    const asOf = opts['--as-of'] ?? new Date().toISOString().slice(0, 10);
    assert.match(asOf, /^\d{4}-\d{2}-\d{2}$/, usage);
    const cfg = name => json(join(root, 'dataset', 'config', name + '.json'));
    const [rules, evidence, publication, regional, regionalReviews] = await Promise.all(['holiday-rules', 'official-evidence', 'official-publication', 'regional-official-evidence', 'regional-reviews'].map(cfg));
    const ledgerPath = opts['--ledger'] ?? join(dir, 'acquisition-ledger.json');
    const ledger = await optional(ledgerPath);
    if (ledger) validateLedger(ledger, cohort, plan);
    else if (opts['--ledger']) throw new Error('ledger not found: ' + ledgerPath);
    const comparison = compareAll({ evidence, regional, publication, rules, candidates: config.candidates, regionalReviews }, { asOf, captures: await readCaptureDirectory(cache, evidence) });
    let build = null;
    if (opts['--build-log']) { build = parseBuildLog(await readFile(opts['--build-log'], 'utf8')); assert.ok(build, 'build log has no data build summary line'); }
    const retained = {};
    for (const kind of ['live-http', 'source-projection', 'cohort']) retained[kind] = await directoryBytes(join(cache, kind));
    retained.note = 'Local cache of this run only. Pilot artifacts hold metadata only; raw bodies stay on the ephemeral runner.';
    const report = cohortReport(cohort, { discovery, plan, ledger, acceptance: acceptRuleRegistry(rules, evidence, publication), comparison, evidence,
      governance: await optional(join(root, '.cache', 'dataset', 'us-state-governance.json')), publicationAudit: await optional(join(root, '.cache', 'dataset', 'official-publication-audit.json')),
      build, retained, asOf });
    await write(join(cache, 'cohort-report.json'), report);
    await write(join(cache, 'cohort-report.md'), renderReport(report));
    const { pathYears, attempts, ...summary } = report;
    console.log(JSON.stringify(summary, null, 2));
    return 0;
  }
  throw new Error(usage);
}
