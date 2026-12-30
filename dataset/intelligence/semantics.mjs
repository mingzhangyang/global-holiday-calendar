// H2.7C versioned semantic claims and reviewed rule sets. Diagnostic only:
// claims are rule predictions, never authority, publication, or identity
// allocation. Matching reuses the reciprocal unique date+name graph of the
// acquisition pipeline and the evidence keys the publication layer already
// binds to official IDs and ICS UIDs.
import { createHash } from 'node:crypto';
import { WEEKDAYS, MIN_RULE_YEAR, MAX_RULE_YEAR, TRADITIONAL_ALGORITHM, validCivilDate, dayNumber, civilDate, weekdayOf, validateDateSpec, evaluateDateSpec, NoOccurrence } from './calendar-rules.mjs';
import { reciprocalEdges, nameKey } from './pipeline.mjs';
import { officialUid } from '../../shared/official-publication.js';

export const RULES_SCHEMA = 'holiday-intelligence-rules-v1';
export const CLAIM_SCHEMA = 'holiday-intelligence-semantic-claim-v1';
export const ACCEPTANCE_SCHEMA = 'holiday-intelligence-rule-acceptance-v1';
export const ENGINE_VERSION = '1';
const check = (ok, message) => { if (!ok) throw new Error(message); };
const exact = (o, required, optional = []) => o && typeof o === 'object' && !Array.isArray(o) &&
  required.every(k => Object.hasOwn(o, k)) && Object.keys(o).every(k => required.includes(k) || optional.includes(k));
const keyPattern = /^[a-z0-9][a-z0-9-]{0,80}$/;
const langPattern = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/;
const isText = x => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 300 && !/[\u0000-\u001f\u007f<>{}]/u.test(x);
const canonical = v => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);
const digest = v => createHash('sha256').update(canonical(v)).digest('hex');
const uniqueList = (xs, ok) => Array.isArray(xs) && new Set(xs).size === xs.length && xs.every(ok);

export function ruleSetDigest(ruleSet) {
  const { review, ...content } = ruleSet;
  return digest(content);
}

function validNames(names) {
  check(exact(names, ['en'], Object.keys(names ?? {})) && Object.keys(names).length <= 12 &&
    Object.entries(names).every(([lang, text]) => langPattern.test(lang) && isText(text)), 'invalid multilingual names');
}
function validAliases(aliases) {
  check(Array.isArray(aliases) && aliases.length <= 24 && aliases.every(a => exact(a, ['lang', 'text']) && langPattern.test(a.lang) && isText(a.text)) &&
    new Set(aliases.map(a => a.lang + '\u0000' + a.text)).size === aliases.length, 'invalid aliases');
}
function validTemplate(t, field) {
  check(typeof t === 'string' && t.length <= 120 && t.includes('{' + field + '}') && isText(t.replace(/\{(key|name|nominalYear)\}/g, 'x')), 'invalid ' + field + ' template');
}
// `relocate: true` states that the law moves the holiday itself: the moved
// date is the holiday (nominal role, own key and names), not a substitute day.
// It cannot be combined with keeping the nominal date.
const validRelocate = o => o.relocate === undefined || o.relocate === true && o.keepNominal !== true;
function validObservance(o, weekend) {
  check(o && typeof o === 'object', 'invalid observance policy');
  if (o.shift === 'none') { check(exact(o, ['shift']), 'invalid observance policy'); return; }
  const days = xs => uniqueList(xs, d => WEEKDAYS.includes(d));
  if (o.shift === 'fixed-direction') {
    check(exact(o, ['shift', 'previous', 'next'], ['keepNominal', 'relocate']) && days(o.previous) && days(o.next) &&
      !o.previous.some(d => o.next.includes(d)) && [...o.previous, ...o.next].every(d => weekend.includes(d)) &&
      (o.keepNominal === undefined || typeof o.keepNominal === 'boolean') && validRelocate(o), 'invalid fixed-direction observance');
    return;
  }
  check(o.shift === 'next-free-day' && exact(o, ['shift', 'triggers', 'skip'], ['keepNominal', 'relocate']) && days(o.triggers) && o.triggers.length > 0 &&
    days(o.skip) && o.skip.length < 7 && (o.keepNominal === undefined || typeof o.keepNominal === 'boolean') && validRelocate(o), 'invalid next-free-day observance');
}

