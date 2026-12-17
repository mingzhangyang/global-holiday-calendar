// H2.7G fixed cohort. Offline and deterministic; CI runs it in two extreme
// host timezones. Most tests are negative: each injects one fault and requires
// a rejection, a failure record or an unchanged denominator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildCatalog, validateRegistry, resolveProfile } from './registry.mjs';
import { acceptRuleRegistry } from './semantics.mjs';
import { compareAll } from './comparison.mjs';
import { validateCohort, cohortPathYears, crossCheckGovernance, discoverCohort, proposeConfiguration, planAcquisition, acquireCohort, validateLedger, cohortReport, parseBuildLog, inferFormat, LEDGER_SCHEMA } from './cohort.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = name => JSON.parse(readFileSync(join(root, 'dataset', 'config', name + '.json'), 'utf8'));
const cohort = config('intelligence-cohort'), sources = config('intelligence-sources');
const regs = Object.fromEntries(['official-evidence', 'regional-official-evidence', 'us-legal-review', 'us-state-governance'].map(n => [n, config(n)]));
const catalog = buildCatalog(regs);
const rules = config('holiday-rules'), evidence = regs['official-evidence'], publication = config('official-publication');
const contextFor = (cfg = sources) => id => resolveProfile(cfg, catalog, regs, id);
const discovery = discoverCohort(cohort, { catalog, config: sources });
const plan = planAcquisition(cohort, { config: sources, contextFor: contextFor() });
const acceptance = acceptRuleRegistry(rules, evidence, publication);
const comparison = compareAll({ evidence, regional: regs['regional-official-evidence'], publication, rules, candidates: sources.candidates, regionalReviews: config('regional-reviews') }, { asOf: '2026-12-17' });
const AT = '2026-12-17T00:00:00.000Z';
const sha = b => createHash('sha256').update(b).digest('hex');
const report = (extra = {}) => cohortReport(cohort, { discovery, plan, acceptance, comparison, evidence, asOf: '2026-12-17', ...extra });

const acquired = p => ({ profileId: p.profileId, sourceRef: p.sourceRef, scopeRef: p.scopeRef, path: p.path, year: p.year, basis: p.basis, format: p.format, url: p.url, inputKind: 'live-http',
  outcome: 'acquired', stage: null, reason: null, httpStatus: 200, bodyAcquired: true, bodyBytes: 1000, bodySha256: 'a'.repeat(64), notModified: false, parsed: true,
  counts: { sourceRows: 1 }, robots: 'allowed', attempts: 1, at: AT, lastModified: null, receiptId: null, durationMs: 10 });
const failed = (p, extra = {}) => ({ ...acquired(p), outcome: 'failed', stage: 'acquisition', reason: 'access-denied', httpStatus: 403, bodyAcquired: false, bodyBytes: null, bodySha256: null, parsed: false, counts: null, receiptId: null, ...extra });
const ledgerOf = attempts => ({ schema: LEDGER_SCHEMA, cohort: { id: cohort.id, version: cohort.version }, retention: 'metadata-only', run: { startedAt: AT, finishedAt: AT, durationMs: 5, node: 'v22', githubRunId: null, githubSha: null }, planned: plan.length, attempts });
const governanceOf = slots => ({ schema: 'global-holiday-us-state-governance-v1', slots });
const slot = (path, year) => ({ path, year, raw: { public: { ready: false } }, served: { public: 'unavailable', browse: 'partial' }, published: [], diagnostics: [] });
const governanceSlots = () => [...cohortPathYears(cohort).map(p => slot(p.path, p.year)), slot('US/DC', 2026), slot('US/DC', 2027), slot('US/CA/LA', 2026), slot('US/AL', 2025)];

// ---- The fixed cohort ------------------------------------------------------------
test('the committed cohort is the 50 states x 2026-2027 with a declared denominator of 100', () => {
  validateCohort(cohort);
  const pys = cohortPathYears(cohort);
  assert.equal(pys.length, 100);
  assert.equal(new Set(cohort.paths).size, 50);
  assert.ok(!cohort.paths.includes('US/DC'));
  assert.deepEqual(cohort.years, [2026, 2027]);
  assert.deepEqual(cohort.years, regs['us-state-governance'].focusYears);
});

