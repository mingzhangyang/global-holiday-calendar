// Pilot annual landing pages. Reuse the same validated data projection and HTML
// shell as monthly pages. Never reconstruct statutory or regional rules here.
import { getCountryHolidayData } from './holidays.js';
import { isCoveredCountry } from './coverage.js';
import { officialPlans } from '../shared/official-publication.js';
import { isOfficialRegionRow, isOfficialVerification } from '../shared/official-status.js';
import { ANNUAL_COUNTRIES, annualPath, isAnnualCountry, validSeoYear } from '../shared/seo-annual.js';
import { canonicalSiteOrigin, escapeHtml, formatMonth, monthPath, renderCalendarDocument, renderHolidayRow, SITE_ORIGIN } from './pages.js';

const GB_REGIONS = [
  ['GB/ENG', 'England'], ['GB/WLS', 'Wales'],
  ['GB/SCT', 'Scotland'], ['GB/NIR', 'Northern Ireland']
];

export function matchCountryYearPath(pathname) {
  const match = /^\/([a-zA-Z]{2})\/(\d{4})\/?$/.exec(pathname);
  if (!match) return null;
  const code = match[1].toUpperCase();
  const year = Number(match[2]);
  return isAnnualCountry(code) && isCoveredCountry(code) && validSeoYear(year) ? { code, year } : null;
}

function unavailable() {
  return new Response('Holiday data is temporarily unavailable.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600' }
  });
}

function appUrl(code, year, jurisdiction) {
  const params = new URLSearchParams({ countries: code, month: `${year}-01`, category: 'public' });
  if (jurisdiction) {
    params.set('jurisdiction', jurisdiction);
    params.set('regionMode', 'rule-predicted');
  }
  return `/?${params}`;
}

