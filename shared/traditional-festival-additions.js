// H2.4: fill important cultural-calendar gaps, without claiming national
// statutory entitlement or extrapolating the published dates to other years.
import additions from '../dataset/config/traditional-festival-additions.json' with { type: 'json' };

export const traditionalFestivalAdditions = additions;

export function applyTraditionalFestivalAdditions(rows, country, year) {
  const entries = additions.shards[`${country}/${year}`];
  if (!entries) return rows;
  const ids = new Set(rows.map(row => row.id));
  const uids = new Set(rows.map(row => row.icsUid));
  const festivals = rows.map(row => row.name);
  for (const row of entries) {
    const alias = row.sourceKey === 'diwali' ? /\b(?:diwali|deepavali|deepawali|divali)\b/i : /\bholi\b/i;
    if (ids.has(row.id) || uids.has(row.icsUid) || festivals.some(name => alias.test(name))) {
      throw new Error(`Traditional festival publication overlaps the source calendar: ${country}/${year}/${row.sourceKey}`);
    }
    ids.add(row.id); uids.add(row.icsUid);
  }
  return [...rows, ...entries.map(row => ({...row, identity: {...row.identity}, jurisdictions: [...row.jurisdictions], subdivisionCodes: [...row.subdivisionCodes]}))]
    .sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
