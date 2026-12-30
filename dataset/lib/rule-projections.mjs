// Calendars calculated from reviewed holiday rules, for years whose official
// dates are not reviewed yet. Kept apart from the official evidence: they never
// count as evidence, and an official scope for the same path, year and basis
// always replaces them.
import { digest, compareScope, publishedScopeRows } from './official-evidence.mjs';
import { evaluateRuleSet } from '../intelligence/semantics.mjs';
import { samePublication, activeProjections } from '../../shared/official-publication.js';
import { PROJECTED_VERIFICATION } from '../../shared/official-status.js';

export const PROJECTION_SCHEMA = 'global-holiday-rule-projections-v1';
/** The rule sets that may be served ahead of the authority, and through which year.
 * `lawChanges` cites reviewed laws newer than the last official calendar. */
export const PROJECTED = { through: 2028, ruleSets: ['au-nsw-statutory', 'us-ca-state-employee', 'us-md-state-employee', 'us-nh-state-employee', 'us-nh-statutory'],
  lawChanges: { 'us-ca-state-employee': ['ca-sb1394-text'] } };

const assert = (v, message) => { if (!v) throw new Error(message); };
const hash = (prefix, parts) => `${prefix}-${digest(parts)}`;
const note = scope => `Dates calculated from the holiday rules and earlier official calendars. They await official confirmation and may change. ${scope}`;

/** One calculated calendar: rule days bound to assigned UIDs exactly as an official list would be.
 * `diagnostic` is the reviewed but unpublished calendar of the same path, year and basis, if one is on record. */
export function projectScope(ruleSet, year, official, shard, { diagnostic = null, lawSources = [] } = {}) {
  const latest = official.at(-1), employee = ruleSet.basis === 'regional-state-employee';
  const id = latest.id.replace(String(latest.year), String(year));
  assert(id !== latest.id, `projection id has no year: ${latest.id}`);
  const events = evaluateRuleSet(ruleSet, year).filter(claim => claim.dayPart.kind === 'full').flatMap(claim => {
    assert(claim.dateCertainty === 'deterministic', `date depends on an announcement: ${id}/${claim.ruleKey}`);
    const rule = ruleSet.rules.find(r => r.key === claim.ruleKey), added = (rule.observance ?? ruleSet.observance).keepNominal === true;
    return claim.rows.map(row => {
      const nominal = row.dateRole === 'nominal';
      const past = official.flatMap(s => s.events).filter(e => e.key === row.key);
      const same = past.findLast(e => (e.role === 'nominal') === nominal);
      // The holiday's own names, plus the engine's spellings accepted in reviewed years.
      const names = [...past, ...official.flatMap(s => s.events).filter(e => e.key === rule.key)].flatMap(e => [e.name, ...e.aliases]);
      const base = [...new Set([row.names.en, ...row.aliases.map(a => a.text), rule.names.en, ...names])];
      return { key: row.key, date: row.date, name: same?.name ?? row.names.en,
        role: same?.role ?? (nominal ? 'nominal' : added ? 'additional' : employee ? 'observed' : 'substitute'),
        aliases: [...new Set(base.flatMap(name => nominal ? [name] : [name, `${name} (substitute day)`]))] };
    });
  }).sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  assert(events.length && new Set(events.map(e => e.key)).size === events.length, `invalid projection: ${id}`);
  // The rules may predate a law that a reviewer has already read.
  const days = list => list.map(e => `${e.key} ${e.date}`).sort().join(', ');
  assert(!diagnostic || days(diagnostic.events) === days(events), `calculated dates of ${id} contradict the reviewed record ${diagnostic?.id}`);
  const scope = { id, country: ruleSet.country, year, path: ruleSet.path, basis: ruleSet.basis, events };
  const found = compareScope(scope, publishedScopeRows(shard, scope));
  assert(!found.ambiguous.length, `ambiguous projection needs a review: ${id}/${found.ambiguous.map(e => e.event.key)}`);
  const officialId = key => hash('of1', [scope.country, scope.path, scope.basis, year, key]);
  const seen = new Map();
  return { id, country: scope.country, year, path: scope.path, basis: scope.basis, verification: PROJECTED_VERIFICATION,
    ruleSet: `${ruleSet.id}@${ruleSet.version}`, scopeNote: note(ruleSet.legalScope), sourceIds: [...latest.sourceIds, ...lawSources],
    ...(latest.namePolicy ? { namePolicy: latest.namePolicy } : {}), countryInventory: 'exclude',
    events: events.map(({ key, date, name, role }) => {
      const before = found.matched.find(m => m.event.key === key)?.row ?? null;
      // The same allocation an official addition would receive, so confirmation keeps the UID.
      return { key, officialId: officialId(key), name, date, role, before, correctionId: null, ...(before ? {} : { newIdentity: {
        id: 'ev1-' + officialId(key).slice(4), holidayKey: hash('hk1', ['official', scope.country, scope.path, scope.basis, key]),
        occurrenceId: hash('oc1', ['official', scope.country, scope.path, scope.basis, year, key]),
        role: ['substitute', 'observed'].includes(role) ? 'substitute' : 'nominal', slot: 1 } }) };
    }),
    exclusions: found.extra.map(before => {
      const day = before.date.slice(5), n = (seen.get(day) ?? 0) + 1; seen.set(day, n);
      return { correctionId: `${id}-exclude-${day}${n > 1 ? `-${n}` : ''}`, before,
        reason: `Not a day off under the reviewed rules for this calendar (${ruleSet.id}). The original record and UID stay.` };
    }) };
}

