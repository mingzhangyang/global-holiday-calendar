// H2.7C semantic claim and rule engine verification. Offline, deterministic,
// run in two extreme host timezones by CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Holidays from 'date-holidays';
import { SOURCE_VERSION } from '../lib/contract.mjs';
import { easter, evaluateDateSpec, validateDateSpec, traditionalDates, weekdayOf, dayNumber, civilDate, NoOccurrence, TRADITIONAL_ALGORITHM, checkAlgorithmVersions, checkProviderOutput } from './calendar-rules.mjs';
import { validateRuleRegistry, validateRuleSet, evaluateRuleSet, compareClaims, acceptRuleRegistry, ruleSetDigest } from './semantics.mjs';
import { reconcile } from './pipeline.mjs';

const config = name => JSON.parse(readFileSync(new URL('../config/' + name + '.json', import.meta.url), 'utf8'));
const rules = config('holiday-rules'), evidence = config('official-evidence'), publication = config('official-publication');
const samples = config('traditional-date-samples');
const set = id => structuredClone(rules.ruleSets.find(r => r.id === id));
const scope = id => evidence.scopes.find(s => s.id === id);
const resign = rs => { rs.review.rulesSha256 = ruleSetDigest(rs); return rs; };
const run = (rs, id) => compareClaims(rs, evaluateRuleSet(rs, scope(id).year), scope(id), publication);
const rowsOf = (rs, year) => evaluateRuleSet(rs, year).flatMap(c => c.rows.map(r => [r.date, r.key, r.dateRole]));

test('civil date arithmetic and computus are host-timezone independent', () => {
  assert.equal(weekdayOf('1970-01-01'), 'thursday');
  assert.equal(weekdayOf('1969-12-31'), 'wednesday');
  assert.equal(civilDate(dayNumber('2028-02-29') + 1), '2028-03-01');
  for (let y = 1900; y <= 2099; y++) {
    for (const [calendar, rule] of [['gregorian', 'easter'], ['julian', 'orthodox']]) {
      const hd = new Holidays(); hd.init(); hd.setHoliday(rule, { name: 'x', type: 'public' });
      assert.equal(easter(y, calendar), hd.getHolidays(y)[0].date.slice(0, 10), `${calendar} easter ${y}`);
    }
  }
});

test('gregorian date rules: fixed, nth, last, weekday-relative and relative', () => {
  assert.deepEqual(evaluateDateSpec({ kind: 'fixed', month: 2, day: 29 }, 2027), []);
  assert.deepEqual(evaluateDateSpec({ kind: 'fixed', month: 2, day: 29 }, 2028), ['2028-02-29']);
  assert.deepEqual(evaluateDateSpec({ kind: 'nth-weekday', month: 11, weekday: 'thursday', n: 4 }, 2026), ['2026-11-26']);
  assert.throws(() => evaluateDateSpec({ kind: 'nth-weekday', month: 2, weekday: 'monday', n: 5 }, 2026), /does not exist/);
  assert.deepEqual(evaluateDateSpec({ kind: 'last-weekday', month: 5, weekday: 'monday' }, 2027), ['2027-05-31']);
  const anchor = { kind: 'fixed', month: 1, day: 6 }; // Tuesday in 2026
  const wr = direction => evaluateDateSpec({ kind: 'weekday-relative', anchor, weekday: 'tuesday', direction }, 2026)[0];
  assert.deepEqual([wr('after'), wr('on-or-after'), wr('before'), wr('on-or-before')], ['2026-01-13', '2026-01-06', '2025-12-30', '2026-01-06']);
  assert.deepEqual(evaluateDateSpec({ kind: 'relative', anchor: { kind: 'nth-weekday', month: 11, weekday: 'monday', n: 1 }, offset: 1 }, 2026), ['2026-11-03']);
  assert.deepEqual(evaluateDateSpec({ kind: 'one-off', date: '2023-05-08' }, 2024), []);
  for (const bad of [{ kind: 'fixed', month: 2, day: 30 }, { kind: 'relative', anchor: { kind: 'easter', calendar: 'gregorian' }, offset: 0 },
    { kind: 'easter', calendar: 'coptic' }, { kind: 'cron', rule: '0 0 1 1 *' }, { kind: 'fixed', month: 1, day: 1, extra: true },
    { kind: 'traditional', calendar: 'chinese', month: 1, day: 1, rule: 'easter' },
    { kind: 'relative', offset: 1, anchor: { kind: 'relative', offset: 1, anchor: { kind: 'relative', offset: 1, anchor: { kind: 'relative', offset: 1, anchor: { kind: 'fixed', month: 1, day: 1 } } } } }])
    assert.throws(() => validateDateSpec(bad));
});

