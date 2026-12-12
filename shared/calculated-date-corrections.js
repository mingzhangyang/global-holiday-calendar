// H2.4: correct the public-facing dates of existing calculated observances
// after the raw v3 identity and official-scope checks. Never change a UID,
// legal/public scope, source record, or regional ledger. Values are civil-date
// predictions, not official holiday declarations.
import corrections from '../dataset/config/calculated-date-corrections.json' with { type: 'json' };

const calculatedSources = new Set(['solar-term-calculation', 'japanese-calendar',
  'astronomical-calculation', 'indian-calendar', 'celtic-calendar', 'nordic-calendar']);

export const calculatedDateCorrections = corrections;

export function applyCalculatedDateCorrections(rows, country, year) {
  const expected = new Map((corrections.shards[`${country}/${year}`] ?? [])
    .map(([id, source, before, after]) => [id, { source, before, after }]));
  let moved = false;
  const updated = rows.map(row => {
    if (row.scope !== 'extended' || row.global !== true || !calculatedSources.has(row.source)) return row;
    const target = expected.get(row.id);
    // The exact original identity and date are required. A later dataset
    // revision must be reviewed before it can reuse this correction.
    const date = target && row.identity?.status === 'adopted' && row.global === true &&
      row.source === target.source && row.date === target.before ? target.after : row.date;
    moved ||= date !== row.date;
    return { ...row, date, verification: 'rule-predicted' };
  });
  return moved ? updated.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)) : updated;
}