const COMPARABLE = ['reviewed', 'diagnostic'];
export const DISCREPANCY_FINDINGS = ['missing', 'extra', 'keyConflicts', 'roleConflicts'];
const discrepancyId = d => [d.scopeRef, d.finding, d.key, d.date].join('|');

export function validateRuleSet(rs, evidenceScopes) {
  check(exact(rs, ['id', 'version', 'country', 'path', 'basis', 'legalScope', 'weekend', 'observance', 'substitute', 'validYears', 'scopeRefs', 'rules', 'review'], ['discrepancies']) &&
    keyPattern.test(rs.id) && Number.isInteger(rs.version) && rs.version >= 1 && /^[A-Z]{2}$/.test(rs.country) &&
    typeof rs.path === 'string' && /^[A-Z]{2}(\/[A-Z0-9-]{1,10}){0,3}$/.test(rs.path) && rs.path.split('/')[0] === rs.country &&
    keyPattern.test(rs.basis) && isText(rs.legalScope), 'invalid rule set header');
  check(uniqueList(rs.weekend, d => WEEKDAYS.includes(d)) && rs.weekend.length <= 3, 'invalid regional weekend');
  validObservance(rs.observance, rs.weekend);
  check(exact(rs.substitute, ['keyTemplate', 'aliasTemplates'], ['names']), 'invalid substitute labels');
  validTemplate(rs.substitute.keyTemplate, 'key');
  if (rs.substitute.names !== undefined) validNames(rs.substitute.names);
  check(Array.isArray(rs.substitute.aliasTemplates) && rs.substitute.aliasTemplates.length <= 8 &&
    rs.substitute.aliasTemplates.every(t => exact(t, ['lang', 'template']) && langPattern.test(t.lang)), 'invalid substitute alias templates');
  rs.substitute.aliasTemplates.forEach(t => validTemplate(t.template, 'name'));
  const { from, to } = rs.validYears ?? {};
  check(exact(rs.validYears, ['from', 'to']) && Number.isInteger(from) && Number.isInteger(to) && from >= MIN_RULE_YEAR + 1 &&
    to <= MAX_RULE_YEAR - 2 && from <= to && to - from <= 50, 'invalid rule set evaluation window');
  check(uniqueList(rs.scopeRefs, r => typeof r === 'string' && r.startsWith('official-evidence:')) && rs.scopeRefs.length > 0, 'rule set requires reviewed evidence scopes');
  for (const ref of rs.scopeRefs) {
    const scope = evidenceScopes.find(s => 'official-evidence:' + s.id === ref);
    check(scope && scope.path === rs.path && scope.basis === rs.basis && scope.country === rs.country &&
      scope.year >= from && scope.year <= to && COMPARABLE.includes(scope.comparisonPolicy), 'rule set scope mismatch: ' + ref);
  }
  // No cherry-picking: every reviewed or diagnostic scope of this path and
  // basis inside the evaluation window must be reproduced.
  const unbound = evidenceScopes.filter(s => s.path === rs.path && s.basis === rs.basis && COMPARABLE.includes(s.comparisonPolicy) &&
    s.year >= from && s.year <= to && !rs.scopeRefs.includes('official-evidence:' + s.id));
  check(!unbound.length, 'rule set omits reviewed scopes: ' + unbound.map(s => s.id).join(','));
  check(Array.isArray(rs.rules) && rs.rules.length > 0 && rs.rules.length <= 80 && new Set(rs.rules.map(r => r.key)).size === rs.rules.length, 'invalid rule list');
  for (const r of rs.rules) validateRule(r, rs);
  if (rs.discrepancies !== undefined) {
    // A reviewed, digest-bound statement that a bound scope disagrees with the
    // transcribed rule. It never makes a row match; it is reported as an open
    // review item and must correspond exactly to an observed finding.
    check(Array.isArray(rs.discrepancies) && rs.discrepancies.length > 0 && rs.discrepancies.length <= 20, 'invalid declared discrepancies');
    for (const d of rs.discrepancies) check(exact(d, ['scopeRef', 'finding', 'key', 'date', 'name', 'source', 'reason']) && rs.scopeRefs.includes(d.scopeRef) &&
      DISCREPANCY_FINDINGS.includes(d.finding) && keyPattern.test(d.key) && validCivilDate(d.date) && isText(d.name) && isText(d.reason) &&
      // The source that supports the reviewer's reading: an evidence source ID or an HTTPS URL.
      typeof d.source === 'string' && (/^official-evidence-source:[a-z0-9-]+$/.test(d.source) || /^https:\/\/[^\s]+$/.test(d.source)), 'invalid declared discrepancy');
    check(new Set(rs.discrepancies.map(discrepancyId)).size === rs.discrepancies.length, 'duplicate declared discrepancy');
  }
  check(exact(rs.review, ['checkedOn', 'rulesSha256']) && validCivilDate(rs.review.checkedOn) && /^[a-f0-9]{64}$/.test(rs.review.rulesSha256), 'invalid rule set review');
  check(rs.review.rulesSha256 === ruleSetDigest(rs), 'rule set changed after review: ' + rs.id);
}

