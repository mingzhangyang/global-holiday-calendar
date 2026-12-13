// Pilot annual landing pages. Reuse the same validated data projection and HTML
// shell as monthly pages. Never reconstruct statutory or regional rules here.
import { getCountryHolidayData } from './holidays.js';
import { isCoveredCountry } from './coverage.js';
import { officialPlans } from '../shared/official-publication.js';
import { isOfficialRegionRow, isOfficialVerification } from '../shared/official-status.js';
import { ANNUAL_COUNTRIES, annualPath, isAnnualCountry, validSeoYear } from '../shared/seo-annual.js';
import { canonicalSiteOrigin, escapeHtml, formatDay, formatMonth, monthPath, renderCalendarDocument, renderHolidayRow, SITE_ORIGIN } from './pages.js';
import { ANNUAL_LOCALES, annualAlternates, annualLocalePath } from '../shared/seo-locales.js';
import { annualTranslation } from './annual-translations.js';

const GB_REGIONS = [
  ['GB/ENG', 'England'], ['GB/WLS', 'Wales'],
  ['GB/SCT', 'Scotland'], ['GB/NIR', 'Northern Ireland']
];

export function matchCountryYearPath(pathname) {
  const match = /^\/(?:(fr|ja|zh-cn)\/)?([a-z]{2})\/(\d{4})\/?$/i.exec(pathname);
  if (!match) return null;
  const [, prefix, rawCode, rawYear] = match;
  const code = rawCode.toUpperCase();
  const year = Number(rawYear);
  if (!isAnnualCountry(code) || !isCoveredCountry(code) || !validSeoYear(year)) return null;
  if (!prefix) return { code, year };
  const language = ANNUAL_LOCALES[code];
  return language?.toLowerCase() === prefix.toLowerCase() ? { code, year, language } : null;
}

function unavailable() {
  return new Response('Holiday data is temporarily unavailable.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600' }
  });
}

function appUrl(code, year, jurisdiction, language) {
  const params = new URLSearchParams({ countries: code, month: `${year}-01`, category: 'public' });
  if (language) params.set('lang', language);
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

function renderQuality(section, translation) {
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
  if (translation) {
    const reviewed = section.scope && evidence.length === section.rows.length;
    const statusText = statuses.map(status => translation.statuses[status]).filter(Boolean).map(escapeHtml).join(' · ');
    return `<p class="quality">${escapeHtml(reviewed ? translation.official : translation.rule)}${reviewed && statusText ? ` ${statusText}.` : ''}${reviewed && sourceLinks ? ` ${escapeHtml(translation.sources)}: <span lang="en">${sourceLinks}</span>.` : ''}</p>${reviewed && notes.length ? `<details class="quality"><summary>${escapeHtml(translation.note)}</summary><p lang="en">${notes.map(escapeHtml).join(' ')}</p></details>` : ''}`;
  }
  return section.scope && evidence.length === section.rows.length
    ? `<p class="quality">Reviewed official scope (${statuses.map(escapeHtml).join(', ')}). ${detail}${sourceLinks ? ` Sources: ${sourceLinks}.` : ''}</p>`
    : '<p class="quality">Rule-based calendar dates, not an official guarantee. Regional, sector and individual leave entitlements may differ.</p>';
}

function renderLanguageLinks(code, year, language, label) {
  const links = annualAlternates(code, year);
  if (!links.length) return '';
  return `<nav class="months" aria-label="${escapeHtml(label)}">${links.map(item => `<a href="${item.path}" lang="${item.language}" hreflang="${item.language}"${item.language === language ? ' aria-current="page"' : ''}>${escapeHtml(item.name)}</a>`).join('')}</nav>`;
}

function renderLocalizedRow(holiday, language, translation) {
  const localName = holiday.localName?.trim();
  const hasLocal = localName && (language === 'fr'
    ? localName !== holiday.name
    : language === 'ja' ? /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(localName) : /\p{Script=Han}/u.test(localName));
  return `<li class="holiday">
    <time datetime="${escapeHtml(holiday.date)}">${escapeHtml(formatDay(holiday.date, language))}</time>
    <div><strong${hasLocal ? '' : ' lang="en"'}>${escapeHtml(hasLocal ? localName : holiday.name)}</strong>
      ${hasLocal && holiday.name !== localName ? `<span class="local" lang="en">${escapeHtml(holiday.name)}</span>` : ''}
      <span class="type">${escapeHtml(translation.rowType)}</span>
    </div></li>`;
}

function renderLocalizedAnnualPage({ code, year, sections, language }) {
  // Localized pages are only for FR/JP/CN, whose annual content is one
  // country-default section. Never flatten the UK regional calendar.
  const translation = annualTranslation(language);
  const section = sections[0];
  const title = translation.title(year);
  const description = translation.description(year, section.rows.length);
  const years = [year - 1, year + 1].filter(validSeoYear).map(other => `<a href="${annualLocalePath(code, other, language)}">${escapeHtml(translation.otherYear(other))}</a>`).join('');
  const months = Array.from({ length: 12 }, (_, i) => `<a href="${monthPath(code, year, i + 1)}" hreflang="en">${escapeHtml(formatMonth(year, i + 1, undefined, language))}</a>`).join('');
  const body = `<nav class="months" aria-label="${escapeHtml(translation.navigation)}">
    <a href="/">${escapeHtml(translation.home)}</a>${years}
    <a class="cta" href="${escapeHtml(appUrl(code, year, undefined, language))}">${escapeHtml(translation.app)}</a>
  </nav>
  ${renderLanguageLinks(code, year, language, translation.language)}
  <p class="quality">${escapeHtml(translation.warning)}</p>
  <h2>${escapeHtml(translation.heading)}</h2>
  ${renderQuality(section, translation)}
  <p class="quality">${escapeHtml(translation.nameFallback)}</p>
  <ul>${section.rows.map(row => renderLocalizedRow(row, language, translation)).join('')}</ul>
  <h2>${escapeHtml(translation.months)}</h2>
  <nav class="months" aria-label="${escapeHtml(translation.monthNav)}">${months}</nav>`;
  return renderCalendarDocument({ code, title, description, canonical: SITE_ORIGIN + annualLocalePath(code, year, language), body,
    language, ogLocale: translation.locale, alternates: annualAlternates(code, year), translation });
}

function renderAnnualPage({ code, year, sections, bankCalendar, regions, language }) {
  if (language && language !== 'en') return renderLocalizedAnnualPage({ code, year, sections, language });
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
  ${renderLanguageLinks(code, year, 'en', 'Languages of this page')}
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
  return renderCalendarDocument({ code, title, description, canonical: `${SITE_ORIGIN}${annualPath(code, year)}`, body, alternates: annualAlternates(code, year) });
}

export async function handleCountryYearPage({ code, year, language }, request, env) {
  const url = new URL(request.url);
  const path = annualLocalePath(code, year, language);
  const origin = canonicalSiteOrigin(url);
  if (url.pathname !== path || url.search || url.origin !== origin) return Response.redirect(`${origin}${path}`, 301);
  try {
    const calendar = await loadAnnualCalendar(code, year, env);
    const html = renderAnnualPage({ code, year, language, ...calendar });
    return new Response(html, { headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600, s-maxage=86400'
    } });
  } catch {
    console.warn(`Annual calendar unavailable: ${code} ${year}`);
    return unavailable();
  }
}