test('cohort membership cannot change without changing the declared denominator', () => {
  const bad = f => { const c = structuredClone(cohort); f(c); return c; };
  for (const c of [
    bad(c => c.paths.push('US/ZZ')), bad(c => c.paths.pop()), bad(c => { c.paths[1] = c.paths[0]; }), bad(c => c.paths.reverse()),
    bad(c => { c.paths[0] = 'US/CA/LA'; }), bad(c => { c.paths[0] = 'CA/ON'; }), bad(c => c.years.push(2026)), bad(c => { c.years = [2027, 2026]; }),
    bad(c => { c.denominator.pathYears = 98; }), bad(c => { c.extra = 1; }), bad(c => { c.schema = 'other'; }), bad(c => { c.years.push(2028); })
  ]) assert.throws(() => validateCohort(c));
  // Changing both the list and the declared count is a reviewed configuration change, and accepted.
  const grown = bad(c => { c.years.push(2028); c.denominator.years = 3; c.denominator.pathYears = 150; });
  assert.equal(cohortPathYears(grown).length, 150);
});

test('the cohort must equal the governance audit state path-years exactly', () => {
  assert.equal(crossCheckGovernance(cohort, governanceOf(governanceSlots())).size, 100);
  const missing = governanceSlots().filter(s => !(s.path === 'US/WY' && s.year === 2027));
  assert.throws(() => crossCheckGovernance(cohort, governanceOf(missing)), /differ/);
  assert.throws(() => crossCheckGovernance(cohort, governanceOf([...governanceSlots(), slot('US/ZZ', 2026)])), /differ/);
  assert.throws(() => crossCheckGovernance(cohort, governanceOf([...governanceSlots(), slot('US/AK', 2026)])), /differ/);
  assert.throws(() => crossCheckGovernance(cohort, { schema: 'x', slots: [] }));
});

// ---- Discovery and configuration -------------------------------------------------
test('every cohort path-year is discovered, including those without any source', () => {
  assert.equal(discovery.units.length, 100);
  assert.deepEqual(discovery.units.map(u => u.path + u.year), cohortPathYears(cohort).map(p => p.path + p.year));
  const empty = discovery.units.filter(u => !u.sources.length);
  assert.ok(empty.length > 0, 'the baseline has path-years without a source');
  // The denominator does not shrink to the path-years that have sources.
  assert.equal(report().denominator.pathYears, 100);
  assert.equal(report().pathYears.length, 100);
});

test('discovery never approves acquisition; legacy references without a live review stay unreviewed', () => {
  const unreviewed = discovery.sources.filter(s => s.eligible && !s.liveProfiles.length);
  assert.ok(unreviewed.length > 0);
  assert.ok(unreviewed.every(s => ['none', 'pending'].includes(s.review)));
  assert.ok(unreviewed.every(s => !plan.some(p => p.sourceRef === s.ref)));
  assert.equal(discovery.disposition, 'discovery-only');
});

test('a pending candidate for a cohort path is discovered but never planned; a rejected one is ineligible', () => {
  const cfg = structuredClone(sources);
  const lead = { id: 'cohort-test-lead', url: 'https://example.gov/holidays-2027.pdf', authority: 'Example', document: 'Example', format: 'pdf-text', path: 'US/WY', basis: 'regional-state-employee', years: [2027], status: 'pending', discovery: 'test', limitations: 'test' };
  cfg.candidates.push(lead, { ...lead, id: 'cohort-test-rejected', url: 'https://example.gov/r.html', format: 'html', status: 'rejected', review: 'rejected in test' });
  validateRegistry(cfg, catalog);
  const d = discoverCohort(cohort, { catalog, config: cfg });
  const wy = d.units.find(u => u.path === 'US/WY' && u.year === 2027);
  assert.deepEqual(wy.sources.map(s => [s.ref, s.review, s.eligible]), [['candidate:cohort-test-lead', 'pending', true], ['candidate:cohort-test-rejected', 'rejected', false]]);
  assert.deepEqual(planAcquisition(cohort, { config: cfg, contextFor: contextFor(cfg) }), plan);
  // A candidate for another year is not discovered for this one.
  assert.ok(!d.units.find(u => u.path === 'US/WY' && u.year === 2026).sources.length);
});