function validateRule(r, rs) {
  check(exact(r, ['key', 'names', 'date'], ['aliases', 'dayPart', 'effective', 'cycle', 'observance', 'substitute', 'crossYear', 'exceptions']) && keyPattern.test(r.key), 'invalid rule ' + r?.key);
  validNames(r.names);
  if (r.aliases !== undefined) validAliases(r.aliases);
  if (r.date?.kind === 'bridge') check(exact(r.date, ['kind', 'skip']) && uniqueList(r.date.skip, d => WEEKDAYS.includes(d)), 'invalid bridge rule');
  else validateDateSpec(r.date);
  const part = r.dayPart?.kind === 'part';
  if (r.dayPart !== undefined) check(exact(r.dayPart, ['kind']) && r.dayPart.kind === 'full' ||
    exact(r.dayPart, ['kind', 'from', 'to']) && part && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.dayPart.from) &&
    /^([01]\d|2[0-4]):[0-5]\d$/.test(r.dayPart.to) && r.dayPart.from < r.dayPart.to, 'invalid partial-day rule');
  if (r.effective !== undefined) check(exact(r.effective, [], ['from', 'to']) && Object.keys(r.effective).length > 0 &&
    Object.values(r.effective).every(validCivilDate) && (!r.effective.from || !r.effective.to || r.effective.from <= r.effective.to), 'invalid effective interval');
  if (r.cycle !== undefined) check(exact(r.cycle, ['interval', 'anchorYear']) && Number.isInteger(r.cycle.interval) && r.cycle.interval >= 2 &&
    r.cycle.interval <= 10 && Number.isInteger(r.cycle.anchorYear), 'invalid recurrence cycle');
  if (r.observance !== undefined) validObservance(r.observance, rs.weekend);
  const shifting = (r.observance ?? rs.observance).shift !== 'none';
  check(!(part && shifting) && !(r.date.kind === 'bridge' && shifting), 'partial-day and bridge rules cannot shift');
  // Substitute labels would be silently ignored on a relocated holiday.
  check(!((r.observance ?? rs.observance).relocate && r.substitute), 'relocated holiday cannot carry substitute labels');
  for (const field of ['substitute', 'crossYear']) {
    if (r[field] === undefined) continue;
    check(exact(r[field], ['key'], ['names', 'aliases']) && shifting, 'invalid ' + field + ' labels');
    check(typeof r[field].key === 'string' && r[field].key.length <= 80 && keyPattern.test(r[field].key.replace(/\{(key|nominalYear)\}/g, 'x')), 'invalid ' + field + ' key');
    if (r[field].names !== undefined) validNames(r[field].names);
    if (r[field].aliases !== undefined) validAliases(r[field].aliases);
  }
  if (r.exceptions !== undefined) {
    // Bridge days are derived, never individually moved; an exception must fall
    // in an on-cycle year and keep the date inside its own civil year.
    check(r.date.kind !== 'bridge' && Array.isArray(r.exceptions) && r.exceptions.length <= 20 &&
      new Set(r.exceptions.map(e => e?.year)).size === r.exceptions.length, 'invalid rule exceptions');
    for (const e of r.exceptions) check((exact(e, ['year', 'date', 'reason']) && validCivilDate(e.date) && +e.date.slice(0, 4) === e.year ||
      exact(e, ['year', 'omit', 'reason']) && e.omit === true) && Number.isInteger(e.year) && isText(e.reason) &&
      (!r.cycle || onCycle(r.cycle, e.year)), 'invalid rule exception');
  }
}

