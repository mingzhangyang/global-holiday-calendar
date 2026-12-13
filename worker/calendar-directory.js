import { getCountryName, POPULAR_COUNTRY_CODES } from './countries.js';
import { isCoveredCountry } from './coverage.js';
import { annualDiscoveryPaths, validSeoYear } from '../shared/seo-annual.js';
import { DIRECTORY_PATH, annualAlternates } from '../shared/seo-locales.js';
import { canonicalSiteOrigin, escapeHtml, formatMonth, monthPath, renderCalendarDocument, SITE_ORIGIN } from './pages.js';

export function matchDirectoryPath(pathname) {
  return /^\/calendars\/?$/i.test(pathname);
}

export function handleCalendarDirectory(request, today = new Date()) {
  const url = new URL(request.url);
  const origin = canonicalSiteOrigin(url);
  if (url.pathname !== DIRECTORY_PATH || url.origin !== origin || url.search) return Response.redirect(origin + DIRECTORY_PATH, 301);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() + 1;
  // At coverage boundaries continue to link to actual supported dates.
  const currentYear = Math.min(2035, Math.max(2015, year));
  const currentMonth = year < 2015 ? 1 : year > 2035 ? 12 : month;
  const label = formatMonth(currentYear, currentMonth);
  const annual = annualDiscoveryPaths(today).filter(({ code }) => isCoveredCountry(code));
  const title = 'Holiday calendars by country';
  const description = 'Browse country-level public holiday calendars by month and selected annual calendars. Regional holiday rules may differ.';
  const body = `<nav class="months" aria-label="Calendar navigation"><a href="/">Open the interactive global calendar</a></nav>
  ${annual.length ? `<h2>Annual holiday calendars</h2><nav class="months" aria-label="Annual calendars">${annual.map(({ code, name, year, path }) => `<a href="${path}">${escapeHtml(name)} ${year}</a>${annualAlternates(code, year).filter(item => item.language !== 'en').map(item => `<a href="${item.path}" lang="${item.language}" hreflang="${item.language}">${escapeHtml(item.name)} ${year} · ${escapeHtml(name)}</a>`).join('')}`).join('')}</nav>` : ''}
  <h2>Popular countries · ${escapeHtml(label)}</h2>
  <p class="quality">Choose a country to view its monthly calendar in English. Follow the previous and next month links to explore other dates.</p>
  <ul>${POPULAR_COUNTRY_CODES.filter(isCoveredCountry).map(code => `<li class="holiday"><div><strong>${escapeHtml(getCountryName(code))}</strong><div class="local"><a href="${monthPath(code, currentYear, currentMonth)}">${escapeHtml(label)}</a>${validSeoYear(currentYear + 1) ? ` · <a href="${monthPath(code, currentYear + 1, 1)}">January ${currentYear + 1}</a>` : ''}</div></div></li>`).join('')}</ul>`;
  return new Response(renderCalendarDocument({ title, description, canonical: SITE_ORIGIN + DIRECTORY_PATH, body }), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600, s-maxage=3600' }
  });
}
