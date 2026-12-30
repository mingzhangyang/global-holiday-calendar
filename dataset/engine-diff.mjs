// What a date-holidays update does to subscribers, and the two things it must
// never do: change an official calendar, or give an event's UID to another holiday.
//
//   node dataset/engine-diff.mjs <old public/data> <new public/data> [--out report.json]
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { plainName } from './lib/engine-adapter.mjs';

const nameKey = name => plainName(name).toLowerCase();

/** Compare two generated shards of one country and year. */
export function compareShards(before, after) {
  const where = `${before.country}/${before.year}`, violations = [], changes = [];
  const scopes = shard => new Map((shard.officialPublication?.scopes ?? []).filter(s => !s.projected).map(s => [s.id, s.publicRows]));
  const now = scopes(after);
  for (const [id, rows] of scopes(before)) {
    const list = r => r.map(h => [h.date, h.icsUid, nameKey(h.name)].join(' | ')).sort(), next = now.get(id);
    if (!next) { violations.push(`${id}: no longer official`); continue; }
    const a = list(rows), b = list(next);
    for (const line of a.filter(x => !b.includes(x))) violations.push(`${id}: lost ${line}`);
    for (const line of b.filter(x => !a.includes(x))) violations.push(`${id}: gained ${line}`);
  }
  const rows = shard => new Map(shard.holidays.map(h => [h.icsUid, h])), a = rows(before), b = rows(after);
  const names = shard => { const out = new Map(); for (const r of [...shard.holidays, ...(shard.regionalLedger?.records ?? []), ...(shard.officialPublication?.scopes ?? []).flatMap(s => s.publicRows)]) out.set(r.icsUid, (out.get(r.icsUid) ?? new Set()).add(nameKey(r.name))); return out; };
  const old = names(before), renamed = [];
  for (const [uid, next] of names(after)) if (old.has(uid) && ![...next].some(n => old.get(uid).has(n))) renamed.push([uid, [...old.get(uid)], [...next]]);
  for (const [uid, h] of a) { const n = b.get(uid); if (!n) changes.push({ kind: 'removed', date: h.date, name: h.name, scope: h.scope }); else if (n.date !== h.date) changes.push({ kind: 'moved', date: h.date, to: n.date, name: h.name, scope: h.scope }); else if (n.scope !== h.scope) changes.push({ kind: `now ${n.scope}`, date: h.date, name: h.name, scope: h.scope }); }
  for (const [uid, h] of b) if (!a.has(uid)) changes.push({ kind: 'added', date: h.date, name: h.name, scope: h.scope });
  return { where, violations, renamed, changes, kept: [...a.keys()].filter(uid => b.has(uid)).length, rows: a.size };
}

async function main() {
  const { values, positionals: [from, to] } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
  if (!from || !to) throw new Error('Usage: node dataset/engine-diff.mjs <old public/data> <new public/data> [--out report.json]');
  const read = async (...path) => JSON.parse(await readFile(join(...path), 'utf8'));
  const [old, now] = await Promise.all([read(from, 'manifest.json'), read(to, 'manifest.json')]);
  const report = { from: old.sourceVersion, to: now.sourceVersion, countries: [old.countryCount, now.countryCount], rows: 0, kept: 0, violations: [], renamed: [], changes: {} };
  for (const country of (await readdir(join(from, 'holidays'))).sort()) for (const file of (await readdir(join(from, 'holidays', country))).sort()) {
    const next = await read(to, 'holidays', country, file).catch(() => null);
    if (!next) { report.violations.push(`${country}/${file}: no longer generated`); continue; }
    const { where, violations, renamed, changes, kept, rows } = compareShards(await read(from, 'holidays', country, file), next);
    report.rows += rows; report.kept += kept; report.violations.push(...violations); report.renamed.push(...renamed);
    if (changes.length) report.changes[where] = changes;
  }
  if (values.out) await writeFile(values.out, JSON.stringify(report, null, 1) + '\n');
  const all = Object.values(report.changes).flat(), count = kind => all.filter(c => c.kind === kind).length;
  console.log(`date-holidays ${report.from} -> ${report.to}: ${report.countries.join(' -> ')} countries. Of ${report.rows} published events ${report.kept} keep their UID, ${count('removed')} are removed, ${count('moved')} move to another date; ${count('added')} are added in existing countries.`);
  console.log(`UIDs with another name than before: ${report.renamed.length}. Official calendars: ${report.violations.length ? 'CHANGED' : 'unchanged'}.`);
  for (const line of report.violations) console.error(`  ${line}`);
  if (report.violations.length) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
