// H2.7G fixed cohort: batch discovery, configuration proposals, acquisition
// ledger and measurement over a fixed set of path-years. Generic: nothing here
// names a state, a source or a profile. Discovery never approves acquisition,
// a proposal is never written to dataset/config, and nothing here publishes.
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { discoverForScope, liveFormat } from './registry.mjs';
import { listFindings } from './candidates.mjs';

export const COHORT_SCHEMA = 'holiday-intelligence-cohort-v1';
export const DISCOVERY_SCHEMA = 'holiday-intelligence-cohort-discovery-v1';
export const PROPOSAL_SCHEMA = 'holiday-intelligence-cohort-proposals-v1';
export const LEDGER_SCHEMA = 'holiday-intelligence-cohort-acquisition-v1';
export const REPORT_SCHEMA = 'holiday-intelligence-cohort-report-v1';
export const MAX_BODY_BYTES = 2_000_000;
// Formats with a live parser in collector.mjs/pipeline.mjs. A PDF inferred
// from a URL is not known to have a text layer until it is acquired.
export const PARSER_FORMATS = Object.freeze(['json', 'html', 'csv', 'ics', 'xlsx', 'pdf-text']);
const PARSER_KIND = Object.freeze({ json: 'json-rows-v1', html: 'html-table-v1', csv: 'csv-rows-v1', ics: 'ics-events-v1', xlsx: 'xlsx-rows-v1', 'pdf-text': 'pdf-layout-v1' });
const check = (ok, message) => { if (!ok) throw new Error(message); };
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (x, required, optional = []) => record(x) && required.every(k => Object.hasOwn(x, k)) && Object.keys(x).every(k => required.includes(k) || optional.includes(k));
const isText = x => typeof x === 'string' && x.trim().length > 0 && x.length <= 2000;
const hex = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const iso = x => typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x) && new Date(x).toISOString() === x;
const count = (xs, f) => xs.filter(f).length;
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const pyKey = (path, year) => path + '|' + year;
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// ---- Cohort ------------------------------------------------------------------------
/** The fixed cohort. Its path-years are the denominator of every measure. */
export function validateCohort(c) {
  check(exact(c, ['schema', 'id', 'version', 'note', 'country', 'years', 'paths', 'denominator']) && c.schema === COHORT_SCHEMA &&
    /^[a-z0-9][a-z0-9-]{0,80}$/.test(c.id) && /^[a-z0-9][a-z0-9.-]{0,80}$/.test(c.version) && isText(c.note) && /^[A-Z]{2}$/.test(c.country), 'invalid cohort');
  check(Array.isArray(c.years) && c.years.length > 0 && c.years.every(y => Number.isInteger(y) && y >= 1900 && y <= 2200) &&
    c.years.every((y, i) => i === 0 || y > c.years[i - 1]), 'cohort years must be unique and ascending');
  const pattern = new RegExp('^' + c.country + '/[A-Z]{2}$');
  check(Array.isArray(c.paths) && c.paths.length > 0 && c.paths.every(p => typeof p === 'string' && pattern.test(p)) &&
    c.paths.every((p, i) => i === 0 || p > c.paths[i - 1]), 'cohort paths must be unique, sorted, first-level paths of the cohort country');
  // The declared denominator is part of the reviewed configuration: a list
  // that grows or shrinks without changing it is rejected, not re-counted.
  check(exact(c.denominator, ['paths', 'years', 'pathYears']) && c.denominator.paths === c.paths.length && c.denominator.years === c.years.length &&
    c.denominator.pathYears === c.paths.length * c.years.length, 'cohort denominator does not match its members');
  return c;
}
export function cohortPathYears(c) {
  validateCohort(c);
  return c.paths.flatMap(path => c.years.map(year => ({ path, year })));
}
/**
 * The cohort must be exactly the first-level, non-DC state slots of the US
 * state governance audit for the cohort years. Any difference stops the report.
 */
export function crossCheckGovernance(c, governance) {
  check(governance?.schema === 'global-holiday-us-state-governance-v1' && Array.isArray(governance.slots), 'not a US state governance audit');
  const slots = governance.slots.filter(s => s.path.split('/').length === 2 && s.path !== c.country + '/DC' && c.years.includes(s.year));
  const want = new Set(cohortPathYears(c).map(p => pyKey(p.path, p.year))), got = new Set(slots.map(s => pyKey(s.path, s.year)));
  check(got.size === slots.length && want.size === got.size && [...want].every(k => got.has(k)), 'cohort and governance audit state path-years differ');
  return new Map(slots.map(s => [pyKey(s.path, s.year), s]));
}

