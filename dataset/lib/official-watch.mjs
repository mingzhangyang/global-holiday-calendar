// Which official calendars need a person: a year we will soon serve is not
// official yet, and its authority has published it (or usually has by now).
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GOVUK = { 'GB/ENG': 'england-and-wales', 'GB/WLS': 'england-and-wales', 'GB/SCT': 'scotland', 'GB/NIR': 'northern-ireland' };

/** This year, and the year subscriptions will reach within 14 months. */
export function neededYears(today) {
  const ahead = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  ahead.setUTCMonth(ahead.getUTCMonth() + 14);
  const years = [];
  for (let year = +today.slice(0, 4); year <= ahead.getUTCFullYear(); year++) years.push(year);
  return years;
}

export const pageText = html => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/[\u200b\u200c\u200d\ufeff]/g, '').replace(/\s+/g, ' ');

/** A date counts when the page gives its year or the weekday that only this year has. */
export function onPage(text, date) {
  const [year, month, day] = date.split('-').map(Number), name = MONTHS[month - 1], weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const m = `(?:${name}|${name.slice(0, 3)}\\.?)`, d = `0?${day}(?:st|nd|rd|th)?`;
  return new RegExp(`\\b(?:(?:${d} ${m}|${m} ${d}),? ${year}|${weekday},? (?:${d} ${m}|${m} ${d}))\\b`, 'i').test(text);
}

/** Dated lists from the two machine-readable sources, by calendar path. */
export function readList(read, body, path) {
  const dates = read === 'cao' ? [...body.matchAll(/^(\d{4})\/(\d{1,2})\/(\d{1,2}),/gm)].map(([, y, m, d]) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
    : JSON.parse(body)[GOVUK[path]]?.events?.map(event => event.date);
  if (!dates?.length) throw new Error(`no list for ${path}`);
  return dates;
}

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const minus = (a, b) => a.filter(v => !b.includes(v));

/** @param bodies Map of source ID to the fetched text; absent when it could not be read. */
export function officialFindings({ sources, evidence, projections, today, bodies }) {
  const findings = [], years = neededYears(today), month = +today.slice(5, 7), [thisYear] = years;
  const datesOf = scope => scope && [...new Set(scope.events.map(event => event.date))].sort();
  for (const source of sources) {
    const body = bodies.get(source.id);
    let lists = null;
    try { if (body !== undefined && ['govuk', 'cao'].includes(source.read)) lists = new Map(source.calendars.map(key => [key, readList(source.read, body, key.split('|')[0])])); }
    catch { /* A changed format is handled like a page that cannot be read. */ }
    const text = body !== undefined && source.read === 'page' ? pageText(body) : null;
    for (const key of source.calendars) {
      const [path, basis] = key.split('|'), pick = (scopes, year) => scopes.find(s => s.path === path && s.basis === basis && s.year === year);
      const reviewed = evidence.scopes.filter(s => s.comparisonPolicy === 'reviewed'), report = (year, text, scope) => findings.push({ id: scope?.id ?? `${key}|${year}`, name: source.name, path, basis, year, url: source.url, text });
      if (lists) for (const scope of reviewed.filter(s => s.path === path && s.basis === basis && s.year >= thisYear)) {
        const ours = datesOf(scope), theirs = [...new Set(lists.get(key).filter(d => +d.slice(0, 4) === scope.year))].sort();
        if (!same(ours, theirs)) report(scope.year, `the official list changed. New: ${minus(theirs, ours).join(', ') || 'none'}. Removed: ${minus(ours, theirs).join(', ') || 'none'}.`);
      }
      for (const year of years) {
        if (pick(reviewed, year)) continue;
        const scope = pick(projections.scopes, year), ours = datesOf(scope);
        if (lists) {
          const theirs = [...new Set(lists.get(key).filter(d => +d.slice(0, 4) === year))].sort();
          if (!theirs.length) continue;
          report(year, !ours ? `published, ${theirs.length} dates.` : same(ours, theirs) ? 'published, and all calculated dates agree.' : `published, but differs from the calculated dates. Only official: ${minus(theirs, ours).join(', ') || 'none'}. Only calculated: ${minus(ours, theirs).join(', ') || 'none'}.`, scope);
        } else if (text !== null) {
          if (!new RegExp(source.near ? `${source.near}[^.]{0,80}\\b${year}\\b` : `\\b${year}\\b`, 'i').test(text)) continue;
          const missing = ours?.filter(date => !onPage(text, date));
          report(year, !ours ? 'the page now mentions this year.' : `the page now mentions this year and shows ${ours.length - missing.length} of our ${ours.length} calculated dates${missing.length ? ` (not found: ${missing.join(', ')})` : ''}.`, scope);
        } else if (year === thisYear + 1 && month >= source.month) report(year, 'usually published by now. This site is not read automatically: please open it.', scope);
      }
    }
  }
  return findings;
}

/** The command that turns a calculated calendar into an official one. */
export function confirmCommand(finding, projections) {
  const scope = projections.scopes.find(s => s.id === finding.id);
  return scope ? `node dataset/confirm.mjs ${scope.id} --dates ${scope.events.map(e => e.date).join(',')} --source-id ${finding.path.toLowerCase().replace('/', '-')}-${finding.year} --authority "..." --url ${finding.url} --document "..." --write` : null;
}
