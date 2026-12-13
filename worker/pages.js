// Indexable, edge-rendered pages: /us/2026-01
//
// The SPA renders nothing without JavaScript, so "public holidays in Japan in
// May" was invisible to search engines. These pages answer that query as
// static HTML in one round trip, and link into the app for everything else.

import { getCountryHolidayData, SourceUnavailable } from './holidays.js';
import { POPULAR_COUNTRY_CODES, getCountryName } from './countries.js';
import { isCoveredCountry } from './coverage.js';
import { annualDiscoveryPaths, annualPath, isAnnualCountry, validSeoYear } from '../shared/seo-annual.js';
import { DIRECTORY_PATH, localizedAnnualDiscovery } from '../shared/seo-locales.js';

const PATH_PATTERN = /^\/([a-zA-Z]{2})\/(\d{4})-(\d{2})\/?$/;
export const SITE_ORIGIN = 'https://holidays.orangely.xyz';

export function canonicalSiteOrigin(url) {
  return ['holiday.orangely.xyz', 'holidays.orangely.xyz'].includes(url.hostname)
    ? SITE_ORIGIN : url.origin;
}

// Months either side of today that the sitemap advertises.
const SITEMAP_MONTHS_BACK = 6;
const SITEMAP_MONTHS_AHEAD = 18;

export function matchCountryMonthPath(pathname) {
  const match = PATH_PATTERN.exec(pathname);
  if (!match) return null;

  const [, rawCode, rawYear, rawMonth] = match;
  const code = rawCode.toUpperCase();
  const year = Number(rawYear);
  const month = Number(rawMonth);

  if (!isCoveredCountry(code) || month < 1 || month > 12 || !validSeoYear(year)) {
    return null;
  }

  return { code, year, month };
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serialize JSON-LD for embedding in a <script> block.
 *
 * A holiday name containing "</script>" would otherwise close the tag and
 * everything after it would be parsed as markup.
 */
function serializeJsonLd(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function monthPath(code, year, month) {
  return `/${code.toLowerCase()}/${year}-${String(month).padStart(2, '0')}`;
}

function shiftMonth(year, month, delta) {
  const index = (year * 12 + (month - 1)) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function formatMonth(year, month, options = { month: 'long', year: 'numeric' }, language = 'en-US') {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(language, {
    ...options,
    timeZone: 'UTC'
  });
}

export function formatDay(dateStr, language = 'en-US') {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(language, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });
}

const TYPE_LABELS = {
  public: 'Public holiday',
  religious: 'Religious observance',
  cultural: 'Cultural celebration',
  seasonal: 'Seasonal observance',
  observance: 'Observance'
};

export async function handleCountryMonthPage(match, request, env) {
  const { code, year, month } = match;
  const url = new URL(request.url);

  // One document per country/month. Query parameters do not affect this SSR page.
  const canonicalPath = monthPath(code, year, month);
  const origin = canonicalSiteOrigin(url);
  if (url.pathname !== canonicalPath || url.search || url.origin !== origin) {
    return Response.redirect(`${origin}${canonicalPath}`, 301);
  }

  let holidays, officialScope;
  try {
    const data = await getCountryHolidayData(year, code, env);
    if (data.quality.status === 'unsupported') {
      return new Response('No holiday data for this country.', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
      });
    }
    if (data.quality.status !== 'complete') throw new SourceUnavailable('holiday data');
    holidays = data.holidays;
    officialScope = data.quality.officialScope;
  } catch (error) {
    console.error(`Country page skipped ${code} ${year}-${month}:`, error.message);
    return new Response('Holiday data is temporarily unavailable.', {
      status: 503,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Retry-After': '3600'
      }
    });
  }

  holidays = holidays.filter(holiday => holiday.date.startsWith(`${year}-${String(month).padStart(2, '0')}`));

  const html = renderCountryMonthPage({ code, year, month, holidays, officialScope });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400'
    }
  });
}