export function validateRuleRegistry(config, evidence) {
  check(exact(config, ['schema', 'ruleSets']) && config.schema === RULES_SCHEMA && Array.isArray(config.ruleSets) &&
    new Set(config.ruleSets.map(r => r.id)).size === config.ruleSets.length, 'invalid rule registry');
  const bound = new Set();
  for (const rs of config.ruleSets) {
    validateRuleSet(rs, evidence.scopes);
    for (const d of rs.discrepancies ?? []) if (d.source.startsWith('official-evidence-source:'))
      check(Object.hasOwn(evidence.sources, d.source.split(':')[1]), 'declared discrepancy cites an unknown evidence source');
    // One reviewed rule set per path/basis: no competing interpretations.
    const key = rs.path + '|' + rs.basis;
    check(!bound.has(key), 'duplicate rule set for path and basis');
    bound.add(key);
  }
}

// ---- Evaluation ------------------------------------------------------------
function chainIncludes(spec, predicate) {
  return predicate(spec) || (spec.anchor ? chainIncludes(spec.anchor, predicate) : false) ||
    (spec.target ? chainIncludes(spec.target, predicate) : false);
}
const onCycle = (cycle, year) => ((year - cycle.anchorYear) % cycle.interval + cycle.interval) % cycle.interval === 0;
const fill = (template, vars) => template.replace(/\{(key|name|nominalYear)\}/g, (_, k) => String(vars[k]));
function nominalOccurrences(rs, year, evaluatedYear) {
  const out = [];
  for (const rule of rs.rules) {
    if (rule.date.kind === 'bridge') continue;
    if (rule.cycle && !onCycle(rule.cycle, year)) continue;
    const exception = rule.exceptions?.find(e => e.year === year);
    if (exception?.omit) continue;
    let dates;
    try { dates = exception ? [exception.date] : evaluateDateSpec(rule.date, year); }
    catch (error) {
      // A neighbouring year without any occurrence cannot place a row anywhere.
      // Every other failure, and any failure in the evaluated year, is fatal.
      if (error instanceof NoOccurrence && year !== evaluatedYear) continue;
      throw error;
    }
    check(dates.length <= 1, `rule ${rule.key} yields several dates in ${year}`);
    for (const date of dates) {
      if (rule.effective?.from && date < rule.effective.from || rule.effective?.to && date > rule.effective.to) continue;
      out.push({ rule, nominalYear: year, nominal: date, exception: exception?.reason ?? null });
    }
  }
  return out;
}