/** Everything in rule-projections.json. `intake` is the state review registry;
 * `shardFor(country, year)` returns a generated dataset shard. */
export async function buildProjections({ evidence, rules, intake }, shardFor, { through, ruleSets, lawChanges = {} } = PROJECTED) {
  const scopes = [];
  for (const id of [...ruleSets].sort()) {
    const ruleSet = rules.ruleSets.find(r => r.id === id);
    assert(ruleSet, `unknown rule set ${id}`);
    const official = evidence.scopes.filter(s => s.comparisonPolicy === 'reviewed' && s.path === ruleSet.path && s.basis === ruleSet.basis)
      .sort((a, b) => a.year - b.year);
    assert(official.length, `no reviewed year to project from: ${id}`);
    for (let year = official.at(-1).year + 1; year <= through; year++) {
      const diagnostic = intake.intakes.find(s => s.path === ruleSet.path && s.basis === ruleSet.basis && s.year === year && s.status === 'diagnostic-only');
      scopes.push(projectScope(ruleSet, year, official, await shardFor(ruleSet.country, year), { diagnostic, lawSources: lawChanges[id] }));
    }
  }
  // A path with two calendars keeps the default its latest reviewed year uses.
  const defaultScopes = {}, group = s => `${s.path}/${s.year}`;
  for (const key of new Set(scopes.map(group))) {
    const members = [...scopes, ...evidence.scopes.filter(s => s.comparisonPolicy === 'reviewed')].filter(s => group(s) === key);
    if (members.length < 2 || evidence.defaultScopes?.[key]) continue;
    const path = members[0].path, last = Object.keys(evidence.defaultScopes ?? {}).filter(k => k.startsWith(path + '/')).sort().at(-1);
    const basis = evidence.scopes.find(s => s.id === evidence.defaultScopes?.[last])?.basis, chosen = members.find(s => s.basis === basis);
    assert(chosen, `no default calendar known for ${key}`);
    defaultScopes[key] = chosen.id;
  }
  const sources = Object.fromEntries([...new Set(scopes.flatMap(s => s.sourceIds))].sort().map(id => {
    const { authority, url, document } = evidence.sources[id] ?? intake.sources[id]; return [id, { authority, url, document }];
  }));
  return { schema: PROJECTION_SCHEMA, generatedBy: 'node dataset/project.mjs', sources, defaultScopes, scopes };
}

/** The committed file must be exactly what the rules, evidence and engine data give today. */
export async function verifyProjections(committed, inputs, shardFor) {
  const { evidence } = inputs, expected = await buildProjections(inputs, shardFor);
  // Once a year is official its projection is inactive; it may stay until the next regeneration.
  assert(committed.schema === PROJECTION_SCHEMA && samePublication(activeProjections(evidence, committed), activeProjections(evidence, expected)),
    'calculated calendars are out of date: run node dataset/project.mjs');
  return activeProjections(evidence, committed);
}