// ---- Discovery ---------------------------------------------------------------------
/** Format of a URL from its path only; a guess for planning, never a parser choice. */
export function inferFormat(url) {
  const path = new URL(url).pathname.toLowerCase();
  const ext = /\.([a-z0-9]{1,6})$/.exec(path)?.[1];
  if (!ext) return path.endsWith('/') ? 'html' : 'unknown';
  return { json: 'json', ics: 'ics', csv: 'csv', xlsx: 'xlsx', pdf: 'pdf', html: 'html', htm: 'html', shtml: 'html', aspx: 'html', asp: 'html', php: 'html', jsp: 'html' }[ext] ?? 'unknown';
}
function eligibility(s) {
  if (s.candidateStatus === 'rejected') return 'rejected by acquisition review';
  if (s.authorityStatus === 'third-party-or-hosted-reproduction') return 'third-party or hosted reproduction';
  if (s.retrievalStatus === 'locator-only') return 'locator only, no retrievable document';
  if (!/^https:\/\//.test(s.url)) return 'not an HTTPS URL';
  return null;
}
function reviewOf(source, liveProfiles) {
  if (source.candidateStatus === 'rejected') return 'rejected';
  if (source.candidateStatus === 'approved-for-acquisition') return source.inspectionOnly ? 'approved-inspection-only' : 'approved';
  if (source.candidateStatus === 'pending') return 'pending';
  return liveProfiles.some(p => p.acquisitionReview) ? 'approved' : 'none';
}

/**
 * Lookup by path/year over every existing fact owner plus the candidate
 * registry. Every cohort path-year appears in the result, also with no source.
 */
export function discoverCohort(c, { catalog, config }) {
  const units = [], sources = new Map();
  const scopeOf = new Map(catalog.scopes.map(s => [s.ref, s]));
  for (const { path, year } of cohortPathYears(c)) {
    const found = discoverForScope(catalog, path, year);
    const scopes = found.scopes.map(s => ({ ref: s.ref, registry: s.ref.split(':')[0], basis: s.basis, status: s.status,
      reviewedOfficial: s.ref.startsWith('official-evidence:') && s.status === 'reviewed' }));
    const refs = new Set(found.sources.map(s => s.ref));
    const entries = found.sources.map(s => ({ ref: s.ref, registry: s.registry, url: s.url, authorityStatus: s.authorityStatus, retrievalStatus: s.retrievalStatus, candidateStatus: null, inspectionOnly: false, format: null }));
    for (const cand of config.candidates.filter(x => x.path === path && x.years.includes(year))) {
      const ref = 'candidate:' + cand.id; if (refs.has(ref)) continue; refs.add(ref);
      entries.push({ ref, registry: 'candidate', url: cand.url, authorityStatus: 'candidate', retrievalStatus: 'candidate', candidateStatus: cand.status, inspectionOnly: cand.review?.inspectionOnly === true, format: cand.format });
    }
    const unitSources = [];
    for (const e of entries.sort((a, b) => order(a.ref, b.ref))) {
      const profiles = config.profiles.filter(p => p.sourceRef === e.ref && scopeOf.get(p.scopeRef)?.path === path && scopeOf.get(p.scopeRef)?.year === year);
      const live = profiles.filter(p => liveFormat(p));
      const format = live[0]?.format ?? e.format ?? inferFormat(e.url);
      const formatSource = live.length ? 'live-profile' : e.format ? 'candidate' : 'url-inferred';
      const ineligible = eligibility(e);
      const review = reviewOf(e, live);
      const s = { ref: e.ref, registry: e.registry, url: e.url, eligible: !ineligible, ineligibleReason: ineligible, format, formatSource,
        parserImplemented: PARSER_FORMATS.includes(format), registered: e.registry === 'candidate' || profiles.length > 0,
        review, liveProfiles: live.map(p => p.id).sort(), replayProfiles: profiles.filter(p => !liveFormat(p)).map(p => p.id).sort(),
        scopeRefs: scopes.filter(x => found.scopes.find(y => y.ref === x.ref)?.sourceRefs.includes(e.ref)).map(x => x.ref) };
      unitSources.push(s);
      const d = sources.get(s.ref) ?? { ...s, pathYears: [] };
      d.pathYears.push(pyKey(path, year));
      // A source is registered or reviewed once anywhere in the cohort.
      d.registered ||= s.registered; if (d.review === 'none' || d.review === 'pending') d.review = s.review === 'none' ? d.review : s.review;
      d.liveProfiles = [...new Set([...d.liveProfiles, ...s.liveProfiles])].sort();
      d.scopeRefs = [...new Set([...d.scopeRefs, ...s.scopeRefs])].sort();
      sources.set(s.ref, d);
    }
    units.push({ path, year, scopes, sources: unitSources });
  }
  return { schema: DISCOVERY_SCHEMA, cohort: { id: c.id, version: c.version }, disposition: 'discovery-only', rule: 'Discovery is a lookup in reviewed fact owners and the candidate registry. It never grants acquisition authority.',
    units, sources: [...sources.values()].sort((a, b) => order(a.ref, b.ref)) };
}

/** Configuration proposals for eligible sources without a registration. Never approved, never written to dataset/config. */
export function proposeConfiguration(discovery) {
  const proposals = [];
  for (const s of discovery.sources) {
    if (!s.eligible || s.registered) continue;
    const reviewedScopes = s.scopeRefs.filter(ref => discovery.units.some(u => u.scopes.some(x => x.ref === ref && x.reviewedOfficial)));
    const format = s.format === 'pdf' ? 'pdf-text' : s.format;
    const blockers = ['explicit acquisition review (authority, access, robots, licence, attribution, decision)'];
    if (!reviewedScopes.length) blockers.push('no reviewed official-evidence scope to bind a profile to');
    if (!PARSER_FORMATS.includes(format)) blockers.push('format not identified from the URL; inspect before choosing a parser');
    if (s.format === 'pdf') blockers.push('text layer of the PDF not verified');
    blockers.push('parser configuration must be written from the reviewed document');
    proposals.push({ sourceRef: s.ref, url: s.url, pathYears: s.pathYears, scopeRefs: s.scopeRefs, bindableScopeRefs: reviewedScopes,
      format, parserKind: PARSER_KIND[format] ?? null, status: 'proposed-pending-review', blockers });
  }
  return { schema: PROPOSAL_SCHEMA, cohort: discovery.cohort, disposition: 'pending-review',
    rule: 'Proposals are not approvals. Nothing here is acquired; a reviewer adds a candidate or profile with an explicit review to dataset/config/intelligence-sources.json.', proposals };
}

/**
 * Every approved live profile bound to a cohort path-year. Selection is by
 * configuration only; a profile outside the cohort is never attempted.
 */
export function planAcquisition(c, { config, contextFor }) {
  const want = new Set(cohortPathYears(c).map(p => pyKey(p.path, p.year)));
  const plan = [];
  for (const p of config.profiles) {
    if (!liveFormat(p)) continue;
    const ctx = contextFor(p.id);
    if (!want.has(pyKey(ctx.scope.path, ctx.scope.year))) continue;
    check(ctx.source.status === 'approved-for-acquisition' && ctx.source.review && ctx.source.review.inspectionOnly !== true, 'cohort profile without an acquisition approval: ' + p.id);
    plan.push({ profileId: p.id, sourceRef: p.sourceRef, scopeRef: p.scopeRef, path: ctx.scope.path, year: ctx.scope.year, basis: ctx.scope.basis, format: p.format, url: ctx.source.url });
  }
  return plan.sort((a, b) => order(a.path, b.path) || a.year - b.year || order(a.profileId, b.profileId));
}

// ---- Acquisition ledger --------------------------------------------------------------
async function receiptFor(cache, profileId, id) {
  if (!hex(id)) return null;
  try {
    const bytes = await readFile(join(cache, 'live-http', profileId, 'failures', id + '.json'));
    return sha256(bytes) === id ? JSON.parse(bytes.toString('utf8')) : null;
  } catch { return null; }
}
const base = item => ({ profileId: item.profileId, sourceRef: item.sourceRef, scopeRef: item.scopeRef, path: item.path, year: item.year, basis: item.basis, format: item.format, url: item.url, inputKind: 'live-http' });

/**
 * One sequential attempt per planned profile through the existing collector.
 * A thrown capture is always a failure; only a returned capture is acquired.
 */
export async function acquireCohort(c, plan, { contextFor, capture, cache, now = () => new Date().toISOString(), clock = () => performance.now(), env = {} }) {
  const startedAt = now(), t0 = clock(), attempts = [];
  for (const item of plan) {
    const t = clock();
    try {
      const { meta, report } = await capture(contextFor(item.profileId), cache, { kind: 'live-http' });
      check(meta?.inputKind === 'live-http' && meta.profileId === item.profileId && meta.sourceUrl === item.url, 'capture result does not match the planned attempt');
      attempts.push({ ...base(item), outcome: 'acquired', stage: null, reason: null, httpStatus: meta.notModified ? 304 : 200, bodyAcquired: true, bodyBytes: meta.bytes, bodySha256: meta.sha256,
        notModified: meta.notModified === true, parsed: true, counts: report.counts, robots: meta.robotsPolicy?.decision ?? 'not-required', attempts: meta.attempts ?? 1,
        at: meta.checkedAt, lastModified: meta.lastModified ?? null, receiptId: null, durationMs: Math.round(clock() - t) });
    } catch (error) {
      const r = await receiptFor(cache, item.profileId, error?.failureReceiptId);
      attempts.push({ ...base(item), outcome: 'failed', stage: r?.stage ?? 'unknown', reason: r?.reason ?? 'failure-receipt-unavailable', httpStatus: r?.httpStatus ?? null,
        bodyAcquired: r ? r.rawSnapshot !== null : null, bodyBytes: r?.rawSnapshot?.bytes ?? null, bodySha256: r?.rawSnapshot?.sha256 ?? null, notModified: false, parsed: false, counts: null,
        robots: r?.robotsPolicy?.decision ?? (r?.stage === 'robots' ? 'unverifiable' : null), attempts: r?.attempts ?? null, at: r?.failedAt ?? now(), lastModified: null,
        receiptId: r ? error.failureReceiptId : null, durationMs: Math.round(clock() - t) });
    }
  }
  const run = { startedAt, finishedAt: now(), durationMs: Math.round(clock() - t0), node: process.version,
    githubRunId: /^\d{1,20}$/.test(env.GITHUB_RUN_ID ?? '') ? env.GITHUB_RUN_ID : null, githubSha: /^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '') ? env.GITHUB_SHA : null };
  return validateLedger({ schema: LEDGER_SCHEMA, cohort: { id: c.id, version: c.version }, retention: 'metadata-only', run, planned: plan.length, attempts }, c, plan);
}