function assignObservance(rs, occurrences) {
  const full = occurrences.filter(o => o.rule.dayPart?.kind !== 'part');
  // Coinciding nominal dates are kept as separate claims; matching decides.
  const nominalDays = new Set(full.map(o => o.nominal));
  const taken = new Set(nominalDays);
  for (const o of [...occurrences].sort((a, b) => a.nominal.localeCompare(b.nominal) || a.rule.key.localeCompare(b.rule.key))) {
    const policy = o.rule.observance ?? rs.observance, weekday = weekdayOf(o.nominal);
    o.observed = null; o.keepNominal = policy.keepNominal === true; o.relocated = policy.relocate === true;
    if (policy.shift === 'fixed-direction' && (policy.previous.includes(weekday) || policy.next.includes(weekday))) {
      const step = policy.previous.includes(weekday) ? -1 : 1;
      let day = dayNumber(o.nominal) + step;
      while (rs.weekend.includes(weekdayOf(civilDate(day)))) day += step;
      const date = civilDate(day);
      // Recorded, not thrown: a collision in a neighbouring year that never
      // reaches the evaluated civil year must not block it (checked below).
      if (taken.has(date)) { o.unresolved = `observance collision for ${o.rule.key} on ${date}`; o.unresolvedDates = [o.nominal, date]; continue; }
      o.observed = date; taken.add(date);
    } else if (policy.shift === 'next-free-day' && policy.triggers.includes(weekday)) {
      let day = dayNumber(o.nominal) + 1, guard = 0;
      while (guard < 14 && (policy.skip.includes(weekdayOf(civilDate(day))) || taken.has(civilDate(day)))) { day++; guard++; }
      if (guard >= 14) { o.unresolved = `no free substitute day for ${o.rule.key}`; o.unresolvedDates = [o.nominal, civilDate(day)]; continue; }
      o.observed = civilDate(day); taken.add(o.observed);
    }
  }
  return { nominalDays, taken };
}

function bridgeOccurrences(rs, year, nominalDays, taken) {
  const out = [];
  for (const rule of rs.rules.filter(r => r.date.kind === 'bridge')) {
    if (rule.cycle && !onCycle(rule.cycle, year)) continue;
    for (let day = dayNumber(`${year}-01-01`); day <= dayNumber(`${year}-12-31`); day++) {
      const date = civilDate(day);
      if (taken.has(date) || rule.date.skip.includes(weekdayOf(date)) || !nominalDays.has(civilDate(day - 1)) || !nominalDays.has(civilDate(day + 1))) continue;
      if (rule.effective?.from && date < rule.effective.from || rule.effective?.to && date > rule.effective.to) continue;
      out.push({ rule, nominalYear: year, nominal: date, observed: null, keepNominal: false, exception: null, bridge: true });
    }
  }
  return out;
}

function labels(rs, rule, role, nominalYear) {
  check(role !== 'cross-year' || rule.crossYear, `unreviewed cross-year observance for ${rule.key}`);
  const base = role === 'cross-year' ? rule.crossYear : rule.substitute ?? {};
  const subNames = rule.substitute?.names ?? rs.substitute.names ?? rule.names;
  const names = role === 'nominal' ? rule.names : base.names ?? subNames;
  const aliases = [...(rule.aliases ?? [])];
  if (role !== 'nominal') {
    for (const t of rs.substitute.aliasTemplates) if (rule.names[t.lang]) aliases.push({ lang: t.lang, text: fill(t.template, { name: rule.names[t.lang] }) });
    aliases.push(...(rule.substitute?.aliases ?? []), ...(role === 'cross-year' ? base.aliases ?? [] : []));
  }
  const keyTemplate = role === 'nominal' ? '{key}' : role === 'cross-year' ? base.key : rule.substitute?.key ?? rs.substitute.keyTemplate;
  const key = fill(keyTemplate, { key: rule.key, nominalYear });
  check(keyPattern.test(key), 'invalid derived claim key');
  const seen = new Set(), unique = aliases.filter(a => { const k = a.lang + '\u0000' + a.text; if (seen.has(k)) return false; seen.add(k); return true; });
  return { key, names, aliases: unique };
}

