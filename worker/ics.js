// GET /api/holidays.ics?country=CN&scope=public&years=2
//
// A subscribable calendar feed. Calendar clients poll this URL, so holidays
// keep showing up in someone's calendar long after they last opened the site.

import { getCountryHolidayData, CORS_HEADERS, parseYearParam, MAX_YEAR } from './holidays.js';
import { guardReadRequest } from './http.js';
import { getCountryName, parseCountryParams } from './countries.js';
import { normalizeScopeParam } from '../shared/holiday-taxonomy.js';
import { parsePublicJurisdictionSelection, selectHolidayRows } from '../shared/holiday-jurisdictions.js';
import { parseCalendarBasis } from '../shared/calendar-basis.js';
import { compactDate, escapeIcsText, nextDayCompact, serializeIcsLines } from '../shared/ics-format.js';
import { subscriptionUid } from '../shared/public-identity.js';
import { isTentative, officialIcsFields, PROJECTED_VERIFICATION } from '../shared/official-status.js';

const MAX_YEARS = 3;
const DEFAULT_YEARS = 2;

export async function handleIcsFeed(request, env) {
  const guarded = guardReadRequest(request);
  if (guarded) return guarded;

  const url = new URL(request.url);
  const countryCodes = parseCountryParams(url.searchParams, { max: 5 });

  if (countryCodes.length === 0) {
    return feedError('Invalid country selection. Example: /api/holidays.ics?country=CN');
  }

  const scope = normalizeScopeParam(url.searchParams.get('scope'));
  const { jurisdiction, error: jurisdictionError, status: jurisdictionStatus } = parsePublicJurisdictionSelection(url.searchParams, countryCodes);
  if (jurisdictionError) return feedError(jurisdictionError, jurisdictionStatus);
  const { basis: calendarBasis, error: basisError } = parseCalendarBasis(url.searchParams, jurisdiction, scope);
  if (basisError) return feedError(basisError, 400);
  const startYear = parseYearParam(url.searchParams);
  const counts = url.searchParams.getAll('years');
  const rawCount = counts[0] ?? String(DEFAULT_YEARS);
  const yearCount = Number(rawCount);
  if (startYear === null || counts.length > 1 || rawCount.length !== 1 || !/^\d$/.test(rawCount) ||
      yearCount < 1 || yearCount > MAX_YEARS || startYear + yearCount - 1 > MAX_YEAR) {
    return feedError('Invalid subscription year or range.');
  }
  const years = Array.from({ length: yearCount }, (_, offset) => startYear + offset);

  const collected = await Promise.all(years.flatMap(year => countryCodes.map(async code => {
    try {
      return await getCountryHolidayData(year, code, env, { jurisdiction, scope, calendarBasis });
    } catch (error) {
      console.warn(`ICS feed skipped ${code} ${year}:`, error.message);
      return { holidays: [], quality: { status: 'unavailable' } };
    }
  })));
  if (jurisdiction && collected.every(result => result.jurisdictionInventory && !result.jurisdictionInventory.includes(jurisdiction))) {
    return feedError('Unknown jurisdiction for the requested country');
  }
  // Multi-authority public subscriptions must identify their authority. An
  // unqualified rolling URL must not silently switch to another default.
  if (jurisdiction && scope==='public' && !calendarBasis && collected.some(result=>result.quality.officialScopes?.length>1)) {
    return feedError('Choose an explicit calendar basis for this subscription.',400);
  }
  // An official regional calendar is published year by year, so on 1 January
  // the later rolling year usually has none yet. Serve the published years and
  // say where they end. Only trailing years that load, verify and hold no
  // calendar are left out: a failed year or a gap still fails below.
  let covered = collected.length;
  if (jurisdiction && scope === 'public' && collected[0].quality.officialScope) {
    while (covered > 1 && collected[covered - 1].unpublished) covered--;
  }
  const pendingYear = covered < collected.length ? years[covered] : null;
  collected.length = covered;
  // Never send a successful but truncated subscription snapshot: a calendar
  // client may remove previously imported events that disappear from the feed.
  if (collected.some(result => result.quality.status !== 'complete' || (calendarBasis &&
      (result.quality.officialScope?.basis !== calendarBasis || !result.holidays.length ||
       result.holidays.some(row => row.officialEvidence?.basis !== calendarBasis || row.officialEvidence?.status !== row.verification))))) {
    return new Response('Holiday data is incomplete. Please retry later.', {
      status: 503,
      headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store', 'Retry-After': '3600' }
    });
  }
  if (jurisdiction && collected.some(result => !result.jurisdictionInventory.includes(jurisdiction))) {
    if (collected.some(result => result.jurisdictionInventory.includes(jurisdiction))) {
      return new Response('Jurisdiction inventory is inconsistent across years.', {
        status: 503,
        headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }
    return feedError('Unknown jurisdiction for the requested country');
  }
  const holidays = collected.flatMap(result => jurisdiction ? result.holidays : selectHolidayRows(result.holidays, scope))
    .sort((a, b) => a.date.localeCompare(b.date));

  const calendarName = `${countryCodes.map(getCountryName).join(', ')}${jurisdiction ? ` (${jurisdiction}, ${calendarBasis || 'rule-predicted'})` : ''} holidays`;
  const body = buildCalendar(holidays, calendarName, pendingYear);
  const filename = `holidays-${(jurisdiction || countryCodes.join('-')).replaceAll('/', '-').toLowerCase()}${calendarBasis ? `-${calendarBasis}` : ''}.ics`;

  return new Response(body, {
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Cache-Control': 'public, max-age=86400'
    }
  });
}

function feedError(message, status = 400) {
  return new Response(message, { status, headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** What a subscriber should know about the years in this feed, if anything. */
function coverageNote(holidays, pendingYear) {
  const calculated = [...new Set(holidays.filter(row => row.verification === PROJECTED_VERIFICATION).map(row => row.date.slice(0, 4)))].sort();
  return [
    ...(calculated.length ? [`Dates for ${calculated.join(' and ')} are calculated from the holiday rules and await official confirmation. They may change.`] : []),
    ...(pendingYear ? [`Covers dates through ${pendingYear - 1}. ${pendingYear} will be added once its official dates are reviewed.`] : [])
  ].join(' ');
}

export function buildCalendar(holidays, calendarName, pendingYear = null) {
  const note = coverageNote(holidays, pendingYear);
  const stamp = `${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Global Holiday Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    ...(note ? [`X-WR-CALDESC:${escapeIcsText(note)}`] : []),
    ...(pendingYear ? [`X-HOLIDAY-COVERED-THROUGH:${pendingYear - 1}`] : []),
    'X-PUBLISHED-TTL:PT24H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT24H'
  ];

  holidays.forEach(holiday => {
    const summary = holiday.localName && holiday.localName !== holiday.name
      ? `${holiday.name} (${holiday.localName})`
      : holiday.name;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${subscriptionUid(holiday)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(holiday.date)}`,
      `DTEND;VALUE=DATE:${nextDayCompact(holiday.date)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(holiday.description || summary)}`,
      `LOCATION:${escapeIcsText(holiday.country || holiday.countryCode)}`,
      `CATEGORIES:${escapeIcsText(holiday.type || 'holiday')}`,
      isTentative(holiday.verification) ? 'STATUS:TENTATIVE' : 'STATUS:CONFIRMED',
      ...officialIcsFields(holiday),
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');

  return serializeIcsLines(lines);
}
