import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {assert, canonicalJson, isCountry, isYear, isDigest, nonempty, MIN_YEAR, MAX_YEAR, SOURCE, SOURCE_VERSION, canonicalType, sha256} from './contract.mjs';
import {candidateIdentity,validateLockedDependency} from './release.mjs';
import {checkOfficial} from './generator.mjs';
import {inspectCorrection} from './correction-evidence.mjs';

export const AUDIT_SCHEMA = 'ghc-candidate-audit-v1';
const STATUSES = ['candidate', 'unsupported', 'unavailable'];
const key = (country, year) => `${country}/${year}`;
const sorted = values => [...values].sort();
const count = () => ({candidate: 0, unsupported: 0, unavailable: 0, rows: 0, public: 0, substitutes: 0, issueShards: 0, nominalObservedPairs: 0});
const same = (a, b) => canonicalJson(a) === canonicalJson(b);
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
function uniqueCodes(codes, label) {
  assert(Array.isArray(codes) && codes.every(isCountry) && new Set(codes).size === codes.length, `invalid ${label}`);
  return codes;
}
function increment(total, entry) {
  total[entry.status]++;
  for (const k of ['rows', 'public', 'substitutes', 'issueShards', 'nominalObservedPairs']) total[k] += entry[k];
}
function officialKey(check) {
  const {passed: _passed, reason: _reason, ...original} = check;
  return canonicalJson(original);
}
// Count, do not automatically remove, nominal/observed date pairs. Whether
// both belong in scope=public or an old ICS feed is a separate review decision.
export function countNominalObservedPairs(rows) {
  const nominal = new Set();
  for (const h of rows) if (h.scope === 'public' && !h.substitute) {
    for (const rule of h.rules ?? []) nominal.add(rule);
  }
  return rows.filter(h => h.scope === 'public' && h.substitute && (h.rules ?? []).some(r => nominal.has(r))).length;
}

// Raw engine/H1 data must satisfy the original strict provenance contract.
// Only an independently replayed correction can add other normalized rows.
function validateProvenance(c, country, year, k, approvedCorrection = false) {
  candidateIdentity(c, country, year);
  assert(Array.isArray(c.jurisdictionInventory) && c.jurisdictionInventory.includes(country) && new Set(c.jurisdictionInventory).size === c.jurisdictionInventory.length && c.jurisdictionInventory.every(j => typeof j === 'string' && new RegExp(`^${country}(?:/[A-Z0-9_-]+){0,2}$`).test(j)), `bad jurisdiction inventory ${k}`);
  const jurisdictions = new Set(c.jurisdictionInventory);
  for (const h of c.holidays) {
    assert(nonempty(h.source) && h.jurisdictions.every(j => jurisdictions.has(j)), `missing source or unknown jurisdiction ${k}`);
    if (h.source === SOURCE) {
      const names = h.localNameVariants;
      assert(h.sourceVersion === SOURCE_VERSION && canonicalType(h.providerType) === h.type && Array.isArray(h.rules) && h.rules.length && h.rules.every(nonempty), `missing engine provenance ${k}`);
      assert(names && typeof names === 'object' && !Array.isArray(names) && Object.keys(names).length && Object.entries(names).every(([j, name]) => jurisdictions.has(j) && nonempty(name)) && Object.values(names).includes(h.localName), `missing local-name provenance ${k}`);
      assert(h.global ? Object.hasOwn(names,country) : h.jurisdictions.every(j => Object.hasOwn(names,j)), `inconsistent regional provenance ${k}`);
    } else {
      assert(approvedCorrection || (h.scope === 'extended' && h.global === true), `unexpected non-engine row ${k}`);
    }
  }
}