function renderCountryMonthPage({ code, year, month, holidays, officialScope }) {
  const countryName = getCountryName(code);
  const monthLabel = formatMonth(year, month);
  const label = officialScope?.basis === 'federal-observed' ? 'Federal observed holidays' : 'Country-level public holidays';
  const title = `${label} in ${countryName} — ${monthLabel}`;
  const publicHolidays = holidays.filter(holiday => holiday.scope === 'public');
  const otherObservances = holidays.filter(holiday => holiday.scope !== 'public');

  const description = publicHolidays.length > 0
    ? `${label} in ${countryName} during ${monthLabel}: ${publicHolidays.slice(0, 4).map(holiday => holiday.name).join(', ')}.`
    : `No ${label.toLowerCase()} fall in ${countryName} during ${monthLabel}.`;

  const previous = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const appUrl = `/?countries=${code}&month=${year}-${String(month).padStart(2, '0')}&category=public`;

  const body = `  <nav class="months" aria-label="Nearby months">
    ${validSeoYear(previous.year) ? `<a href="${monthPath(code, previous.year, previous.month)}" rel="prev">← ${escapeHtml(formatMonth(previous.year, previous.month))}</a>` : ''}
    ${validSeoYear(next.year) ? `<a href="${monthPath(code, next.year, next.month)}" rel="next">${escapeHtml(formatMonth(next.year, next.month))} →</a>` : ''}
    ${isAnnualCountry(code) ? `<a href="${annualPath(code, year)}">${year} annual holiday calendar</a>` : ''}
    <a class="cta" href="${escapeHtml(appUrl)}">Open the interactive calendar</a>
    <a href="${DIRECTORY_PATH}">Browse country calendars</a>
  </nav>

  <h2>${escapeHtml(label)}</h2>
  ${publicHolidays.length > 0
    ? `<ul>${publicHolidays.map(holiday => renderHolidayRow(holiday)).join('')}</ul>`
    : `<p>No ${escapeHtml(label.toLowerCase())} in ${escapeHtml(countryName)} this month.</p>`}

  ${otherObservances.length > 0
    ? `<h2>Regional public holidays and other observances</h2><ul>${otherObservances.map(holiday => renderHolidayRow(holiday)).join('')}</ul>`
    : ''}`;

  return renderCalendarDocument({ code, title, description, canonical: `${SITE_ORIGIN}${monthPath(code, year, month)}`, body });
}

export function renderHolidayRow(holiday, includeScopeNote = true) {
  return `
        <li class="holiday">
          <time datetime="${escapeHtml(holiday.date)}">${escapeHtml(formatDay(holiday.date))}</time>
          <div>
            <strong>${escapeHtml(holiday.name)}</strong>
            ${holiday.localName && holiday.localName !== holiday.name ? `<span class="local">${escapeHtml(holiday.localName)}</span>` : ''}
            <span class="type type-${escapeHtml(holiday.type)}">${escapeHtml(holiday.officialEvidence?.status === 'outside-reviewed-scope' ? 'Outside reviewed scope' : holiday.officialEvidence?.basis === 'federal-observed' ? 'Federal observed holiday' : holiday.officialEvidence?.basis === 'regional-bank' ? 'Regional bank holiday' : holiday.type === 'public' && !holiday.global ? 'Regional public holiday' : TYPE_LABELS[holiday.type] || 'Holiday')}</span>
            ${includeScopeNote && holiday.officialEvidence ? `<span class="local">${escapeHtml(holiday.officialEvidence.scopeNote)}</span>` : ''}
          </div>
        </li>`;
}