test('traditional calendars reuse the pinned algorithm and match reviewed samples', () => {
  const cn = { 'Spring Festival': { calendar: 'chinese', month: 1, day: 1 }, 'Qingming Festival': { calendar: 'chinese-solar-term', term: 5 },
    'Dragon Boat Festival': { calendar: 'chinese', month: 5, day: 5 }, 'Mid-Autumn Festival': { calendar: 'chinese', month: 8, day: 15 } };
  const il = { 'Passover (Pesach)': { calendar: 'hebrew', month: 'Nisan', day: 15 }, 'Rosh Hashanah (Yom Teruah)': { calendar: 'hebrew', month: 'Tishrei', day: 1 },
    'Day of Atonement (Yom Kippur)': { calendar: 'hebrew', month: 'Tishrei', day: 10 } };
  let checked = 0;
  for (const [country, map] of [['CN', cn], ['IL', il]]) for (const [name, ...dates] of samples[country].checks) {
    dates.forEach((date, i) => { assert.deepEqual(traditionalDates({ kind: 'traditional', ...map[name] }, 2025 + i), [date], name); checked++; });
  }
  assert.equal(checked, 21);
  assert.deepEqual(evaluateDateSpec({ kind: 'traditional', calendar: 'equinox', event: 'september', utcOffset: '+09:00' }, 2026), ['2026-09-23']);
  assert.throws(() => validateDateSpec({ kind: 'traditional', calendar: 'islamic', month: 'Shawal', day: 1 }), /islamic/);
});

test('every reviewed rule set reproduces each bound evidence scope exactly, with published identities', () => {
  const result = acceptRuleRegistry(rules, evidence, publication);
  assert.equal(result.accepted, true);
  assert.deepEqual([result.ruleSets, result.scopes, result.acceptedScopes, result.scopesWithDeclaredDiscrepancies, result.reviewedScopes, result.diagnosticScopes], [21, 51, 51, 0, 49, 2]);
  assert.equal(result.totals.reviewedRows, 578);
  assert.equal(result.totals.matched, 578);
  assert.equal(result.totals.publishedIdentities, 558);
  assert.equal(result.totals.declaredDiscrepancies, 0);
  assert.equal(result.totals.exceptions, 3);
  for (const r of result.reports) for (const m of r.matched) {
    assert.equal(m.key, m.evidenceKey);
    // Diagnostic scopes have no publication plan, so no identity to report.
    if (r.comparisonPolicy === 'reviewed') assert.match(m.publishedIdentity.officialId, /^of1-[a-f0-9]{64}$/);
    else assert.equal(m.publishedIdentity, null);
  }
  // Repeated evaluation is byte-identical.
  assert.deepEqual(acceptRuleRegistry(rules, evidence, publication), result);
});

test('registry rejects edits without review, scope drift, competing rule sets and unsafe labels', () => {
  assert.doesNotThrow(() => validateRuleRegistry(rules, evidence));
  const edited = structuredClone(rules); edited.ruleSets[0].rules[0].date.day = 2;
  assert.throws(() => validateRuleRegistry(edited, evidence), /changed after review/);
  const tamper = (id, fn, pattern) => { const rs = set(id); fn(rs); resign(rs); assert.throws(() => validateRuleSet(rs, evidence.scopes), pattern); };
  tamper('de-national-statutory', rs => { rs.basis = 'national-bank'; }, /scope mismatch/);
  tamper('de-national-statutory', rs => { rs.scopeRefs.push('official-evidence:fr-2026-national-statutory'); }, /scope mismatch/);
  tamper('de-national-statutory', rs => { rs.validYears.from = 2027; }, /scope mismatch/);
  tamper('de-national-statutory', rs => { rs.rules[0].names = { de: 'Neujahr' }; }, /names/);
  tamper('de-national-statutory', rs => { rs.rules[0].names.xx_YY = 'bad'; }, /names/);
  tamper('de-national-statutory', rs => { rs.rules[0].names.en = '<b>x</b>'; }, /names/);
  tamper('de-national-statutory', rs => { rs.rules.push(structuredClone(rs.rules[0])); }, /rule list/);
  tamper('de-national-statutory', rs => { rs.rules[0].dayPart = { kind: 'part', from: '13:00', to: '12:00' }; }, /partial-day/);
  tamper('gb-eng-bank', rs => { rs.rules[0].dayPart = { kind: 'part', from: '00:00', to: '12:00' }; }, /cannot shift/);
  tamper('gb-eng-bank', rs => { rs.observance = { shift: 'fixed-direction', previous: ['friday'], next: ['sunday'] }; }, /fixed-direction/);
  tamper('de-national-statutory', rs => { rs.rules[0].crossYear = { key: 'x' }; }, /crossYear/);
  tamper('us-federal-observed', rs => { rs.rules[0].crossYear.key = 'Bad Key'; }, /crossYear key/);
  tamper('us-federal-observed', rs => { rs.rules[0].exceptions = [{ year: 2026, date: '2029-01-01', reason: 'x' }]; }, /exception/);
  const duplicate = structuredClone(rules); duplicate.ruleSets.push({ ...set('de-national-statutory'), id: 'de-copy' }); resign(duplicate.ruleSets.at(-1));
  assert.throws(() => validateRuleRegistry(duplicate, evidence), /duplicate rule set/);
});

