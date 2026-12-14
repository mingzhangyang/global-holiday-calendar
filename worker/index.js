import { handleHolidays } from './holidays.js';
import { handleHolidayInfo } from './holiday-info.js';
import { handleCountries } from './country-list.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { handleLegalReview } from './legal-review.js';
import { canonicalSiteOrigin, handleCountryMonthPage, handleSitemap, matchCountryMonthPath } from './pages.js';
import { apiError, guardReadRequest, secureResponse } from './http.js';
import { handleCountryYearPage, matchCountryYearPath } from './annual-pages.js';
import { handleCalendarDirectory, matchDirectoryPath } from './calendar-directory.js';

const readRoutes = new Map([
  ['/api/holidays', handleHolidays],
  ['/api/holidays/search', handleHolidaySearch],
  ['/api/holidays.ics', handleIcsFeed],
  ['/api/holidays/legal-review', handleLegalReview],
  ['/api/countries', handleCountries],
  ['/api/geo', request => new Response(JSON.stringify({ country: request.cf?.country ?? null }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    }
  })]
]);

async function routeApi(request, env, ctx, pathname) {
  if (pathname === '/api/holiday-info') return handleHolidayInfo(request, env, ctx);
  const handler = readRoutes.get(pathname);
  if (!handler) return apiError('API endpoint not found.', 404);
  const guarded = guardReadRequest(request);
  return guarded || handler(request, env);
}

async function routePage(request, env, pathname) {
  const url = new URL(request.url);
  const read = request.method === 'GET' || request.method === 'HEAD';
  const countryMonth = matchCountryMonthPath(pathname);
  const countryYear = matchCountryYearPath(pathname);
  const directory = matchDirectoryPath(pathname);
  const document = countryMonth || countryYear || directory || ['/', '/index.html', '/robots.txt', '/sitemap.xml'].includes(pathname);
  if (document && !read) {
    return new Response('Method not allowed.', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  // Country page normalization includes its host, case, slash and query in one hop.
  if (countryMonth) return handleCountryMonthPage(countryMonth, request, env);
  if (countryYear) return handleCountryYearPage(countryYear, request, env);
  if (directory) return handleCalendarDirectory(request);

  const origin = canonicalSiteOrigin(url);
  if (read && (origin !== url.origin || pathname === '/index.html' || (pathname === '/sitemap.xml' && url.search))) {
    const target = new URL(origin);
    target.pathname = pathname === '/index.html' ? '/' : pathname;
    target.search = pathname === '/sitemap.xml' ? '' : url.search;
    return Response.redirect(target.toString(), 301);
  }
  if (pathname === '/sitemap.xml') return handleSitemap();

  // The SPA lives only at /. Missing paths must remain 404, not the homepage.
  const response = await env.ASSETS.fetch(request);
  if (pathname === '/' && url.search) {
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex, follow');
    headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  return response;
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const api = pathname === '/api' || pathname.startsWith('/api/');
    let response;
    try {
      response = await (api ? routeApi(request, env, ctx, pathname) : routePage(request, env, pathname));
    } catch {
      // Never expose a binding exception, user input or secret in a response/log.
      console.warn(JSON.stringify({ event: api ? 'api_unhandled_failure' : 'page_unhandled_failure' }));
      response = api
        ? apiError('Service temporarily unavailable.', 503, pathname === '/api/holiday-info'
          ? { 'Access-Control-Allow-Methods': 'POST, OPTIONS' } : {})
        : new Response('Service temporarily unavailable.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
        });
    }
    return secureResponse(response, { api, head: request.method === 'HEAD' });
  }
};