test('proposals are not approvals and do not touch the registry', () => {
  const before = JSON.stringify(sources);
  const p = proposeConfiguration(discovery);
  assert.equal(JSON.stringify(sources), before);
  assert.ok(p.proposals.length > 0);
  assert.equal(p.disposition, 'pending-review');
  assert.ok(p.proposals.every(x => x.status === 'proposed-pending-review' && !Object.hasOwn(x, 'review') && x.blockers.length >= 2));
  assert.doesNotMatch(JSON.stringify(p), /approved-for-acquisition|"acquisitionReview"/);
  // Ineligible and registered sources are never proposed.
  const refs = new Set(p.proposals.map(x => x.sourceRef));
  assert.ok(discovery.sources.filter(s => !s.eligible || s.registered).every(s => !refs.has(s.ref)));
  // Unbindable sources say why.
  assert.ok(p.proposals.filter(x => !x.bindableScopeRefs.length).every(x => x.blockers.some(b => /no reviewed official-evidence scope/.test(b))));
});

test('format inference is a URL guess only', () => {
  assert.equal(inferFormat('https://a.gov/x.pdf'), 'pdf');
  assert.equal(inferFormat('https://a.gov/x.PDF?y=1'), 'pdf');
  assert.equal(inferFormat('https://a.gov/x.shtml'), 'html');
  assert.equal(inferFormat('https://a.gov/dir/'), 'html');
  assert.equal(inferFormat('https://a.gov/StatuteText?a=1'), 'unknown');
  assert.equal(inferFormat('https://a.gov/x.docx'), 'unknown');
  const r = report();
  assert.equal(r.formats.pdf?.parser ?? 'text-layer-unverified', 'text-layer-unverified');
  assert.equal(r.formats.unknown?.parser ?? 'none', 'none');
});

test('only approved live profiles of cohort path-years are planned', () => {
  assert.ok(plan.length > 0);
  const want = new Set(cohortPathYears(cohort).map(p => p.path + '|' + p.year));
  assert.ok(plan.every(p => want.has(p.path + '|' + p.year)));
  // Live profiles outside the cohort (other countries) exist and are never planned.
  const outside = sources.profiles.filter(p => p.mode.startsWith('live-') && !plan.some(x => x.profileId === p.id));
  assert.ok(outside.length > 0);
  // A forged context without an approval stops the plan.
  const forged = id => { const c = contextFor()(id); return { ...c, source: { ...c.source, status: 'pending' } }; };
  assert.throws(() => planAcquisition(cohort, { config: sources, contextFor: forged }), /without an acquisition approval/);
  const inspection = id => { const c = contextFor()(id); return { ...c, source: { ...c.source, review: { ...c.source.review, inspectionOnly: true } } }; };
  assert.throws(() => planAcquisition(cohort, { config: sources, contextFor: inspection }), /without an acquisition approval/);
});