test('comparison detects missing, extra, date, key, role and ambiguity failures', () => {
  const removed = set('gb-eng-bank'); removed.rules = removed.rules.filter(r => r.key !== 'boxing');
  let r = run(removed, 'gb-2026-regional-bank-eng');
  assert.equal(r.accepted, false); assert.deepEqual(r.missing.map(m => m.evidenceKey), ['boxing']);
  const moved = set('gb-eng-bank'); moved.rules.find(x => x.key === 'summer').date = { kind: 'nth-weekday', month: 8, weekday: 'monday', n: 1 };
  r = run(moved, 'gb-2026-regional-bank-eng');
  assert.deepEqual([r.missing.map(m => m.evidenceKey), r.extra.map(e => e.date)], [['summer'], ['2026-08-03']]);
  const rekeyed = set('gb-eng-bank'); rekeyed.rules.find(x => x.key === 'spring').key = 'whitsun';
  r = run(rekeyed, 'gb-2026-regional-bank-eng');
  assert.deepEqual(r.keyConflicts.map(k => [k.key, k.evidenceKey]), [['whitsun', 'spring']]);
  // Keeping weekend nominal days changes both the rows and the engine role.
  const keep = set('gb-eng-bank'); keep.observance = { ...keep.observance, keepNominal: true };
  r = run(keep, 'gb-2026-regional-bank-eng');
  assert.deepEqual(r.extra.map(e => [e.date, e.dateRole]), [['2026-12-26', 'nominal']]);
  const noShift = set('gb-eng-bank'); noShift.observance = { shift: 'none' };
  r = run(noShift, 'gb-2026-regional-bank-eng');
  assert.deepEqual([r.missing.map(m => m.date), r.extra.map(e => e.date)], [['2026-12-28'], ['2026-12-26']]);
  const roles = set('us-federal-observed'); roles.rules.find(x => x.key === 'independence').observance = { shift: 'none' };
  r = run(roles, 'us-2026-federal-observed');
  assert.deepEqual(r.extra.map(e => e.date), ['2026-07-04']);
  // A second rule with the same name and date makes the reciprocal graph ambiguous.
  const twin = set('de-national-statutory'); twin.rules.push({ ...structuredClone(twin.rules[0]), key: 'new-year-twin' });
  r = run(twin, 'de-2026-national-statutory');
  assert.equal(r.accepted, false); assert.equal(r.ambiguous.length, 2); assert.equal(r.matched.length, 8);
  // Same date alone never matches.
  const renamed = set('de-national-statutory'); renamed.rules[0].names = { en: 'Neujahrstag' };
  r = run(renamed, 'de-2026-national-statutory');
  assert.deepEqual(r.extra[0].sameDateEvidenceKeys, ['new-year']);
  assert.throws(() => compareClaims(set('de-national-statutory'), evaluateRuleSet(set('de-national-statutory'), 2026), scope('fr-2026-national-statutory')), /not bound/);
});