/** Versioned semantic claims for one civil year of one reviewed rule set. */
export function evaluateRuleSet(rs, year) {
  check(Number.isInteger(year) && year >= rs.validYears.from && year <= rs.validYears.to, `year ${year} outside reviewed evaluation window of ${rs.id}`);
  const occurrences = [year - 1, year, year + 1].flatMap(y => nominalOccurrences(rs, y, year));
  const { nominalDays, taken } = assignObservance(rs, occurrences);
  occurrences.push(...bridgeOccurrences(rs, year, nominalDays, taken));
  const rulesSha256 = rs.review.rulesSha256, claims = [];
  for (const o of occurrences.sort((a, b) => a.nominal.localeCompare(b.nominal) || a.rule.key.localeCompare(b.rule.key))) {
    // Any unresolved observance whose nominal or candidate date touches the
    // evaluated year fails closed; the whole year is then unevaluable.
    check(!o.unresolved || !o.unresolvedDates.some(d => +d.slice(0, 4) === year), o.unresolved);
    if (o.unresolved) continue;
    const candidates = o.observed ? [...(o.keepNominal ? [['nominal', o.nominal]] : []), [o.relocated ? 'nominal' : 'substitute', o.observed]] : [['nominal', o.nominal]];
    const rows = [];
    for (const [dateRole, date] of candidates) {
      if (+date.slice(0, 4) !== year) continue;
      const role = o.nominalYear !== year ? 'cross-year' : dateRole;
      check(role !== 'cross-year' || dateRole === 'substitute' || o.relocated && date === o.observed, `unreviewed cross-year nominal date for ${o.rule.key}`);
      rows.push({ date, dateRole, ...labels(rs, o.rule, role, o.nominalYear) });
    }
    if (!rows.length) continue;
    const spec = o.rule.date;
    const designation = o.bridge ? 'bridge' : spec.kind === 'one-off' ? 'one-off' : 'recurring';
    const traditional = spec.kind !== 'bridge' && chainIncludes(spec, s => s.kind === 'traditional');
    const claim = {
      schema: CLAIM_SCHEMA, engineVersion: ENGINE_VERSION, ruleSetId: rs.id, ruleSetVersion: rs.version, rulesSha256,
      country: rs.country, path: rs.path, basis: rs.basis, legalScope: rs.legalScope, civilYear: year,
      ruleKey: o.rule.key, nominalYear: o.nominalYear, nominalDate: o.nominal, observedDate: o.observed,
      designation, ...(o.relocated && o.observed ? { relocated: true } : {}), dayPart: o.rule.dayPart ?? { kind: 'full' }, effective: o.rule.effective ?? null, exception: o.exception,
      dateAlgorithm: traditional ? TRADITIONAL_ALGORITHM : 'gregorian-arithmetic',
      dateCertainty: !traditional ? 'deterministic'
        : chainIncludes(spec, s => s.calendar === 'islamic') ? 'calculated-may-differ-from-announcement'
        : chainIncludes(spec, s => ['equinox', 'solstice', 'chinese-solar-term'].includes(s.calendar)) ? 'astronomical-prediction-pending-announcement'
        : 'calendrical-calculation',
      rows, verification: 'rule-predicted'
    };
    // claimId binds the whole versioned content; occurrenceKey is the stable
    // fingerprint of the same occurrence across rule edits and versions.
    claims.push({ ...claim, claimId: 'sc1-' + digest(claim),
      // Bridge days have no rule date of their own, so their date is their identity.
      occurrenceKey: 'so1-' + digest({ ruleSetId: rs.id, path: rs.path, basis: rs.basis, ruleKey: o.rule.key, nominalYear: o.nominalYear, designation,
        bridgeDate: designation === 'bridge' ? o.nominal : null }) });
  }
  check(new Set(claims.map(c => c.occurrenceKey)).size === claims.length, 'duplicate occurrence key');
  return claims;
}

