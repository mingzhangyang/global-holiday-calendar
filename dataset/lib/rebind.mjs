// After a date-holidays update, bind the reviewed official calendars to the new
// engine rows. Official dates never change here, and neither does what a
// subscriber has: an event whose engine row has another UID or name keeps the
// published one as `retainedUid` or `retainedName`. A row that no reviewed decision explains stops the update.
import { officialUid } from '../../shared/official-publication.js';
import { digest, compareScope, engineScopeRows, publishedScopeRows } from './official-evidence.mjs';

export function rebindOfficial(evidence, corrections, publication, shardFor) {
  const changes = [], problems = [], decisions = [];
  const scopes = publication.scopes.map(plan => {
    const scope = evidence.scopes.find(s => s.id === plan.id), shard = shardFor(plan.country, plan.year);
    const old = corrections.decisions.filter(d => d.scopeId === plan.id);
    const engine = engineScopeRows(shard.evidence, scope), found = compareScope(scope, publishedScopeRows(shard, scope));
    if (found.ambiguous.length) problems.push(`${plan.id}: ambiguous ${found.ambiguous.map(a => a.event.key)}`);
    const rows = new Map(found.matched.map(m => [m.event.key, m.row]));
    const events = plan.events.map(entry => {
      const { before: was, retainedUid, retainedName, newIdentity, correctionId, ...rest } = entry;
      const row = rows.get(entry.key) ?? null, uid = officialUid(entry), name = retainedName ?? was?.name ?? entry.name;
      if (!row && !newIdentity) { problems.push(`${plan.id}: ${entry.key} ${entry.date} lost its engine row`); return entry; }
      if (!row) { decisions.push(old.find(d => d.id === correctionId)); return entry; }
      const next = { ...rest, before: { id: row.id, date: row.date, name: row.name, role: row.role, icsUid: row.icsUid }, correctionId: null,
        ...(row.icsUid === uid ? {} : { retainedUid: uid }), ...(row.name === name ? {} : { retainedName: name }) };
      if (row.id !== was?.id) changes.push(`${plan.id}: ${entry.key} bound to another engine row${next.retainedUid ? ', UID kept' : ''}`);
      return next;
    });
    const exclusions = found.extra.flatMap(row => {
      const same = d => d.action === 'exclude-from-scope' && d.before.date === row.date && d.before.name === row.name && d.before.role === row.role;
      const decision = old.find(same), source = engine.find(r => r.date === row.date && r.name === row.name && r.role === row.role);
      if (!decision || !source) { problems.push(`${plan.id}: ${row.date} ${row.name} is new and not explained by a decision`); return []; }
      const { id, date, name, sourceKey, providerType, role, path } = source;
      decisions.push({ ...decision, before: { id, date, name, sourceKey, providerType, role, path } });
      return [{ before: row, correctionId: decision.id, reason: decision.reason }];
    });
    for (const x of plan.exclusions) if (!exclusions.some(n => n.correctionId === x.correctionId)) changes.push(`${plan.id}: the engine no longer lists ${x.before.date} ${x.before.name}`);
    return { ...plan, events, exclusions };
  });
  // Keep the reviewed order, so the diff shows only what changed.
  const order = new Map(corrections.decisions.map((d, i) => [d.id, i]));
  decisions.sort((a, b) => order.get(a.id) - order.get(b.id));
  return { changes, problems, scopes, decisions };
}

/** New registries with their digests bound to each other and to the build's evidence. */
export function bindRegistries({ evidence, corrections, publication }, { scopes, decisions }, engineVersion, evidenceSha256) {
  const nextCorrections = { ...corrections, evidenceVersion: evidence.version, engineVersion, officialEvidenceSha256: digest(evidence), evidenceSha256, decisions };
  return { corrections: nextCorrections, publication: { ...publication, revision: evidence.version, officialEvidenceSha256: digest(evidence),
    correctionsSha256: digest(nextCorrections), evidenceSha256, scopes } };
}