// Independent read-back of the real generator's output. Only the candidate-only
// inventory is allowed here: this audit is not a production inventory approval.
export async function inspectCandidateRun({directory, config, officialChecks, expectedCommit}) {
  const auditText = await readFile(resolve(directory, 'audit.json'), 'utf8');
  const report = JSON.parse(auditText);
  const auditSha256 = await sha256(auditText);
  assert(report.sourceVersion === SOURCE_VERSION && report.releaseEligible === 0, 'not a candidate-only generation report');
  assert(/^[a-f0-9]{40}$/.test(report.repoHead) && (!expectedCommit || report.repoHead === expectedCommit), 'checkout revision mismatch');
  const lock = await readFile(resolve(directory, 'dependency-lock.json'), 'utf8');
  validateLockedDependency(lock);
  assert(await sha256(lock) === report.lockSha256, 'missing or mismatched dependency lock');
  const license = await readFile(resolve(directory, 'UPSTREAM-LICENSE.txt'), 'utf8');
  assert(nonempty(license) && await sha256(license) === report.licenseSha256, 'missing or mismatched upstream license');
  const pinned = uniqueCodes(config.ruleCountries.split(' '), 'pinned country codes');
  const popular = uniqueCodes(config.h1Popular.split(' '), 'H1 popular codes');
  const missing = uniqueCodes(report.catalogMissing, 'missing engine codes');
  const added = uniqueCodes(report.catalogAdded, 'additional engine codes');
  const popularMissing = uniqueCodes(report.popularMissing, 'missing H1 popular codes');
  assert(pinned.length === 199 && popular.length === 56 && report.ruleFileCount === pinned.length && popular.every(c => pinned.includes(c)), 'pinned inventory changed');
  assert(missing.every(c => pinned.includes(c)) && added.every(c => !pinned.includes(c)) && report.engineCountryCount === pinned.length - missing.length + added.length, 'invalid engine catalog reconciliation');
  assert(same(sorted(popularMissing), sorted(popular.filter(c => missing.includes(c)))), 'popular missing inventory mismatch');
  assert(Array.isArray(report.oldInventoryMissing) && report.oldInventoryMissing.length === 0, 'not a candidate-only old inventory');
  const codes = sorted(new Set([...pinned, ...added, ...popular]));
  assert(report.candidateCountryCount === codes.length && Array.isArray(report.results), 'invalid candidate inventory count');
  const expected = new Set(codes.flatMap(c => Array.from({length: MAX_YEAR - MIN_YEAR + 1}, (_, i) => key(c, MIN_YEAR + i))));
  const byKey = new Map();
  for (const entry of report.results) {
    const k = key(entry.country, entry.year);
    assert(expected.has(k) && !byKey.has(k) && STATUSES.includes(entry.status), `unexpected/duplicate audit row ${k}`);
    byKey.set(k, entry);
  }
  assert(byKey.size === expected.size, `missing audit rows: ${expected.size - byKey.size}`);
  const recorded = new Map();
  for (const check of report.officialChecks ?? []) {
    const k = officialKey(check);
    assert(!recorded.has(k) && typeof check.passed === 'boolean', 'duplicate/invalid recorded official check');
    recorded.set(k, check.passed);
  }
  assert(recorded.size === officialChecks.length, 'official check count mismatch');
  const byYear = {}, byCountry = {}, totals = count(), entries = [], checks = [];
  for (const country of codes) {
    byCountry[country] = count();
    const folder = resolve(directory, 'candidates', country);
    const files = new Set(await readdir(folder));
    for (let year = MIN_YEAR; year <= MAX_YEAR; year++) {
      const k = key(country, year), row = byKey.get(k), file = `${year}.json`;
      const entry = {country, year, status: row.status, rows: 0, public: 0, substitutes: 0, issueShards: 0, nominalObservedPairs: 0};
      let verifiedChecks;
      assert(row.status === 'candidate' || row.correction === undefined, `correction on non-candidate row ${k}`);
      if (row.status === 'unavailable') {
        assert(nonempty(row.reason) && !files.has(file), `unavailable row contains a shard or has no error ${k}`);
        entry.reason = row.reason;
        verifiedChecks = officialChecks.filter(x => x.country === country && x.year === year).map(x => ({...x, passed: false}));
      } else {
        assert(files.delete(file) && isDigest(row.sha256), `missing candidate or hash ${k}`);
        const text = await readFile(resolve(folder, file), 'utf8');
        assert(await sha256(text) === row.sha256, `candidate hash mismatch ${k}`);
        const c = JSON.parse(text);
        assert(text === canonicalJson(c) && c.country === country && c.year === year && c.status === row.status, `candidate identity/canonical mismatch ${k}`);
        assert(Array.isArray(c.holidays) && Array.isArray(c.issues) && c.issues.every(nonempty) && row.holidayCount === c.holidays.length && same(row.issues, c.issues), `audit payload mismatch ${k}`);
        entry.sha256 = row.sha256;
        entry.issues = c.issues;
        if (row.status === 'candidate') {
          const raw = await inspectCorrection(directory, c, row.correction);
          validateProvenance(raw, country, year, k);
          if (raw !== c) {
            validateProvenance(c, country, year, k, true);
            entry.correction = row.correction;
          }
          entry.rows = c.holidays.length;
          entry.public = c.holidays.filter(h => h.scope === 'public').length;
          entry.substitutes = c.holidays.filter(h => h.substitute).length;
          entry.issueShards = Number(c.issues.length > 0);
          entry.nominalObservedPairs = countNominalObservedPairs(c.holidays);
        } else {
          assert(!Object.hasOwn(c, 'correction') && c.holidays.length === 0 && missing.includes(country), `unsupported shard contradicts engine catalog ${k}`);
        }
        verifiedChecks = checkOfficial(c, officialChecks);
      }
      for (const check of verifiedChecks) {
        assert(recorded.get(officialKey(check)) === check.passed, `official check disagrees with shard ${k}`);
        checks.push(check);
      }
      byYear[year] ??= count();
      increment(byYear[year], entry); increment(byCountry[country], entry); increment(totals, entry);
      entries.push(entry);
    }
    assert(files.size === 0, `unexpected extra shard(s) for ${country}`);
  }
  const dirs = sorted(await readdir(resolve(directory, 'candidates')));
  assert(same(dirs, codes), 'extra/missing candidate country directory');
  assert(checks.length === officialChecks.length && STATUSES.every(s => totals[s] === report.summary?.[s]), 'audit summary mismatch');
  const gates = {
    allCandidateShardsGenerated: totals.candidate === expected.size,
    catalogMatchesPinnedRules: missing.length === 0 && added.length === 0,
    officialSamplesPass: checks.every(x => x.passed)
  };
  // Generator issues are review work items (release.mjs requires a per-shard
  // `issuesResolved` review), not integrity failures. Report them, but do not
  // make the structural gates, or CI, depend on them.
  const reviewSignals = {noUnresolvedGeneratorIssues: totals.issueShards === 0, issueShards: totals.issueShards};
  return {
    schema: AUDIT_SCHEMA, scope: 'candidate-only', sourceVersion: SOURCE_VERSION,
    repoHead: report.repoHead, lockSha256: report.lockSha256, licenseSha256: report.licenseSha256, auditSha256, expectedCountryYears: expected.size,
    releaseEligible: 0, previousInventoryVerified: false, previousUidsVerified: false,
    missing, added, popularMissing, totals, byYear, byCountry, officialChecks: checks, gates, reviewSignals, entries
  };
}