test('observance policies: cascading substitutes, keep-nominal, fixed direction and regional weekend', () => {
  assert.deepEqual(rowsOf(set('gb-sct-bank'), 2027).slice(0, 2), [['2027-01-01', 'new-year', 'nominal'], ['2027-01-04', 'jan2', 'substitute']]);
  assert.deepEqual(rowsOf(set('gb-eng-bank'), 2027).slice(-2), [['2027-12-27', 'christmas', 'substitute'], ['2027-12-28', 'boxing', 'substitute']]);
  const jp = rowsOf(set('jp-national-statutory'), 2026).sort((x, y) => x[0].localeCompare(y[0]));
  assert.deepEqual(jp.filter(r => r[0] >= '2026-05-03' && r[0] <= '2026-05-06'), [['2026-05-03', 'constitution', 'nominal'],
    ['2026-05-04', 'greenery', 'nominal'], ['2026-05-05', 'children', 'nominal'], ['2026-05-06', 'constitution-substitute', 'substitute']]);
  assert.deepEqual(jp.filter(r => r[1] === 'citizens-holiday'), [['2026-09-22', 'citizens-holiday', 'nominal']]);
  // Friday-Saturday weekend: Friday moves back to Thursday, Saturday forward to Sunday.
  const gulf = { ...set('de-national-statutory'), id: 'synthetic-gulf', weekend: ['friday', 'saturday'],
    observance: { shift: 'fixed-direction', previous: ['friday'], next: ['saturday'] } };
  gulf.rules = [{ key: 'a', names: { en: 'A' }, date: { kind: 'fixed', month: 1, day: 2 } }, { key: 'b', names: { en: 'B' }, date: { kind: 'fixed', month: 1, day: 3 } }];
  resign(gulf);
  assert.deepEqual(rowsOf(gulf, 2026), [['2026-01-01', 'a', 'substitute'], ['2026-01-04', 'b', 'substitute']]);
  gulf.observance = { shift: 'next-free-day', triggers: ['friday', 'saturday'], skip: ['friday', 'saturday'] }; resign(gulf);
  assert.deepEqual(rowsOf(gulf, 2026), [['2026-01-04', 'a', 'substitute'], ['2026-01-05', 'b', 'substitute']]);
  // A fixed-direction shift onto another holiday fails closed.
  gulf.observance = { shift: 'fixed-direction', previous: ['saturday'], next: [] };
  gulf.weekend = ['saturday', 'sunday']; resign(gulf);
  assert.throws(() => evaluateRuleSet(gulf, 2026), /observance collision/);
  // ...but a collision confined to a neighbouring year does not block this one.
  const edge = { ...gulf, rules: [{ key: 'c', names: { en: 'C' }, date: { kind: 'fixed', month: 12, day: 25 } },
    { key: 'd', names: { en: 'D' }, date: { kind: 'fixed', month: 12, day: 26 } }] };
  resign(edge); // 2026-12-26 is Saturday and collides with Friday 25; 2027-12-25 is Saturday and moves freely; Sunday 26 stays (only Saturdays move).
  assert.throws(() => evaluateRuleSet(edge, 2026), /observance collision for d on 2026-12-25/);
  assert.deepEqual(rowsOf(edge, 2027), [['2027-12-24', 'c', 'substitute'], ['2027-12-26', 'd', 'nominal']]);
});

test('cross-year observances need an explicit reviewed key; effective intervals, cycles and one-offs apply', () => {
  const us = set('us-federal-observed');
  assert.deepEqual(rowsOf(us, 2027).at(-1), ['2027-12-31', 'next-new-year', 'substitute']);
  assert.equal(rowsOf(us, 2022).some(r => r[0] === '2021-12-31'), false);
  assert.deepEqual(rowsOf(set('us-md-state-employee'), 2027).at(-1), ['2027-12-31', 'new-year-2028-observed', 'substitute']);
  delete us.rules[0].crossYear; resign(us);
  assert.throws(() => evaluateRuleSet(us, 2027), /unreviewed cross-year/);
  assert.equal(rowsOf(set('us-federal-observed'), 2020).some(r => r[1] === 'juneteenth'), false);
  assert.deepEqual(rowsOf(set('us-federal-observed'), 2021).find(r => r[1] === 'juneteenth'), ['2021-06-18', 'juneteenth', 'substitute']);
  assert.equal(rowsOf(set('us-md-state-employee'), 2027).some(r => r[1] === 'election'), false);
  assert.equal(rowsOf(set('us-md-state-employee'), 2028).some(r => r[0] === '2028-11-07'), true);
  assert.equal(rowsOf(set('cn-national-statutory'), 2024).some(r => r[1] === 'spring-eve' || r[1] === 'labor-2'), false);
  assert.equal(rowsOf(set('gb-eng-bank'), 2026).some(r => r[1] === 'coronation'), false);
  assert.equal(evaluateRuleSet(set('gb-eng-bank'), 2023).find(c => c.ruleKey === 'coronation').designation, 'one-off');
  assert.throws(() => evaluateRuleSet(set('gb-eng-bank'), 2031), /evaluation window/);
  const omit = set('de-national-statutory'); omit.rules[1].exceptions = [{ year: 2026, omit: true, reason: 'synthetic omission' }]; resign(omit);
  assert.equal(rowsOf(omit, 2026).some(r => r[1] === 'good-friday'), false);
  const moved = set('de-national-statutory'); moved.rules[3].exceptions = [{ year: 2026, date: '2026-05-04', reason: 'synthetic move' }]; resign(moved);
  assert.equal(evaluateRuleSet(moved, 2026).find(c => c.ruleKey === 'labour').exception, 'synthetic move');
});

