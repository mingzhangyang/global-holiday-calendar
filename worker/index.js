import { handleHolidays } from './holidays.js';
import { handleHolidayInfo } from './holiday-info.js';
import { handleCountries } from './country-list.js';
import { handleHolidaySearch } from './search.js';
import { handleIcsFeed } from './ics.js';
import { handleCountryMonthPage, handleSitemap, matchCountryMonthPath } from './pages.js';
import { apiError, guardReadRequest, secureResponse } from './http.js';

const readRoutes = new Map([
  ['/api/holidays', handleHolidays],
  ['/api/holidays/search', handleHolidaySearch],
  ['/api/holidays.ics', handleIcsFeed],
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
  // Indexable country/month pages and sitemap intentionally shadow assets.
  if (pathname === '/sitemap.xml') return handleSitemap(request);
  const countryMonth = matchCountryMonthPath(pathname);
  if (countryMonth) return handleCountryMonthPage(countryMonth, request, env);
  const response = await env.ASSETS.fetch(request);
  // Do not turn a missing write request into a successful SPA navigation.
  if (response.status === 404 && (request.method === 'GET' || request.method === 'HEAD')) {
    return env.ASSETS.fetch(new Request(new URL('/', request.url).toString(), { method: request.method }));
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