// ---- Comparison against reviewed evidence -------------------------------------
const engineRoleOf = e => e.engineRole ?? (['nominal', 'substitute'].includes(e.role) ? e.role : null);
// The reviewed legal role, reduced to the claim vocabulary. 'additional',
// 'announced' and other designations carry no nominal/substitute meaning.
export const legalRoleClass = role => role === 'nominal' ? 'nominal' : ['substitute', 'observed'].includes(role) ? 'substitute' : null;

export function compareClaims(rs, claims, scope, publication = null) {
  check(scope.path === rs.path && scope.basis === rs.basis && rs.scopeRefs.includes('official-evidence:' + scope.id), 'scope not bound to rule set');
  const rows = claims.flatMap(c => c.rows.map(r => ({ ...r, claimId: c.claimId, dayPart: c.dayPart, designation: c.designation })));
  check(claims.every(c => c.civilYear === scope.year) && rows.every(r => +r.date.slice(0, 4) === scope.year), 'claims outside scope year');
  const compared = rows.filter(r => r.dayPart.kind === 'full'), exceptions = rows.filter(r => r.dayPart.kind !== 'full');
  const allNames = r => [...Object.values(r.names), ...r.aliases.map(a => a.text)];
  const { edges, reverse } = reciprocalEdges(compared.map(r => ({ date: r.date, names: allNames(r) })), scope.events);
  const published = publication?.scopes?.find(s => s.id === scope.id) ?? null;
  const matched = [], missing = [], extra = [], ambiguous = [], keyConflicts = [], roleConflicts = [], publishedConflicts = [];
  compared.forEach((row, i) => {
    const es = edges[i], brief = { key: row.key, date: row.date, name: row.names.en, dateRole: row.dateRole, claimId: row.claimId };
    if (!es.length) { extra.push({ ...brief, sameDateEvidenceKeys: scope.events.filter(e => e.date === row.date).map(e => e.key) }); return; }
    if (es.length !== 1 || reverse[es[0]].length !== 1) { ambiguous.push({ ...brief, evidenceKeys: es.map(j => scope.events[j].key) }); return; }
    const e = scope.events[es[0]];
    if (row.key !== e.key) keyConflicts.push({ ...brief, evidenceKey: e.key });
    // A claim role agrees when it equals the engine encoding or the reviewed
    // legal role; it conflicts only when neither is satisfied.
    const role = engineRoleOf(e), legal = legalRoleClass(e.role);
    if ((role || legal) && role !== row.dateRole && legal !== row.dateRole) roleConflicts.push({ ...brief, evidenceKey: e.key, evidenceRole: role, legalRole: legal });
    const p = published?.events?.filter(x => x.key === e.key) ?? [];
    check(p.length <= 1, 'duplicate published evidence key');
    if (p[0] && p[0].date !== e.date) publishedConflicts.push({ ...brief, evidenceKey: e.key, publishedDate: p[0].date });
    matched.push({ ...brief, evidenceKey: e.key, reviewedName: e.name, reviewedRole: e.role, engineRoleDiffers: !!role && role !== row.dateRole,
      publishedIdentity: p[0] ? { officialId: p[0].officialId, eventId: p[0].before?.id ?? null, icsUid: p[0].before ? officialUid(p[0]) : null } : null });
  });
  scope.events.forEach((e, i) => { if (!reverse[i].length) missing.push({ evidenceKey: e.key, date: e.date, name: e.name, role: e.role }); });
  // Declared discrepancies are removed from the blocking lists only when they
  // match an observed finding exactly; a declaration that matches nothing is
  // stale and fails acceptance.
  const scopeRef = 'official-evidence:' + scope.id, declarations = (rs.discrepancies ?? []).filter(d => d.scopeRef === scopeRef);
  const findingKey = { missing: f => f.evidenceKey, extra: f => f.key, keyConflicts: f => f.key, roleConflicts: f => f.key };
  const lists = { missing, extra, keyConflicts, roleConflicts }, declared = [], staleDeclarations = [];
  for (const d of declarations) {
    const list = lists[d.finding], index = list.findIndex(f => findingKey[d.finding](f) === d.key && f.date === d.date && f.name === d.name);
    if (index < 0) { staleDeclarations.push(d); continue; }
    declared.push({ ...d, observed: list.splice(index, 1)[0] });
  }
  const counts = { claims: claims.length, rows: rows.length, comparedRows: compared.length, reviewedRows: scope.events.length, matched: matched.length,
    missing: missing.length, extra: extra.length, ambiguous: ambiguous.length, keyConflicts: keyConflicts.length, roleConflicts: roleConflicts.length,
    publishedConflicts: publishedConflicts.length, exceptions: exceptions.length, publishedIdentities: matched.filter(m => m.publishedIdentity).length,
    declaredDiscrepancies: declared.length, staleDeclarations: staleDeclarations.length };
  const blocking = missing.length + extra.length + ambiguous.length + keyConflicts.length + roleConflicts.length + publishedConflicts.length + staleDeclarations.length;
  return {
    schema: ACCEPTANCE_SCHEMA, ruleSetId: rs.id, ruleSetVersion: rs.version, rulesSha256: rs.review.rulesSha256, engineVersion: ENGINE_VERSION,
    scopeRef, path: scope.path, year: scope.year, basis: scope.basis, comparisonPolicy: scope.comparisonPolicy, disposition: 'diagnostic-only',
    comparison: 'reciprocal unique date+name/alias match, then evidence-key, engine-role and published-date agreement; no identity allocation, legal determination or publication',
    // Fully accepted only without any finding; declared discrepancies leave the
    // scope open for review, never silently accepted.
    accepted: blocking === 0 && declared.length === 0, acceptedWithDeclaredDiscrepancies: blocking === 0 && declared.length > 0,
    counts, matched, missing, extra, ambiguous, keyConflicts, roleConflicts, publishedConflicts, declared, staleDeclarations,
    exceptions: exceptions.map(r => ({ key: r.key, date: r.date, dayPart: r.dayPart, claimId: r.claimId }))
  };
}
export { nameKey };