test('partial days are claims but never full-day matches; Islamic dates carry their certainty', () => {
  const de = set('de-national-statutory');
  de.rules.push({ key: 'christmas-eve', names: { en: 'Christmas Eve', de: 'Heiligabend' }, date: { kind: 'fixed', month: 12, day: 24 }, dayPart: { kind: 'part', from: '14:00', to: '24:00' } });
  resign(de);
  const r = run(de, 'de-2026-national-statutory');
  assert.equal(r.accepted, true); assert.deepEqual(r.exceptions.map(e => [e.key, e.dayPart.from]), [['christmas-eve', '14:00']]);
  const eid = { ...set('de-national-statutory'), rules: [{ key: 'eid', names: { en: 'Eid al-Fitr' }, date: { kind: 'traditional', calendar: 'islamic', month: 'Shawwal', day: 1 } }] };
  resign(eid);
  const claim = evaluateRuleSet(eid, 2026)[0];
  assert.deepEqual([claim.nominalDate, claim.dateCertainty, claim.dateAlgorithm], ['2026-03-20', 'calculated-may-differ-from-announcement', TRADITIONAL_ALGORITHM]);
});

test('claims are versioned content-addressed records', () => {
  const a = evaluateRuleSet(set('fr-national-statutory'), 2026), b = evaluateRuleSet(set('fr-national-statutory'), 2026);
  assert.deepEqual(a, b);
  assert.ok(a.every(c => /^sc1-[a-f0-9]{64}$/.test(c.claimId) && c.verification === 'rule-predicted' && c.ruleSetVersion === 1));
  assert.equal(new Set(a.map(c => c.claimId)).size, a.length);
  const bumped = set('fr-national-statutory'); bumped.version = 2; resign(bumped);
  const c = evaluateRuleSet(bumped, 2026);
  assert.ok(c.every((x, i) => x.claimId !== a[i].claimId && x.nominalDate === a[i].nominalDate));
  assert.equal(a.find(x => x.ruleKey === 'national').rows[0].names.fr, 'Fête nationale');
});

test('the acquisition reconcile output is unchanged by the shared matcher', () => {
  const s = scope('de-2026-national-statutory');
  const context = { scope: { ref: 'official-evidence:' + s.id, path: s.path, year: s.year, basis: s.basis }, expected: s, profile: { id: 'p', sourceRef: 'x' } };
  const row = (sourceName, date) => ({ sourceRef: 'x', path: s.path, year: s.year, basis: s.basis, sourceName, date, kind: 'full-day-claim', verification: 'diagnostic-only' });
  const r = reconcile([row('New Year’s Day', '2026-01-01'), row('Good Friday', '2026-04-03'), row('Good Friday', '2026-04-03'), row('Other', '2026-05-01')], context);
  assert.deepEqual([r.counts.matched, r.counts.ambiguous, r.counts.extra, r.counts.missing], [1, 2, 1, 7]);
  assert.deepEqual(r.extra[0].sameDateEvidenceKeys, ['labour']);
});