export function compareCandidateAudits(left, right) {
  for (const s of [left, right]) {
    assert(s?.schema === AUDIT_SCHEMA && s.scope === 'candidate-only' && s.releaseEligible === 0 && s.sourceVersion === SOURCE_VERSION && Array.isArray(s.entries) && s.entries.length === s.expectedCountryYears, 'invalid candidate audit summary');
    assert(s.entries.every(e => isCountry(e.country) && isYear(e.year) && STATUSES.includes(e.status) && (e.status === 'unavailable' ? nonempty(e.reason) : isDigest(e.sha256))) && new Set(s.entries.map(e => key(e.country, e.year))).size === s.entries.length, 'invalid candidate audit entries');
  }
  assert(left.repoHead === right.repoHead && left.lockSha256 === right.lockSha256 && left.licenseSha256 === right.licenseSha256, 'different source/lock: timezones not comparable');
  const a = new Map(left.entries.map(e => [key(e.country, e.year), e]));
  const b = new Map(right.entries.map(e => [key(e.country, e.year), e]));
  const differences = [];
  let identicalCandidates = 0;
  for (const k of sorted(new Set([...a.keys(), ...b.keys()]))) {
    const l = a.get(k), r = b.get(k);
    if (!l || !r || !same(l, r)) differences.push({key: k, left: l ?? null, right: r ?? null});
    else if (l.status === 'candidate') identicalCandidates++;
  }
  const officialChecksEqual = same(left.officialChecks, right.officialChecks);
  return {schema: 'ghc-candidate-timezone-comparison-v1', repoHead: left.repoHead, lockSha256: left.lockSha256,
    expectedCountryYears: left.expectedCountryYears, identicalCandidates, differences, officialChecksEqual,
    byteParity: differences.length === 0 && officialChecksEqual,
    bothCandidateAuditGatesPass: [left, right].every(s => s.gates && Object.keys(s.gates).length === 3 && Object.values(s.gates).every(v => v === true)), releaseEligible: 0};
}