function chronological(rows) {
  return [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function reviewedBankYear(year) {
  const plans = officialPlans('GB', year);
  return GB_REGIONS.every(([path]) => plans.some(plan => plan.path === path &&
    plan.basis === 'regional-bank' && isOfficialVerification(plan.verification)));
}

async function loadAnnualCalendar(code, year, env) {
  if (code === 'GB' && reviewedBankYear(year)) {
    // Four reviewed exact-path projections, in parallel; no national fallback.
    // A failed region must not become an apparently complete UK bank calendar.
    const sections = await Promise.all(GB_REGIONS.map(async ([path, name]) => {
      const data = await getCountryHolidayData(year, code, env, { jurisdiction: path, scope: 'public' });
      if (data.quality.status !== 'complete' || data.quality.officialScope?.path !== path ||
          data.quality.officialScope.basis !== 'regional-bank' || !data.holidays.length ||
          !data.holidays.every(row => row.jurisdiction === path && row.legalNature === 'bank' && row.officialEvidence?.basis === 'regional-bank' && isOfficialRegionRow(row))) {
        throw new Error('Reviewed bank holiday scope unavailable');
      }
      return { name, path, rows: chronological(data.holidays), scope: data.quality.officialScope };
    }));
    return { sections, bankCalendar: true, regions: GB_REGIONS };
  }

  const data = await getCountryHolidayData(year, code, env);
  if (data.quality.status !== 'complete') throw new Error('Country data unavailable');
  const rows = chronological(data.holidays.filter(row => row.scope === 'public'));
  if (!rows.length) throw new Error('Country public calendar unavailable');
  const scope = data.quality.officialScope;
  const federal = scope?.basis === 'federal-observed';
  return {
    sections: [{ name: federal ? 'Federal observed holidays' : 'Country-level public holidays', rows, scope }],
    bankCalendar: false,
    regions: code === 'GB' ? GB_REGIONS.filter(([path]) => data.jurisdictionInventory?.includes(path)) : []
  };
}

function renderQuality(section) {
  const evidence = section.rows.map(row => row.officialEvidence).filter(item =>
    item && item.path === section.scope?.path && item.basis === section.scope?.basis && isOfficialVerification(item.status));
  const notes = [...new Set(evidence.map(item => item.scopeNote).filter(Boolean))];
  const sources = new Map();
  for (const item of evidence) {
    for (const reference of item.references ?? []) {
      try {
        const url = new URL(reference.url);
        if (url.protocol === 'https:' && reference.authority) sources.set(url.href, reference.authority);
      } catch { /* An unusable reference is not rendered as a link. */ }
    }
  }
  const detail = notes.length ? notes.map(escapeHtml).join(' ') : 'Regional and individual leave entitlements may differ.';
  const sourceLinks = [...sources].map(([url, authority]) => `<a href="${escapeHtml(url)}">${escapeHtml(authority)}</a>`).join('; ');
  const statuses = [...new Set(evidence.map(item => item.status))];
  return section.scope && evidence.length === section.rows.length
    ? `<p class="quality">Reviewed official scope (${statuses.map(escapeHtml).join(', ')}). ${detail}${sourceLinks ? ` Sources: ${sourceLinks}.` : ''}</p>`
    : '<p class="quality">Rule-based calendar dates, not an official guarantee. Regional, sector and individual leave entitlements may differ.</p>';
}

function renderAnnualPage({ code, year, sections, bankCalendar, regions }) {
  const country = ANNUAL_COUNTRIES[code];
  const federal = sections[0].scope?.basis === 'federal-observed';
  const label = bankCalendar ? 'bank holidays' : federal ? 'federal observed holidays'
    : code === 'GB' || code === 'US' ? 'country-level public holidays' : 'public holidays';
  const countryTitle = code === 'US' ? 'United States (US)' : code === 'GB' ? 'United Kingdom (UK)' : country;
  const title = `${countryTitle} ${label} ${year}`;
  const description = bankCalendar
    ? `Bank holiday dates in ${country} for ${year}, listed separately for England, Wales, Scotland and Northern Ireland.`
    : `${label[0].toUpperCase()}${label.slice(1)} in ${country} for ${year}: ${sections[0].rows.length} calendar entries, with weekdays, monthly calendars and scope information.`;
  const monthLinks = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    return `<a href="${monthPath(code, year, month)}">${escapeHtml(formatMonth(year, month))}</a>`;
  }).join('\n    ');
  const yearLinks = [year - 1, year + 1].filter(validSeoYear).map(other =>
    `<a href="${annualPath(code, other)}">${other} ${escapeHtml(country)} holidays</a>`).join('\n    ');
  const scopeWarning = code === 'GB'
    ? bankCalendar
      ? 'Bank holidays differ by region. They are not a UK-wide legal entitlement or a guarantee of paid leave. The monthly pages below show country-level entries, not the full regional bank schedules.'
      : 'This is the country-default calendar, not a complete bank holiday schedule for any UK region. England, Wales, Scotland and Northern Ireland have different bank holidays.'
    : code === 'CN'
      ? 'The public calendar lists statutory dates, not the full annual rest blocks or adjusted working days.'
      : code === 'US' && !federal
        ? 'This country-default calendar is not a verified federal observed-workday schedule or a state holiday calendar.' : '';
  const body = `
  <nav class="months" aria-label="Calendar navigation">
    <a href="/">Global Holiday Calendar</a>
    ${yearLinks}
    <a class="cta" href="${escapeHtml(appUrl(code, year))}">${bankCalendar ? 'Open the country-default interactive calendar' : 'Open the interactive calendar'}</a>
  </nav>
  ${scopeWarning ? `<p class="quality">${escapeHtml(scopeWarning)}</p>` : ''}
  ${regions.length ? `<nav class="months" aria-label="Interactive regional calendars">${regions.map(([path, name]) => `<a href="${escapeHtml(appUrl(code, year, path))}">${escapeHtml(name)} calendar</a>`).join('')}</nav>` : ''}
  ${sections.map(section => `<section>
    <h2>${escapeHtml(section.name)}</h2>
    ${renderQuality(section)}
    <ul>${section.rows.map(row => renderHolidayRow(row, false)).join('')}</ul>
  </section>`).join('\n  ')}
  <h2>${bankCalendar ? 'Country-level monthly calendars' : 'Browse by month'}</h2>
  <nav class="months" aria-label="${escapeHtml(country)} monthly calendars for ${year}">
    ${monthLinks}
  </nav>`;
  return renderCalendarDocument({ code, title, description, canonical: `${SITE_ORIGIN}${annualPath(code, year)}`, body });
}

export async function handleCountryYearPage({ code, year }, request, env) {
  const url = new URL(request.url);
  const path = annualPath(code, year);
  const origin = canonicalSiteOrigin(url);
  if (url.pathname !== path || url.search || url.origin !== origin) return Response.redirect(`${origin}${path}`, 301);
  try {
    const calendar = await loadAnnualCalendar(code, year, env);
    const html = renderAnnualPage({ code, year, ...calendar });
    return new Response(html, { headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600, s-maxage=86400'
    } });
  } catch {
    console.warn(`Annual calendar unavailable: ${code} ${year}`);
    return unavailable();
  }
}