test('a wrong observance role fails even when every date and name matches', () => {
  // Boxing Day written as a fixed 28 December reproduces the 2026 dates exactly;
  // only the engine-role check can tell it is not the reviewed substitute rule.
  const gb = set('gb-eng-bank'); gb.rules.find(r => r.key === 'boxing').date = { kind: 'fixed', month: 12, day: 28 }; resign(gb);
  const r = run(gb, 'gb-2026-regional-bank-eng');
  assert.deepEqual([r.accepted, r.counts.matched, r.counts.missing, r.counts.extra, r.counts.keyConflicts], [false, 8, 0, 0, 0]);
  assert.deepEqual(r.roleConflicts.map(c => [c.key, c.dateRole, c.evidenceRole]), [['boxing', 'nominal', 'substitute']]);
});

test('traditional adapter fails closed on dates that do not exist', () => {
  const t = (spec, year) => traditionalDates({ kind: 'traditional', ...spec }, year);
  assert.throws(() => t({ calendar: 'chinese', month: 6, day: 1, leapMonth: true }, 2026), /leap month 6 does not exist in 2026/);
  assert.deepEqual(t({ calendar: 'chinese', month: 6, day: 1, leapMonth: true }, 2025), ['2025-07-25']);
  assert.throws(() => t({ calendar: 'chinese', month: 12, day: 30 }, 2025), /day 30 does not exist/);
  assert.throws(() => t({ calendar: 'islamic', month: 'Ramadan', day: 30 }, 2027), /day 30 does not exist/);
  assert.throws(() => t({ calendar: 'hebrew', month: 'Cheshvan', day: 30 }, 2025), /day 30 does not exist/);
  assert.deepEqual(t({ calendar: 'islamic', month: 'Ramadan', day: 30 }, 2026), ['2026-03-19']);
  for (const month of ['Adar', 'Adar 1', 'Adar 2']) assert.throws(() => validateDateSpec({ kind: 'traditional', calendar: 'hebrew', month, day: 14 }), /hebrew/);
  // A Hebrew date can be absent from a Gregorian year: that is NoOccurrence, never an empty success.
  assert.throws(() => t({ calendar: 'hebrew', month: 'Tevet', day: 10 }, 2003), e => e instanceof NoOccurrence);
  assert.deepEqual(t({ calendar: 'hebrew', month: 'Tevet', day: 10 }, 2004).length, 2);
  assert.doesNotThrow(() => checkAlgorithmVersions());
  assert.throws(() => checkAlgorithmVersions(name => name === 'date-chinese' ? '2.2.3' : { 'date-holidays': SOURCE_VERSION, 'date-holidays-parser': '3.7.0', astronomia: '4.3.1', caldate: '2.1.0' }[name]), /version drift: date-chinese/);
  assert.equal(TRADITIONAL_ALGORITHM, `date-holidays@${SOURCE_VERSION}+date-holidays-parser@3.7.0+date-chinese@2.2.2+astronomia@4.3.1+caldate@2.1.0`);
  // An Islamic date can occur twice in one Gregorian year: that fails closed.
  assert.equal(t({ calendar: 'islamic', month: 'Muharram', day: 1 }, 2008).length, 2);
  const twice = { ...set('de-national-statutory'), validYears: { from: 2008, to: 2010 }, scopeRefs: [],
    rules: [{ key: 'hijri-new-year', names: { en: 'Islamic New Year' }, date: { kind: 'traditional', calendar: 'islamic', month: 'Muharram', day: 1 } }] };
  resign(twice);
  assert.throws(() => evaluateRuleSet(twice, 2008), /several dates/);
});

test('a missing occurrence only in a neighbouring year does not block the evaluated year', () => {
  const fifth = { ...set('de-national-statutory'), rules: [{ key: 'fifth', names: { en: 'Fifth Thursday' }, date: { kind: 'nth-weekday', month: 10, weekday: 'thursday', n: 5 } }] };
  resign(fifth);
  assert.throws(() => evaluateDateSpec(fifth.rules[0].date, 2027), e => e instanceof NoOccurrence);
  assert.deepEqual(rowsOf(fifth, 2026), [['2026-10-29', 'fifth', 'nominal']]);
  assert.throws(() => evaluateRuleSet(fifth, 2027), /does not exist in 2027/);
});

