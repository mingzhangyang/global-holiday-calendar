// GET /api/holidays.ics?country=CN&scope=public&years=2
//
// A subscribable calendar feed. Calendar clients poll this URL, so holidays
// keep showing up in someone's calendar long after they last opened the site.

import { getCountryHolidayData, CORS_HEADERS, parseYear } from './holidays.js';
import { getCountryName, parseCountryParams } from './countries.js';
import { normalizeScopeParam } from '../shared/holiday-taxonomy.js';
import { parsePublicJurisdictionSelection, selectHolidayRows } from '../shared/holiday-jurisdictions.js';
import { compactDate, escapeIcsText, nextDayCompact, serializeIcsLines } from '../shared/ics-format.js';
import { subscriptionUid } from '../shared/public-identity.js';
import { officialIcsFields } from '../shared/official-status.js';

const MAX_YEARS = 3;
const DEFAULT_YEARS = 2;

export async function handleIcsFeed(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const countryCodes = parseCountryParams(url.searchParams, { max: 5 });

  if (countryCodes.length === 0) {
    return new Response('Missing or invalid country. Example: /api/holidays.ics?country=CN', {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS_HEADERS }
    });
  }

  const scope = normalizeScopeParam(url.searchParams.get('scope'));
  const { jurisdiction, error: jurisdictionError, status: jurisdictionStatus } = parsePublicJurisdictionSelection(url.searchParams, countryCodes);
  if (jurisdictionError) return invalidJurisdiction(jurisdictionError, jurisdictionStatus);
  const startYear = parseYear(url.searchParams.get('year')) ?? new Date().getUTCFullYear();
  const yearCount = Math.min(
    Math.max(parseInt(url.searchParams.get('years') ?? DEFAULT_YEARS, 10) || DEFAULT_YEARS, 1),
    MAX_YEARS
  );
  const years = Array.from({ length: yearCount }, (_, offset) => startYear + offset);

  const collected = await Promise.all(years.flatMap(year => countryCodes.map(async code => {
    try {
      return await getCountryHolidayData(year, code, env, { jurisdiction, scope });
    } catch (error) {
      console.warn(`ICS feed skipped ${code} ${year}:`, error.message);
      return { holidays: [], quality: { status: 'unavailable' } };
    }
  })));
  if (jurisdiction && collected.every(result => result.jurisdictionInventory && !result.jurisdictionInventory.includes(jurisdiction))) {
    return invalidJurisdiction('Unknown jurisdiction for the requested country');
  }
  // Never send a successful but truncated subscription snapshot: a calendar
  // client may remove previously imported events that disappear from the feed.
  if (collected.some(result => result.quality.status !== 'complete')) {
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
    return invalidJurisdiction('Unknown jurisdiction for the requested country');
  }
  const holidays = collected.flatMap(result => jurisdiction ? result.holidays : selectHolidayRows(result.holidays, scope))
    .sort((a, b) => a.date.localeCompare(b.date));

  const calendarName = `${countryCodes.map(getCountryName).join(', ')}${jurisdiction ? ` (${jurisdiction}, rule-predicted)` : ''} holidays`;
  const body = buildCalendar(holidays, calendarName);
  const filename = `holidays-${(jurisdiction || countryCodes.join('-')).replaceAll('/', '-').toLowerCase()}.ics`;

  return new Response(body, {
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Cache-Control': 'public, max-age=86400'
    }
  });
}

function invalidJurisdiction(message, status = 400) {
  return new Response(message, { status, headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export function buildCalendar(holidays, calendarName) {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Global Holiday Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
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
      holiday.verification === 'rule-predicted' ? 'STATUS:TENTATIVE' : 'STATUS:CONFIRMED',
      ...officialIcsFields(holiday),
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');

  return serializeIcsLines(lines);
}