/** Reject a ledger that could overstate acquisition. */
export function validateLedger(l, c, plan) {
  check(exact(l, ['schema', 'cohort', 'retention', 'run', 'planned', 'attempts']) && l.schema === LEDGER_SCHEMA && l.retention === 'metadata-only', 'invalid cohort acquisition ledger');
  check(l.cohort?.id === c.id && l.cohort?.version === c.version, 'ledger belongs to another cohort version');
  check(iso(l.run?.startedAt) && iso(l.run?.finishedAt) && l.run.finishedAt >= l.run.startedAt && Number.isInteger(l.run.durationMs) && l.run.durationMs >= 0, 'invalid ledger run');
  check(l.planned === plan.length && Array.isArray(l.attempts) && new Set(l.attempts.map(a => a.profileId)).size === l.attempts.length, 'ledger plan mismatch or duplicate attempt');
  for (const a of l.attempts) {
    const p = plan.find(x => x.profileId === a.profileId);
    check(p && ['sourceRef', 'scopeRef', 'path', 'year', 'basis', 'format', 'url'].every(k => a[k] === p[k]), 'ledger attempt outside the plan: ' + a.profileId);
    // A projection or replay is never an HTTP acquisition.
    check(a.inputKind === 'live-http', 'ledger attempt is not a live HTTP acquisition: ' + a.profileId);
    check(Number.isInteger(a.durationMs) && a.durationMs >= 0 && iso(a.at), 'invalid attempt timing: ' + a.profileId);
    const body = a.bodyAcquired === true && Number.isInteger(a.bodyBytes) && a.bodyBytes > 0 && a.bodyBytes <= MAX_BODY_BYTES && hex(a.bodySha256);
    if (a.outcome === 'acquired') {
      check(body && a.parsed === true && record(a.counts) && a.stage === null && a.reason === null && a.receiptId === null &&
        (a.httpStatus === 304) === (a.notModified === true) && [200, 304].includes(a.httpStatus), 'acquired attempt without a parsed HTTP body: ' + a.profileId);
    } else {
      check(a.outcome === 'failed' && a.parsed === false && a.counts === null && isText(a.reason) && isText(a.stage), 'invalid failed attempt: ' + a.profileId);
      if (a.bodyAcquired === true) check(body && ['parse-compare', 'report-archive', 'pointer-write'].includes(a.stage), 'failed attempt claims a body before body validation: ' + a.profileId);
      else check(a.bodyBytes === null && a.bodySha256 === null, 'failed attempt without a body carries body data: ' + a.profileId);
    }
  }
  return l;
}

