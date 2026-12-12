// Shared public HTTP boundary. Static assets have a matching public/_headers
// policy because asset-first requests can bypass the Worker entirely.
export const READ_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'"
};

export function apiError(message, status, extra = {}) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...READ_CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store', ...extra }
  });
}

// Explicitly allow HEAD for subscriptions and clients checking availability.
// A GET-compatible handler supplies the status/headers; the router drops body.
export function guardReadRequest(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: READ_CORS_HEADERS });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return apiError('Method not allowed.', 405, { Allow: 'GET, HEAD, OPTIONS' });
  }
  if (new URL(request.url).search.length > 4096) {
    return apiError('Query string is too large.', 414);
  }
  return null;
}

export function secureResponse(response, { api = false, head = false } = {}) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) headers.set(key, value);
  if (api && response.status >= 400) headers.set('Cache-Control', 'no-store');
  if (head && response.body) void response.body.cancel().catch(() => {});
  return new Response(head ? null : response.body, {
    status: response.status, statusText: response.statusText, headers
  });
}