export function renderCalendarDocument({ code, title, description, canonical, body, language = 'en', ogLocale = 'en_US', alternates = [], translation }) {
  // A calendar entry is not an event with a venue, attendance or schedule.
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    description,
    url: canonical,
    inLanguage: language
  };

  return `<!doctype html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | Global Holiday Calendar</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(canonical)}">
${alternates.map(item => `<link rel="alternate" hreflang="${escapeHtml(item.language)}" href="${SITE_ORIGIN}${escapeHtml(item.path)}">`).join('\n')}
<meta name="robots" content="index, follow">
<link rel="icon" type="image/svg+xml" href="/logo.svg">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${canonical}">
<meta property="og:site_name" content="Global Holiday Calendar">
<meta property="og:locale" content="${escapeHtml(ogLocale)}">
<meta property="og:image" content="${SITE_ORIGIN}/logo.png">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${SITE_ORIGIN}/logo.png">
<script type="application/ld+json">${serializeJsonLd(structuredData)}</script>
<style>
  :root { color-scheme: light dark; --bg:#f8fafc; --card:#ffffff; --ink:#0f172a; --muted:#64748b; --line:#e2e8f0; --accent:#0d9488; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#020617; --card:#0f172a; --ink:#e2e8f0; --muted:#94a3b8; --line:#1e293b; }
  }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 44rem; margin: 0 auto; padding: 2rem 1rem 4rem; }
  h1 { font-size: 1.6rem; line-height:1.25; margin: 0 0 .5rem; }
  p.lead { color: var(--muted); margin: 0 0 1.5rem; }
  nav.months { display:flex; gap:.75rem; flex-wrap:wrap; margin-bottom:1.5rem; }
  nav.months a, .cta { display:inline-block; padding:.5rem .9rem; border-radius:999px; border:1px solid var(--line); background:var(--card); color:inherit; text-decoration:none; font-size:.9rem; }
  .cta { background: var(--accent); border-color: var(--accent); color:#fff; font-weight:600; }
  h2 { font-size:1.1rem; margin:2rem 0 .75rem; }
  ul { list-style:none; margin:0; padding:0; border:1px solid var(--line); border-radius:16px; overflow:hidden; background:var(--card); }
  li.holiday { display:flex; gap:1rem; padding:.85rem 1rem; border-bottom:1px solid var(--line); }
  li.holiday:last-child { border-bottom:0; }
  li.holiday time { flex:0 0 7.5rem; color:var(--muted); font-variant-numeric: tabular-nums; }
  nav.months [aria-current="page"] { font-weight: 700; }
  .local { display:block; color:var(--muted); font-size:.9rem; }
  .type { display:inline-block; margin-top:.25rem; font-size:.75rem; padding:.1rem .5rem; border-radius:999px; border:1px solid var(--line); color:var(--muted); }
  .quality { color: var(--muted); font-size: .9rem; }
  .quality a { color: inherit; text-decoration: underline; }
  nav.months a:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  @media (max-width: 420px) { li.holiday { gap: .6rem; } li.holiday time { flex-basis: 5.5rem; } }
  footer { margin-top:2.5rem; color:var(--muted); font-size:.85rem; }
  footer a { color: var(--accent); }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  <p class="lead">${escapeHtml(description)}</p>

  ${body}

  <footer>
    <p>
      ${escapeHtml(translation?.attribution ?? 'Data derived from')} <a href="https://github.com/commenthol/date-holidays">date-holidays</a>
      (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>, <a href="/data/ATTRIBUTION.txt">${escapeHtml(translation?.credit ?? 'attribution')}</a>).
      ${code ? `${escapeHtml(translation?.subscribe ?? 'Subscribe to the country-default calendar')}: <a href="/api/holidays.ics?country=${escapeHtml(code)}">holidays.ics</a>.` : ''}
    </p>
    <p><a href="/">${escapeHtml(translation?.footer ?? 'Global Holiday Calendar')}</a> · <a href="${DIRECTORY_PATH}">${escapeHtml(translation?.directory ?? 'Browse country calendars')}</a></p>
  </footer>
</main>
</body>
</html>`;
}

/**
 * Sitemap covering the app, pilot annual pages and country/month pages in a
 * rolling window around today.
 *
 * This replaces the static public/sitemap.xml — a file cannot list a window
 * that moves with the calendar.
 */
export function handleSitemap(today = new Date()) {
  const baseYear = today.getUTCFullYear();
  const baseMonth = today.getUTCMonth() + 1;

  const annual = annualDiscoveryPaths(today).filter(({ code }) => isCoveredCountry(code));
  const urls = [`${SITE_ORIGIN}/`, `${SITE_ORIGIN}${DIRECTORY_PATH}`, ...annual.map(({ path }) => `${SITE_ORIGIN}${path}`),
    ...localizedAnnualDiscovery(annual).map(({ path }) => `${SITE_ORIGIN}${path}`)];

  POPULAR_COUNTRY_CODES.filter(isCoveredCountry).forEach(code => {
    for (let offset = -SITEMAP_MONTHS_BACK; offset <= SITEMAP_MONTHS_AHEAD; offset++) {
      const { year, month } = shiftMonth(baseYear, baseMonth, offset);
      if (validSeoYear(year)) urls.push(`${SITE_ORIGIN}${monthPath(code, year, month)}`);
    }
  });

  // Omit lastmod until a real content revision timestamp is available.
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `  <url><loc>${url}</loc></url>`).join('\n')}
</urlset>`;

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400'
    }
  });
}