test('validation rejects ignored or unevaluable configuration', () => {
  const tamper = (id, fn, pattern, scopes = evidence.scopes) => { const rs = set(id); fn(rs); resign(rs); assert.throws(() => validateRuleSet(rs, scopes), pattern); };
  tamper('jp-national-statutory', rs => { rs.rules.at(-1).exceptions = [{ year: 2026, omit: true, reason: 'x' }]; }, /exceptions/);
  tamper('us-md-state-employee', rs => { rs.rules.find(r => r.key === 'election').exceptions = [{ year: 2027, date: '2027-11-02', reason: 'x' }]; }, /exception/);
  tamper('de-national-statutory', rs => { rs.rules[0].exceptions = [{ year: 2026, date: '2027-01-01', reason: 'x' }]; }, /exception/);
  tamper('de-national-statutory', rs => { rs.validYears = { from: 2060, to: 2099 }; rs.scopeRefs = []; }, /evaluation window/);
  tamper('de-national-statutory', rs => { rs.validYears = { from: 2026, to: 2077 }; }, /evaluation window/);
  tamper('gb-eng-bank', rs => { rs.scopeRefs = rs.scopeRefs.filter(r => !r.includes('2026')); }, /omits reviewed scopes: gb-2026-regional-bank-eng/);
  // Only reviewed or diagnostic evidence can be bound; a diagnostic scope is
  // bound like a reviewed one and cannot be cherry-picked away either.
  const unknown = structuredClone(evidence.scopes); unknown.find(s => s.id === 'gb-2026-regional-bank-eng').comparisonPolicy = 'pending';
  tamper('gb-eng-bank', () => {}, /scope mismatch/, unknown);
  tamper('ca-federal-entitlement-nominal', rs => { rs.scopeRefs = rs.scopeRefs.filter(r => !r.includes('2027')); }, /omits reviewed scopes: ca-2027-federal-entitlement-nominal/);
  assert.throws(() => validateDateSpec({ kind: 'nth-weekday', month: 1, weekday: 'monday', n: 6 }), /nth-weekday/);
});

test('bridge days need nominal holidays on both sides and honour skip days; effective.to ends a rule', () => {
  const base = { ...set('jp-national-statutory'), id: 'synthetic-bridge' };
  const bridge = { key: 'bridge', names: { en: 'Bridge' }, date: { kind: 'bridge', skip: ['sunday'] }, observance: { shift: 'none' } };
  // 2026-01-04 is a Sunday: its substitute is Monday 5; Tuesday 6 lies between a substitute and a nominal day.
  base.rules = [{ key: 'a', names: { en: 'A' }, date: { kind: 'fixed', month: 1, day: 4 } }, { key: 'b', names: { en: 'B' }, date: { kind: 'fixed', month: 1, day: 7 } }, bridge];
  resign(base);
  assert.deepEqual(rowsOf(base, 2026), [['2026-01-04', 'a', 'nominal'], ['2026-01-05', 'a-substitute', 'substitute'], ['2026-01-07', 'b', 'nominal']]);
  // Saturday 3 and Monday 5 sandwich Sunday 4, which the skip list excludes.
  base.rules = [{ key: 'a', names: { en: 'A' }, date: { kind: 'fixed', month: 1, day: 3 } }, { key: 'b', names: { en: 'B' }, date: { kind: 'fixed', month: 1, day: 5 } }, bridge];
  resign(base);
  assert.equal(rowsOf(base, 2026).some(r => r[1] === 'bridge'), false);
  base.rules[2] = { ...bridge, date: { kind: 'bridge', skip: [] } }; resign(base);
  assert.deepEqual(rowsOf(base, 2026).find(r => r[1] === 'bridge'), ['2026-01-04', 'bridge', 'nominal']);
  const ending = set('de-national-statutory'); ending.rules[0].effective = { to: '2026-12-31' }; resign(ending);
  assert.equal(rowsOf(ending, 2026).some(r => r[1] === 'new-year'), true);
  assert.equal(rowsOf(ending, 2027).some(r => r[1] === 'new-year'), false);
});