/** Evaluate every reviewed rule set against each bound evidence scope. */
export function acceptRuleRegistry(config, evidence, publication) {
  validateRuleRegistry(config, evidence);
  const reports = [];
  for (const rs of config.ruleSets) for (const ref of rs.scopeRefs) {
    const scope = evidence.scopes.find(s => 'official-evidence:' + s.id === ref);
    reports.push(compareClaims(rs, evaluateRuleSet(rs, scope.year), scope, publication));
  }
  const total = k => reports.reduce((n, r) => n + r.counts[k], 0);
  return {
    schema: 'holiday-intelligence-rule-registry-acceptance-v1', engineVersion: ENGINE_VERSION, traditionalAlgorithm: TRADITIONAL_ALGORITHM,
    disposition: 'diagnostic-only', ruleSets: config.ruleSets.length, scopes: reports.length,
    // Any open declaration keeps the registry unaccepted: a declared
    // discrepancy is a review item, never a pass.
    accepted: reports.every(r => r.accepted),
    acceptedScopes: reports.filter(r => r.accepted).length,
    scopesWithDeclaredDiscrepancies: reports.filter(r => r.acceptedWithDeclaredDiscrepancies).length,
    reviewedScopes: reports.filter(r => r.comparisonPolicy === 'reviewed').length, diagnosticScopes: reports.filter(r => r.comparisonPolicy === 'diagnostic').length,
    totals: Object.fromEntries(['claims', 'reviewedRows', 'matched', 'missing', 'extra', 'ambiguous', 'keyConflicts', 'roleConflicts', 'publishedConflicts', 'exceptions', 'publishedIdentities', 'declaredDiscrepancies', 'staleDeclarations'].map(k => [k, total(k)])),
    declaredDiscrepancies: reports.flatMap(r => r.declared.map(d => ({ scopeRef: r.scopeRef, finding: d.finding, key: d.key, date: d.date, reason: d.reason }))),
    reports
  };
}