test('no per-state code: the cohort modules name no state, profile or host', () => {
  for (const f of ['cohort.mjs', 'cohort-cli.mjs']) {
    const text = readFileSync(join(root, 'dataset', 'intelligence', f), 'utf8');
    assert.doesNotMatch(text, /['"`]US\/[A-Z]{2}/, f);
    for (const p of sources.profiles) assert.ok(!text.includes(p.id), f + ' names profile ' + p.id);
    for (const s of catalog.sources) assert.ok(!text.includes(new URL(s.url).hostname), f + ' names a source host');
  }
});

// ---- Acquisition -----------------------------------------------------------------
function tempCache() { return mkdtempSync(join(tmpdir(), 'h27g-')); }
function writeReceipt(cache, profileId, receipt) {
  const bytes = Buffer.from(JSON.stringify(receipt, null, 2) + '\n'), id = sha(bytes);
  mkdirSync(join(cache, 'live-http', profileId, 'failures'), { recursive: true });
  writeFileSync(join(cache, 'live-http', profileId, 'failures', id + '.json'), bytes);
  return id;
}
const meta = (p, extra = {}) => ({ inputKind: 'live-http', profileId: p.profileId, sourceUrl: p.url, bytes: 2048, sha256: 'b'.repeat(64), notModified: false, robotsPolicy: { decision: 'allowed' }, attempts: 1, checkedAt: AT, lastModified: null, ...extra });

test('only a returned live capture is acquired; every thrown capture is a failure with its receipt', async () => {
  const cache = tempCache();
  try {
    const [a, b, c] = plan;
    const parseReceipt = writeReceipt(cache, b.profileId, { stage: 'parse-compare', reason: 'parse-or-structure-failed', httpStatus: null, rawSnapshot: { sha256: 'c'.repeat(64), bytes: 512, origin: 'http-body' }, robotsPolicy: null, attempts: 1, failedAt: AT });
    const capture = async ctx => {
      if (ctx.profile.id === a.profileId) return { meta: meta(a), report: { counts: { sourceRows: 3, matched: 3 } } };
      throw Object.assign(new Error('x'), ctx.profile.id === b.profileId ? { failureReceiptId: parseReceipt } : {});
    };
    const l = await acquireCohort(cohort, plan, { contextFor: contextFor(), capture, cache, now: () => AT, clock: () => 0 });
    assert.deepEqual(l.attempts.map(x => [x.outcome, x.stage, x.reason, x.bodyAcquired, x.parsed]), [
      ['acquired', null, null, true, true], ['failed', 'parse-compare', 'parse-or-structure-failed', true, false], ['failed', 'unknown', 'failure-receipt-unavailable', null, false]]);
    assert.equal(c.profileId, l.attempts[2].profileId);
    const r = report({ ledger: l });
    assert.equal(r.bodies.bodiesAcquired, 2);
    assert.equal(r.bodies.bodiesParsed, 1);
    assert.equal(r.bodies.acquiredNotParsed, 1);
    assert.equal(r.bodies.bodyUnknown, 1);
    assert.equal(r.sources.acquired, 1);
    assert.equal(r.sources.failed, plan.length - 1);
    assert.equal(r.sources.eligible, report().sources.eligible, 'failures stay in the eligible denominator');
  } finally { rmSync(cache, { recursive: true, force: true }); }
});

test('a tampered receipt is not trusted and a projection cannot pass as HTTP', async () => {
  const cache = tempCache();
  try {
    const [a, b] = plan;
    const id = writeReceipt(cache, b.profileId, { stage: 'parse-compare', reason: 'parse-or-structure-failed', httpStatus: null, rawSnapshot: { sha256: 'c'.repeat(64), bytes: 512, origin: 'http-body' }, robotsPolicy: null, attempts: 1, failedAt: AT });
    const file = join(cache, 'live-http', b.profileId, 'failures', id + '.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('512', '513'));
    const capture = async ctx => {
      if (ctx.profile.id === a.profileId) return { meta: meta(a, { inputKind: 'source-projection' }), report: { counts: {} } };
      throw Object.assign(new Error('x'), { failureReceiptId: id });
    };
    const full = await acquireCohort(cohort, plan, { contextFor: contextFor(), capture, cache, now: () => AT, clock: () => 0 });
    assert.equal(full.attempts[0].outcome, 'failed', 'a projection result is never acquired');
    assert.equal(full.attempts[1].reason, 'failure-receipt-unavailable');
    assert.equal(full.attempts[1].bodyAcquired, null);
  } finally { rmSync(cache, { recursive: true, force: true }); }
});

test('a capture of another profile or URL is a failure', async () => {
  const capture = async () => ({ meta: { ...meta(plan[0]), profileId: 'other' }, report: { counts: {} } });
  const l = await acquireCohort(cohort, plan, { contextFor: contextFor(), capture, cache: tempCache(), now: () => AT, clock: () => 0 });
  assert.ok(l.attempts.every(a => a.outcome === 'failed'));
});

test('ledgers that could overstate acquisition are rejected', () => {
  validateLedger(ledgerOf(plan.map(acquired)), cohort, plan);
  const bad = f => { const l = ledgerOf(plan.map(acquired)); f(l); return l; };
  const cases = [
    l => { l.attempts[0].parsed = false; }, l => { l.attempts[0].bodyBytes = 0; }, l => { l.attempts[0].bodyBytes = 3_000_000; },
    l => { l.attempts[0].bodySha256 = 'x'; }, l => { l.attempts[0].inputKind = 'source-projection'; }, l => { l.attempts[0].httpStatus = 304; },
    l => { l.attempts[0].notModified = true; }, l => { l.attempts[0].reason = 'x'; }, l => { l.attempts[0].counts = null; },
    l => { l.attempts.push(structuredClone(l.attempts[0])); }, l => { l.attempts[0].profileId = 'gb-2026-eng-bank'; }, l => { l.attempts[0].url = 'https://example.gov/'; },
    l => { l.attempts[0].year = 2027; }, l => { l.cohort.version = 'other'; }, l => { l.planned = 99; }, l => { l.retention = 'raw'; },
    l => { l.attempts[0] = failed(plan[0], { bodyAcquired: true, bodyBytes: 10, bodySha256: 'd'.repeat(64) }); },
    l => { l.attempts[0] = failed(plan[0], { bodyBytes: 10 }); }, l => { l.attempts[0] = failed(plan[0], { parsed: true }); },
    l => { l.attempts[0] = failed(plan[0], { reason: '' }); }, l => { l.attempts[0].outcome = 'partial'; }, l => { l.run.finishedAt = '2026-12-16T00:00:00.000Z'; },
    l => { l.attempts[0].durationMs = -1; }, l => { l.schema = 'other'; }
  ];
  for (const f of cases) assert.throws(() => validateLedger(bad(f), cohort, plan), undefined, f.toString());
  // A body after body validation is a real acquired-but-unparsed body.
  validateLedger(ledgerOf([failed(plan[0], { stage: 'parse-compare', reason: 'parse-or-structure-failed', httpStatus: null, bodyAcquired: true, bodyBytes: 10, bodySha256: 'd'.repeat(64) })]), cohort, plan);
});

// ---- Measurement ------------------------------------------------------------------
test('without a ledger, acquisition is unknown and every planned attempt stays in the denominator', () => {
  const r = report();
  assert.equal(r.sources.attempted.status, 'unknown');
  assert.equal(r.sources.acquired.status, 'unknown');
  assert.equal(r.bodies.status, 'unknown');
  assert.equal(r.sources.plannedNotAttempted, plan.length);
  assert.ok(r.attempts.every(a => a.outcome === 'unknown'));
  assert.equal(r.operations.updateLag.status, 'unknown');
  assert.equal(r.operations.billedCost.status, 'unknown');
  assert.equal(r.identity.status, 'unknown');
  assert.equal(r.published.status, 'unknown');
});

test('a partial ledger counts the missing attempts as not attempted, never as acquired', () => {
  const l = ledgerOf([acquired(plan[0])]);
  const r = report({ ledger: l });
  assert.equal(r.sources.acquired, 1);
  assert.equal(r.sources.plannedNotAttempted, plan.length - 1);
  assert.equal(r.attempts.filter(a => a.outcome === 'not-attempted').length, plan.length - 1);
});

test('the denominator and path-year list do not depend on acquisition results', () => {
  const all = report({ ledger: ledgerOf(plan.map(acquired)) }), none = report({ ledger: ledgerOf(plan.map(p => failed(p))) });
  assert.deepEqual(all.denominator, none.denominator);
  assert.deepEqual(all.pathYears.map(u => u.path + u.year), none.pathYears.map(u => u.path + u.year));
  assert.deepEqual(all.provenance, none.provenance);
  assert.equal(none.sources.acquired, 0);
  assert.equal(none.sources.failed, new Set(plan.map(p => p.sourceRef)).size);
  assert.equal(none.bodies.failuresByReason['acquisition:access-denied'], plan.length);
});

test('provenance: an unaccepted rule set downgrades its path-year; diagnostic scopes are only candidate claims', () => {
  const base = report();
  assert.equal(Object.values(base.provenance.pathYears).reduce((a, b) => a + b, 0), 100);
  const target = base.pathYears.find(u => u.category === 'provenance-and-rule-validated' && u.ruleValidatedScopes === u.reviewedScopes);
  const unit = discovery.units.find(u => u.path === target.path && u.year === target.year);
  const refs = new Set(unit.scopes.filter(s => s.reviewedOfficial).map(s => s.ref));
  const weaker = { ...acceptance, reports: acceptance.reports.map(r => refs.has(r.scopeRef) ? { ...r, accepted: false } : r) };
  const r = report({ acceptance: weaker });
  assert.equal(r.pathYears.find(u => u.path === target.path && u.year === target.year).category, 'provenance-only');
  assert.equal(r.provenance.pathYears['provenance-only'], base.provenance.pathYears['provenance-only'] + 1);
  // A path-year with only diagnostic or pending scopes is never counted as provenance.
  for (const u of base.pathYears.filter(u => u.category === 'candidate-claims-only')) assert.equal(u.reviewedScopes, 0);
});

test('exceptions are distinct fingerprints in cohort path-years; declared discrepancies are the reviewed decisions', () => {
  const r = report();
  assert.ok(r.exceptions.distinct > 0 && r.exceptions.distinct <= r.exceptions.findingRecords);
  assert.equal(r.exceptions.reviewedDecisions + r.exceptions.unreviewed, r.exceptions.distinct);
  // A comparison with findings only outside the cohort contributes nothing.
  const outside = { ...comparison, units: comparison.units.filter(u => !u.path.startsWith(cohort.country + '/')) };
  assert.equal(report({ comparison: outside }).exceptions.distinct, 0);
  // A declared discrepancy on a cohort finding is counted as reviewed.
  const marked = structuredClone(comparison);
  const unit = marked.units.find(u => cohort.paths.includes(u.path) && cohort.years.includes(u.year) && u.pairs.some(p => p.findings && p.onlyInA.length));
  unit.pairs.find(p => p.findings && p.onlyInA.length).onlyInA[0].declaredDiscrepancy = ['reviewed in test'];
  assert.equal(report({ comparison: marked }).exceptions.reviewedDecisions, 1);
  // Candidate findings are listed for review with their fingerprints, never applied.
  assert.equal(r.exceptions.candidateFindings.length, r.exceptions.candidateEligible + r.exceptions.candidateNeedsInput);
  assert.ok(r.exceptions.candidateFindings.every(f => /^f2-[a-f0-9]{24}$/.test(f.fingerprint) && cohort.paths.includes(f.path)));
});

test('published and served path-years come only from the governance audit and must match the cohort', () => {
  const slots = governanceSlots();
  slots.find(s => s.path === cohort.paths[0] && s.year === 2026).published = [{ basis: 'regional-statutory' }];
  const r = report({ governance: governanceOf(slots), publicationAudit: { historicalCountryRows: 1, historicalRegionalRecords: 2, historicalUniqueUids: 3 } });
  assert.equal(r.published.officiallyPublishedPathYears, 1);
  assert.equal(r.published.pathYears, 100);
  assert.equal(r.identity.allocationsByThisPhase, 0);
  assert.throws(() => report({ governance: governanceOf(slots.slice(1)) }), /differ/);
});

test('build log parsing requires the data build summary line', () => {
  assert.deepEqual(parseBuildLog('x\nGenerated 4179 shards (199 countries x 21 years, 95479 rows) in 106.8s.\n'), { shards: 4179, countries: 199, rows: 95479, dataBuildSeconds: 106.8 });
  assert.equal(parseBuildLog('Generated shards in 1s.'), null);
  assert.equal(parseBuildLog(''), null);
});

// ---- Boundaries --------------------------------------------------------------------
test('build, Worker and browser never import the cohort; regular CI never acquires', () => {
  const read = p => readFileSync(join(root, p), 'utf8');
  for (const p of ['dataset/build.mjs', 'worker/index.js', 'worker/holidays.js', 'worker/ics.js', 'worker/search.js', 'src/services/holidayApi.ts']) assert.doesNotMatch(read(p), /intelligence\//, p);
  assert.doesNotMatch(read('.github/workflows/ci.yml'), /cohort-acquire/);
  const pilot = read('.github/workflows/intelligence-pilot.yml');
  const job = pilot.slice(pilot.indexOf('  cohort-acquisition:'));
  assert.ok(job.length > 100);
  assert.match(job, /persist-credentials: false/);
  assert.doesNotMatch(job, /secrets\.|GITHUB_TOKEN|apply-candidate|schedule:|contents: write/);
  assert.doesNotMatch(pilot, /^\s*schedule:/m);
  assert.match(pilot, /permissions:\n {2}contents: read/);
  for (const f of ['cohort.mjs', 'cohort-cli.mjs']) assert.doesNotMatch(read('dataset/intelligence/' + f), /writeFile\([^)]*dataset['"]?,\s*['"]config|apply-candidate/, f);
});

test('the CLI writes only .cache/intelligence and refuses bad arguments', () => {
  const digestConfig = () => sha(Buffer.concat(readdirSync(join(root, 'dataset', 'config')).sort().map(f => readFileSync(join(root, 'dataset', 'config', f)))));
  const before = digestConfig();
  const run = (...args) => spawnSync(process.execPath, ['dataset/intelligence/run.mjs', ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(run('cohort-discover').status, 0);
  assert.notEqual(run('cohort-report', '--bogus', 'x').status, 0);
  assert.notEqual(run('cohort-report', '--ledger', join(tmpdir(), 'h27g-no-such-ledger.json')).status, 0);
  assert.notEqual(run('cohort-discover', 'extra').status, 0);
  assert.equal(digestConfig(), before);
});

test('third-party reproductions and locator-only references are discovered but never eligible', () => {
  const thirdParty = catalog.sources.filter(s => s.authorityStatus === 'third-party-or-hosted-reproduction').map(s => s.ref);
  const found = discovery.sources.filter(s => thirdParty.includes(s.ref));
  assert.ok(found.length > 0, 'the cohort discovers third-party references');
  assert.ok(found.every(s => !s.eligible && s.ineligibleReason === 'third-party or hosted reproduction'));
  const locator = discovery.sources.filter(s => catalog.sources.find(c => c.ref === s.ref)?.retrievalStatus === 'locator-only' && !thirdParty.includes(s.ref));
  assert.ok(locator.length > 0 && locator.every(s => !s.eligible));
  const r = report();
  assert.equal(r.sources.ineligible['third-party or hosted reproduction'], found.length);
  assert.equal(r.sources.eligible + found.length + locator.length, r.sources.discovered);
});

test('the same difference in two layer pairs is two exceptions with two fingerprints; a true duplicate fails closed', () => {
  const r = report();
  assert.equal(r.exceptions.fingerprintCollisions, 0);
  // Copy a cohort name finding into a second pair with the same items: H2.7F f2
  // fingerprints keep the layer pair, so it is a separate exception, not a collision.
  const dup = structuredClone(comparison);
  const unit = dup.units.find(u => cohort.paths.includes(u.path) && cohort.years.includes(u.year) && u.pairs.some(p => p.findings && p.name.length));
  assert.ok(unit, 'a cohort name finding exists');
  const pair = unit.pairs.find(p => p.findings && p.name.length);
  const empty = Object.fromEntries(['onlyInA', 'onlyInB', 'date', 'scope', 'key', 'role', 'identity', 'ambiguous'].map(k => [k, []]));
  unit.pairs.push({ ...structuredClone(pair), ...empty, b: pair.b + '-copy', name: [structuredClone(pair.name[0])], findings: 1 });
  const d = report({ comparison: dup });
  assert.equal(d.exceptions.distinct, r.exceptions.distinct + 1);
  assert.equal(d.exceptions.fingerprintCollisions, 0);
  // The same entry twice in one pair is a real collision: listFindings refuses it.
  const twice = structuredClone(comparison);
  const p2 = twice.units.find(u => cohort.paths.includes(u.path) && cohort.years.includes(u.year) && u.pairs.some(p => p.findings && p.name.length)).pairs.find(p => p.findings && p.name.length);
  p2.name.push(structuredClone(p2.name[0]));
  assert.throws(() => report({ comparison: twice }), /fingerprint collision/);
});