test('claim IDs bind all content while occurrence keys stay stable; published dates must agree', () => {
  const a = evaluateRuleSet(set('fr-national-statutory'), 2026);
  const edited = set('fr-national-statutory'); edited.legalScope += ' Edited.'; resign(edited);
  const b = evaluateRuleSet(edited, 2026);
  assert.ok(a.every((c, i) => c.claimId !== b[i].claimId && c.occurrenceKey === b[i].occurrenceKey && /^so1-[a-f0-9]{64}$/.test(c.occurrenceKey)));
  assert.equal(new Set(a.map(c => c.occurrenceKey)).size, a.length);
  const pub = structuredClone(publication);
  pub.scopes.find(s => s.id === 'fr-2026-national-statutory').events.find(e => e.key === 'victory').date = '2026-05-09';
  const fr = set('fr-national-statutory'), sc = scope('fr-2026-national-statutory');
  let r = compareClaims(fr, evaluateRuleSet(fr, 2026), sc, pub);
  assert.deepEqual([r.accepted, r.publishedConflicts.map(c => [c.key, c.publishedDate])], [false, [['victory', '2026-05-09']]]);
  const dup = structuredClone(publication), events = dup.scopes.find(s => s.id === 'fr-2026-national-statutory').events;
  events.push(structuredClone(events[0]));
  assert.throws(() => compareClaims(fr, evaluateRuleSet(fr, 2026), sc, dup), /duplicate published evidence key/);
  r = compareClaims(fr, evaluateRuleSet(fr, 2026), sc, publication);
  assert.equal(r.accepted, true);
  assert.equal(evaluateRuleSet(set('jp-national-statutory'), 2026).find(c => c.ruleKey === 'spring-equinox').dateCertainty, 'astronomical-prediction-pending-announcement');
  assert.equal(evaluateRuleSet(set('cn-national-statutory'), 2026).find(c => c.ruleKey === 'mid-autumn').dateCertainty, 'calendrical-calculation');
});

test('missing lunar days and leap months are NoOccurrence, skipped only in neighbouring years', () => {
  const t = (spec, year) => traditionalDates({ kind: 'traditional', ...spec }, year);
  // 2017: the regular sixth month has 29 days and is followed by the leap sixth month.
  assert.throws(() => t({ calendar: 'chinese', month: 6, day: 30 }, 2017), e => e instanceof NoOccurrence && /day 30/.test(e.message));
  assert.throws(() => t({ calendar: 'chinese', month: 6, day: 1, leapMonth: true }, 2026), e => e instanceof NoOccurrence);
  const cn = (key, date) => { const rs = { ...set('cn-national-statutory'), scopeRefs: [], rules: [{ key, names: { en: key }, date }] }; return resign(rs); };
  const leap = cn('leap-six', { kind: 'traditional', calendar: 'chinese', month: 6, day: 1, leapMonth: true });
  assert.deepEqual(rowsOf(leap, 2025), [['2025-07-25', 'leap-six', 'nominal']]);
  assert.throws(() => evaluateRuleSet(leap, 2026), /leap month 6 does not exist in 2026/);
  const eve = cn('last-day', { kind: 'traditional', calendar: 'chinese', month: 12, day: 30 });
  assert.deepEqual(rowsOf(eve, 2024), [['2024-02-09', 'last-day', 'nominal']]);
  assert.deepEqual(rowsOf(eve, 2030), [['2030-02-02', 'last-day', 'nominal']]);
  assert.throws(() => evaluateRuleSet(eve, 2027), /day 30 does not exist in that month in 2027/);
});

test('provider output and occurrence keys are checked', () => {
  assert.deepEqual(checkProviderOutput(['2026-03-02', '2026-01-05'], 2026), ['2026-01-05', '2026-03-02']);
  for (const bad of [['2027-01-01'], ['2026-02-30'], ['2026-01-01', '2026-01-01'], 'x']) assert.throws(() => checkProviderOutput(bad, 2026), /invalid traditional calendar output/);
  // Two bridge days from one rule in a year need distinct occurrence keys.
  const jp = { ...set('jp-national-statutory'), id: 'synthetic-two-bridges' };
  jp.rules = [['a', 3, 2], ['b', 3, 4], ['c', 10, 6], ['d', 10, 8]].map(([key, month, day]) => ({ key, names: { en: key }, date: { kind: 'fixed', month, day } }))
    .concat([{ key: 'bridge', names: { en: 'Bridge' }, date: { kind: 'bridge', skip: ['sunday'] }, observance: { shift: 'none' } }]);
  resign(jp);
  const bridges = evaluateRuleSet(jp, 2026).filter(c => c.ruleKey === 'bridge');
  assert.deepEqual(bridges.map(c => c.nominalDate), ['2026-03-03', '2026-10-07']);
  assert.notEqual(bridges[0].occurrenceKey, bridges[1].occurrenceKey);
  // The same rule observed in two nominal years (cross-year) also keeps distinct keys.
  const us = evaluateRuleSet(set('us-federal-observed'), 2027).filter(c => c.ruleKey === 'new-year');
  assert.deepEqual(us.map(c => c.nominalYear), [2027, 2028]);
  assert.notEqual(us[0].occurrenceKey, us[1].occurrenceKey);
});