// ---- Measurement ---------------------------------------------------------------------
const unknown = reason => ({ status: 'unknown', reason });
// 'pdf' is a URL inference: the text-layer parser applies only once a text layer is verified.
const parserAvailability = format => PARSER_FORMATS.includes(format) ? 'implemented' : format === 'pdf' ? 'text-layer-unverified' : 'none';
export function parseBuildLog(text) {
  const m = /Generated (\d+) shards \((\d+) countries x (\d+) years, (\d+) rows\) in (\d+(?:\.\d+)?)s\./.exec(text ?? '');
  return m ? { shards: Number(m[1]), countries: Number(m[2]), rows: Number(m[4]), dataBuildSeconds: Number(m[5]) } : null;
}
export async function directoryBytes(dir) {
  let bytes = 0, files = 0;
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch (error) { if (error.code === 'ENOENT') return { bytes: 0, files: 0 }; throw error; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { const r = await directoryBytes(p); bytes += r.bytes; files += r.files; }
    else if (e.isFile()) { bytes += (await stat(p)).size; files++; }
  }
  return { bytes, files };
}

/**
 * Measures over the fixed denominator. Every planned attempt without a ledger
 * record, and every source not attempted, stays in the denominator.
 */
export function cohortReport(c, { discovery, plan, ledger = null, acceptance, comparison, evidence, governance = null, publicationAudit = null, build = null, retained = null, asOf }) {
  const pathYears = cohortPathYears(c);
  check(discovery.units.length === pathYears.length && discovery.units.every((u, i) => u.path === pathYears[i].path && u.year === pathYears[i].year), 'discovery does not cover the fixed cohort');
  if (ledger) validateLedger(ledger, c, plan);
  const attemptOf = new Map((ledger?.attempts ?? []).map(a => [a.profileId, a]));
  const slots = governance ? crossCheckGovernance(c, governance) : null;
  const accepted = new Map(acceptance.reports.map(r => [r.scopeRef, r]));
  const inCohort = new Set(pathYears.map(p => pyKey(p.path, p.year)));

  // Sources, distinct by namespaced reference (URL strings counted separately).
  const S = discovery.sources, eligible = S.filter(s => s.eligible);
  const attemptsOfSource = s => plan.filter(p => p.sourceRef === s.ref).map(p => attemptOf.get(p.profileId) ?? null);
  const attempted = eligible.filter(s => attemptsOfSource(s).some(Boolean));
  const acquired = eligible.filter(s => attemptsOfSource(s).some(a => a?.outcome === 'acquired'));
  const plannedSources = eligible.filter(s => plan.some(p => p.sourceRef === s.ref));
  const urls = xs => new Set(xs.map(s => s.url)).size;
  const sources = {
    discovered: S.length, discoveredUrls: urls(S), eligible: eligible.length, eligibleUrls: urls(eligible),
    ineligible: Object.fromEntries([...S.filter(s => !s.eligible).reduce((m, s) => m.set(s.ineligibleReason, (m.get(s.ineligibleReason) ?? 0) + 1), new Map())].sort()),
    registered: count(eligible, s => s.registered), reviewed: count(eligible, s => ['approved', 'rejected', 'approved-inspection-only'].includes(s.review)),
    reviewDecisions: Object.fromEntries(['approved', 'approved-inspection-only', 'rejected', 'pending', 'none'].map(k => [k, count(eligible, s => s.review === k)])),
    plannedForAcquisition: plannedSources.length, attempted: ledger ? attempted.length : unknown('no acquisition ledger'),
    acquired: ledger ? acquired.length : unknown('no acquisition ledger'),
    failed: ledger ? count(plannedSources, s => attemptsOfSource(s).some(Boolean) && !attemptsOfSource(s).some(a => a?.outcome === 'acquired')) : unknown('no acquisition ledger'),
    plannedNotAttempted: ledger ? count(plannedSources, s => !attemptsOfSource(s).some(Boolean)) : plannedSources.length,
    eligibleNotPlanned: eligible.length - plannedSources.length
  };
  // Formats: eligible sources by (best known) format and what was attempted.
  const formats = {};
  for (const s of eligible) {
    const f = formats[s.format] ??= { eligibleSources: 0, formatFromLiveProfile: 0, formatInferredOrDeclared: 0, parser: parserAvailability(s.format), planned: 0, attempted: 0, acquired: 0, parsed: 0 };
    f.eligibleSources++; s.formatSource === 'live-profile' ? f.formatFromLiveProfile++ : f.formatInferredOrDeclared++;
    const as = attemptsOfSource(s);
    if (plan.some(p => p.sourceRef === s.ref)) f.planned++;
    if (as.some(Boolean)) f.attempted++;
    if (as.some(a => a?.bodyAcquired)) f.acquired++;
    if (as.some(a => a?.parsed)) f.parsed++;
  }
  const attemptsList = ledger?.attempts ?? [];
  const bodies = ledger ? {
    attempts: attemptsList.length, bodiesAcquired: count(attemptsList, a => a.bodyAcquired === true), bodiesParsed: count(attemptsList, a => a.parsed),
    acquiredNotParsed: count(attemptsList, a => a.bodyAcquired === true && !a.parsed), noBody: count(attemptsList, a => a.bodyAcquired === false),
    bodyUnknown: count(attemptsList, a => a.bodyAcquired === null), notModifiedReuse: count(attemptsList, a => a.notModified),
    bodyBytes: attemptsList.reduce((n, a) => n + (a.bodyAcquired ? a.bodyBytes : 0), 0),
    failuresByReason: Object.fromEntries([...attemptsList.filter(a => a.outcome === 'failed').reduce((m, a) => m.set(a.stage + ':' + a.reason, (m.get(a.stage + ':' + a.reason) ?? 0) + 1), new Map())].sort())
  } : unknown('no acquisition ledger: run cohort-acquire in the isolated pilot workflow');

  // Provenance: reviewed official evidence vs deterministic rule validation vs candidate claims only.
  const units = discovery.units.map(u => {
    const reviewed = u.scopes.filter(s => s.reviewedOfficial);
    const ruleValidated = reviewed.filter(s => accepted.get(s.ref)?.accepted === true);
    const other = u.scopes.filter(s => !s.reviewedOfficial);
    const category = ruleValidated.length ? 'provenance-and-rule-validated' : reviewed.length ? 'provenance-only' : other.length ? 'candidate-claims-only' : 'no-claims';
    const planned = plan.filter(p => p.path === u.path && p.year === u.year);
    const as = planned.map(p => attemptOf.get(p.profileId)).filter(Boolean);
    const slot = slots?.get(pyKey(u.path, u.year));
    return { path: u.path, year: u.year, category, reviewedScopes: reviewed.length, ruleValidatedScopes: ruleValidated.length, candidateClaimScopes: other.length,
      discoveredSources: u.sources.length, eligibleSources: count(u.sources, s => s.eligible), registeredSources: count(u.sources, s => s.eligible && s.registered),
      reviewedSources: count(u.sources, s => s.eligible && ['approved', 'rejected', 'approved-inspection-only'].includes(s.review)),
      plannedAttempts: planned.length, attempts: ledger ? as.length : null, acquired: ledger ? count(as, a => a.outcome === 'acquired') : null,
      published: slot ? slot.published.map(p => p.basis) : null, servedPublic: slot ? slot.served.public : null, servedBrowse: slot ? slot.served.browse : null };
  });
  const scopesAll = discovery.units.flatMap(u => u.scopes);
  const provenance = {
    pathYears: Object.fromEntries(['provenance-and-rule-validated', 'provenance-only', 'candidate-claims-only', 'no-claims'].map(k => [k, count(units, u => u.category === k)])),
    scopes: { total: scopesAll.length, reviewedOfficial: count(scopesAll, s => s.reviewedOfficial), ruleValidated: count(scopesAll, s => s.reviewedOfficial && accepted.get(s.ref)?.accepted === true),
      ruleValidatedWithDeclaredDiscrepancies: count(scopesAll, s => s.reviewedOfficial && accepted.get(s.ref)?.acceptedWithDeclaredDiscrepancies === true),
      candidateClaims: count(scopesAll, s => !s.reviewedOfficial), byStatus: Object.fromEntries([...scopesAll.reduce((m, s) => m.set(s.status, (m.get(s.status) ?? 0) + 1), new Map())].sort()) }
  };
  // Exceptions: distinct H2.7D finding fingerprints in cohort path-years, and the reviewed declarations among them.
  const findings = listFindings(comparison, evidence).filter(f => inCohort.has(pyKey(f.unit.path, f.unit.year)));
  // Distinct by fingerprint and layer pair. H2.7F f2 fingerprints keep the pair
  // and listFindings fails closed on a collision, so fingerprintCollisions stays
  // a guard that must read 0.
  const distinct = new Map(findings.map(f => [f.fingerprint + '|' + f.a + '~' + f.b, f]));
  const pairsOf = new Map();
  for (const f of distinct.values()) pairsOf.set(f.fingerprint, (pairsOf.get(f.fingerprint) ?? 0) + 1);
  const reviewedDecisions = [...distinct.values()].filter(f => Array.isArray(f.entry?.declaredDiscrepancy) && f.entry.declaredDiscrepancy.length);
  const exceptions = {
    distinct: distinct.size, findingRecords: findings.length, fingerprintCollisions: count([...pairsOf.values()], n => n > 1), reviewedDecisions: reviewedDecisions.length, unreviewed: distinct.size - reviewedDecisions.length,
    byAuthority: Object.fromEntries([...[...distinct.values()].reduce((m, f) => m.set(f.authority, (m.get(f.authority) ?? 0) + 1), new Map())].sort()),
    candidateEligible: count([...distinct.values()], f => f.eligibility.status === 'eligible'), candidateNeedsInput: count([...distinct.values()], f => f.eligibility.status === 'needs-input'),
    // Listed for a reviewer to run `run.mjs candidates --finding FP`; nothing is generated or applied here.
    candidateFindings: [...distinct.values()].filter(f => f.eligibility.status !== 'not-eligible').map(f => ({ fingerprint: f.fingerprint, path: f.unit.path, year: f.unit.year, basis: f.unit.basis,
      pair: f.a + '~' + f.b, category: f.category, status: f.eligibility.status, kind: f.eligibility.kind, a: f.entry.a ?? f.entry.item ?? null, b: f.entry.b ?? null })),
    sourceAnomalies: count(comparison.sources ?? [], x => inCohort.has(pyKey(x.path, x.year))), volumeAnomalies: count(comparison.volume ?? [], x => inCohort.has(pyKey(x.path, x.year))),
    personHours: unknown('review effort is not recorded by any tool'), reusedDecisions: unknown('exception statuses and decision reuse are phase E; no decision store exists')
  };
  const acquiredWithDate = attemptsList.filter(a => a.outcome === 'acquired' && a.lastModified && !Number.isNaN(Date.parse(a.lastModified)));
  const operations = {
    updateLag: unknown('a lag needs repeated captures of the same source and an observed content change; acquisition is one manual run, never scheduled'),
    lastModifiedAgeHours: ledger ? Object.fromEntries(attemptsList.filter(a => a.outcome === 'acquired').map(a => [a.profileId, acquiredWithDate.includes(a) ? Math.round((Date.parse(a.at) - Date.parse(a.lastModified)) / 36e5) : null])) : unknown('no acquisition ledger'),
    acquisitionRunMs: ledger ? ledger.run.durationMs : unknown('no acquisition ledger'),
    buildTime: build ?? unknown('no build log given (--build-log)'),
    retainedBytes: retained ?? unknown('cache not measured'),
    billedCost: unknown('billing data needs account billing access; the pilot runs without secrets. Runner time is reported instead')
  };
  let identity, published;
  if (publicationAudit) identity = { source: 'official-publication-audit', historicalCountryRows: publicationAudit.historicalCountryRows, historicalRegionalRecords: publicationAudit.historicalRegionalRecords,
    historicalUniqueUids: publicationAudit.historicalUniqueUids, allocationsByThisPhase: 0, note: 'The audit fails unless every historical allocation is retained; intelligence code allocates no ID or UID.' };
  else identity = unknown('run npm run build and dataset/official-publication-audit.mjs first');
  if (slots) {
    const us = [...slots.values()];
    published = { pathYears: us.length, officiallyPublishedPathYears: count(us, s => s.published.length > 0), publishedBases: us.reduce((n, s) => n + s.published.length, 0),
      rawPublicReady: count(us, s => s.raw.public.ready), servedPublic: Object.fromEntries([...us.reduce((m, s) => m.set(s.served.public, (m.get(s.served.public) ?? 0) + 1), new Map())].sort()),
      servedBrowse: Object.fromEntries([...us.reduce((m, s) => m.set(s.served.browse, (m.get(s.served.browse) ?? 0) + 1), new Map())].sort()),
      diagnosticPathYears: count(us, s => s.diagnostics.length > 0) };
  } else published = unknown('run npm run build and the US state governance audit first');

  return { schema: REPORT_SCHEMA, cohort: { id: c.id, version: c.version, country: c.country, years: c.years }, asOf, disposition: 'measurement-only', automaticVerdict: 'none',
    rule: 'Counts are from this run. Failures and unknowns stay in the denominators. Nothing here changes evidence, corrections, publication, IDs or UIDs.',
    denominator: { pathYears: pathYears.length, paths: c.paths.length, years: c.years.length },
    acquisitionRun: ledger ? { ...ledger.run, planned: ledger.planned, recorded: ledger.attempts.length } : unknown('no acquisition ledger'),
    sources, formats: Object.fromEntries(Object.entries(formats).sort(([a], [b]) => order(a, b))), bodies, provenance, exceptions, operations, identity, published,
    attempts: plan.map(p => attemptOf.get(p.profileId) ?? { ...base(p), outcome: ledger ? 'not-attempted' : 'unknown' }),
    pathYears: units };
}

