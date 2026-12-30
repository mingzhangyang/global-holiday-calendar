// Replace a calculated calendar with the official one, once the authority has
// published the same dates. Any difference stops here and needs a review.
import { generateCandidate } from '../intelligence/candidates.mjs';
import { patchJsonText } from '../intelligence/json-text.mjs';
import { ruleSetDigest } from '../intelligence/semantics.mjs';
import { officialUid } from '../../shared/official-publication.js';

const assert = (v, message) => { if (!v) throw new Error(message); };

/** Dates the official list and the calculated calendar do not share. */
export function compareDates(projection, dates) {
  assert(dates.length && new Set(dates).size === dates.length && dates.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d)), 'official dates must be unique YYYY-MM-DD values');
  assert(dates.every(d => d.startsWith(`${projection.year}-`)), `official dates must all fall in ${projection.year}`);
  const ours = projection.events.map(e => e.date);
  return { onlyOfficial: dates.filter(d => !ours.includes(d)).sort(),
    onlyCalculated: projection.events.filter(e => !dates.includes(e.date)).map(({ date, name }) => ({ date, name })) };
}

/**
 * New registry texts for a confirmed calendar. `texts` holds the current
 * evidence, corrections, publication, rules and state intake files; `source` is
 * the official document ({ id, authority, url, document }).
 */
export async function confirmProjection({ projections, id, dates, source, checkedOn, texts, loadContext }) {
  const projection = projections.scopes.find(s => s.id === id);
  assert(projection, `unknown calculated calendar ${id}`);
  const difference = compareDates(projection, dates);
  if (difference.onlyOfficial.length || difference.onlyCalculated.length) return { status: 'different', difference };

  const evidence = JSON.parse(texts.evidence), rules = JSON.parse(texts.rules), edits = [];
  const same = s => s.path === projection.path && s.basis === projection.basis;
  assert(!evidence.scopes.some(s => s.id === id || (same(s) && s.year === projection.year)), `${id} is already official`);
  const latest = evidence.scopes.filter(s => same(s) && s.comparisonPolicy === 'reviewed').sort((a, b) => a.year - b.year).at(-1);
  const rulesIndex = rules.ruleSets.findIndex(r => `${r.id}@${r.version}` === projection.ruleSet), ruleSet = rules.ruleSets[rulesIndex];
  assert(ruleSet, `rule set changed since ${id} was calculated`);

  // Standing law stays cited; last year's annual list gives way to this one.
  const sourceIds = [source.id, ...latest.sourceIds.filter(s => s !== source.id && !s.includes(String(latest.year)))];
  const { events, ...meta } = structuredClone(latest);
  assert(events.length, `empty earlier calendar ${latest.id}`);
  const scope = { ...meta, id, year: projection.year, scopeNote: ruleSet.legalScope, sourceIds, verification: 'official-confirmed',
    events: projection.events.map(e => ({ key: e.key, date: e.date, name: e.name, aliases: [...new Set([e.name, ...(e.before ? [e.before.name] : [])])], role: e.role })) };
  edits.push({ op: 'insert-item', path: ['scopes'], index: evidence.scopes.length, values: [scope] }); evidence.scopes.push(scope);
  const entry = { authority: source.authority, url: source.url, document: source.document, checkedOn };
  edits.push(evidence.sources[source.id] ? { op: 'replace', path: ['sources', source.id], value: entry } : { op: 'add-member', path: ['sources'], key: source.id, value: entry });
  evidence.sources[source.id] = entry;
  // A second official calendar for the same region and year needs the default the projections already used.
  const group = `${projection.path}/${projection.year}`, chosen = projections.defaultScopes[group];
  if (evidence.scopes.filter(s => s.path === projection.path && s.year === projection.year && s.comparisonPolicy === 'reviewed').length > 1 && !evidence.defaultScopes[group]) {
    assert(chosen, `no default calendar known for ${group}`);
    edits.push({ op: 'add-member', path: ['defaultScopes'], key: group, value: chosen }); evidence.defaultScopes[group] = chosen;
  }
  const version = `h2-confirm-${id}-${checkedOn}`;
  edits.push({ op: 'replace', path: ['version'], value: version }); evidence.version = version;

  const { manifest, files } = generateCandidate({ texts: { ...texts, evidence: patchJsonText(texts.evidence, edits, evidence) }, ctx: await loadContext(evidence),
    reason: `The official list decides which days belong to this calendar: ${source.authority}, ${source.document}. The original engine record and its UID stay.` });
  assert(manifest.status === 'ready', `cannot confirm ${id}: ${manifest.blocked.map(b => b.reason).join('; ')}`);
  // A subscriber must see the same events, now confirmed.
  const published = JSON.parse(files.publication).scopes.find(s => s.id === id);
  assert(published.events.length === projection.events.length && projection.events.every(e => officialUid(published.events.find(p => p.key === e.key)) === officialUid(e)), `confirming ${id} would change an event UID`);

  const set = (key, value) => { ruleSet[key] = value; ruleEdits.push({ op: 'replace', path: ['ruleSets', rulesIndex, key], value }); }, ruleEdits = [];
  set('scopeRefs', [...ruleSet.scopeRefs, `official-evidence:${id}`]);
  set('review', { checkedOn, rulesSha256: ruleSetDigest(ruleSet) });
  // The open review of this calendar is settled; its text stays in the Git history.
  const intake = JSON.parse(texts.intake), open = intake.intakes.filter(s => !(same(s) && s.year === projection.year));
  const settled = open.length < intake.intakes.length ? JSON.stringify({ ...intake, revision: version, intakes: open }, null, 2) + '\n' : texts.intake;
  return { status: 'confirmed', files: { ...files, rules: patchJsonText(texts.rules, ruleEdits, rules), intake: settled } };
}