export function renderReport(r) {
  const v = x => x && typeof x === 'object' && x.status === 'unknown' ? 'unknown (' + x.reason + ')' : typeof x === 'object' ? JSON.stringify(x) : String(x);
  const lines = ['# H2.7G cohort measurement: ' + r.cohort.id + ' (' + r.cohort.version + ')', '', 'Denominator: ' + r.denominator.pathYears + ' path-years (' + r.denominator.paths + ' paths x ' + r.denominator.years + ' years). ' + r.rule, '',
    '| Measure | Value |', '| --- | --- |'];
  for (const [k, x] of Object.entries(r.sources)) lines.push('| sources.' + k + ' | ' + v(x) + ' |');
  for (const [k, x] of Object.entries(r.bodies.status === 'unknown' ? { bodies: r.bodies } : r.bodies)) lines.push('| bodies.' + k + ' | ' + v(x) + ' |');
  for (const [k, x] of Object.entries(r.provenance.pathYears)) lines.push('| path-years ' + k + ' | ' + x + ' |');
  for (const [k, x] of Object.entries(r.exceptions)) if (k !== 'candidateFindings') lines.push('| exceptions.' + k + ' | ' + v(x) + ' |');
  for (const [k, x] of Object.entries(r.operations)) lines.push('| operations.' + k + ' | ' + v(x) + ' |');
  lines.push('| identity | ' + v(r.identity) + ' |', '| published | ' + v(r.published) + ' |', '', '## Formats', '', '| Format | Eligible | Parser | Planned | Attempted | Acquired | Parsed |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const [f, x] of Object.entries(r.formats)) lines.push(`| ${f} | ${x.eligibleSources} | ${x.parser} | ${x.planned} | ${x.attempted} | ${x.acquired} | ${x.parsed} |`);
  lines.push('', '## Attempts', '', '| Profile | Path-year | Format | Outcome | Stage:reason | HTTP | Body bytes | Parsed |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const a of r.attempts) lines.push(`| ${a.profileId} | ${a.path} ${a.year} | ${a.format} | ${a.outcome} | ${a.stage ?? ''}${a.reason ? ':' + a.reason : ''} | ${a.httpStatus ?? ''} | ${a.bodyBytes ?? ''} | ${a.parsed ?? ''} |`);
  lines.push('', '## Path-years', '', '| Path-year | Category | Eligible / registered / reviewed sources | Planned / attempted / acquired | Published bases | Served public |', '| --- | --- | --- | --- | --- | --- |');
  for (const u of r.pathYears) lines.push(`| ${u.path} ${u.year} | ${u.category} | ${u.eligibleSources} / ${u.registeredSources} / ${u.reviewedSources} | ${u.plannedAttempts} / ${u.attempts ?? '?'} / ${u.acquired ?? '?'} | ${u.published ? u.published.join(', ') || '-' : '?'} | ${u.servedPublic ?? '?'} |`);
  return lines.join('\n') + '\n';
}
