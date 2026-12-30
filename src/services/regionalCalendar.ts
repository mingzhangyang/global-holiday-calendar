// Region requests deliberately never use national or stale persistent caches.
// Only identical in-flight requests are shared; a new request rechecks readiness.
import type { CalendarBasis, Holiday, HolidayDataQuality, OfficialScope, RequestScope } from '../types';
import { isCalendarBasis, parseCalendarBasis } from '../../shared/calendar-basis.js';
import { isOfficialVerification, isRegionScopeRow, PROJECTED_VERIFICATION } from '../../shared/official-status.js';
import { validOfficialEvidence, validOfficialRegionScope } from '../../shared/official-evidence-shape.js';

export const REGION_MODE = 'rule-predicted';
const PATH = /^[A-Z]{2}(?:\/[A-Z0-9_-]+){1,2}$/;
const COUNTRY = /^[A-Z]{2}$/;
const EVENT = /^ev1-[a-f0-9]{64}$/;
const UID = /^[A-Za-z0-9%_.!'()~*-]+@global-holiday-calendar$/;
export const MIN_DATA_YEAR = 2015;
export const MAX_DATA_YEAR = 2035;

export function validRegion(path: unknown, country: string): path is string {
  return typeof path === 'string' && PATH.test(path) && path.split('/')[0] === country;
}

export function readRegionSelection(params: URLSearchParams, countries: string[]): { path: string | null; invalid: boolean; basis?: CalendarBasis } {
  const paths = params.getAll('jurisdiction'), modes = params.getAll('regionMode');
  if (!paths.length && !modes.length) return { path: null, invalid: params.has('calendarBasis') };
  if (paths.length !== 1 || modes.length !== 1 || modes[0] !== REGION_MODE || countries.length !== 1 || !validRegion(paths[0], countries[0])) {
    return { path: null, invalid: true };
  }
  const { basis, error } = parseCalendarBasis(params, paths[0], (params.get('category') ?? 'public') === 'public' ? 'public' : 'all');
  if (error || (basis && params.getAll('category').length > 1)) return { path: null, invalid: true };
  return { path: paths[0], invalid: false, ...(basis ? { basis } : {}) };
}

export function setRegionParams(params: URLSearchParams, path: string | null | undefined, country: string, basis: CalendarBasis | null = null) {
  if (basis !== null && (!path || !isCalendarBasis(basis))) throw new Error('Invalid calendar basis');
  params.delete('jurisdiction');
  params.delete('regionMode');
  params.delete('calendarBasis');
  if (path != null) {
    if (!validRegion(path, country)) throw new Error('Invalid region selection');
    params.set('jurisdiction', path);
    params.set('regionMode', REGION_MODE);
    if (basis) params.set('calendarBasis', basis);
  }
}

function apiUrl(endpoint: string, country: string, scope: RequestScope, path?: string | null, origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin, basis: CalendarBasis | null = null) {
  if (!COUNTRY.test(country) || !['public', 'all'].includes(scope)) throw new Error('Invalid calendar selection');
  const url = new URL(endpoint, origin);
  url.searchParams.set('country', country);
  url.searchParams.set('scope', scope);
  if (basis && scope !== 'public') throw new Error('Explicit basis requires public scope');
  setRegionParams(url.searchParams, path, country, basis);
  return url;
}

function validYear(year: number) {
  return Number.isInteger(year) && year >= MIN_DATA_YEAR && year <= MAX_DATA_YEAR;
}

export function validInventory(value: unknown, country: string): value is string[] {
  if (!COUNTRY.test(country) || !Array.isArray(value) || !value.includes(country)) return false;
  const paths = new Set(value);
  return paths.size === value.length && value.every(path => path === country ||
    (validRegion(path, country) && paths.has(path.slice(0, path.lastIndexOf('/')))));
}

export async function fetchRegionInventory(country: string, year: number, signal?: AbortSignal): Promise<string[]> {
  if (!validYear(year)) throw new Error('Invalid year');
  const url = apiUrl('/api/holidays', country, 'public');
  url.searchParams.set('year', String(year));
  url.searchParams.set('description', 'false');
  const response = await fetch(url, { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Region inventory unavailable');
  const data = await response.json();
  if (data.countryCode !== country || data.year !== year || data.scope !== 'public' || data.jurisdiction != null ||
      data.qualityByCountry?.[country]?.status !== 'complete' || !validInventory(data.jurisdictionInventory, country)) {
    throw new Error('Invalid region inventory');
  }
  return data.jurisdictionInventory.filter((path: string) => path !== country).sort();
}

function validCalendarDate(date: unknown, year: number): date is string {
  if (typeof date !== 'string' || !new RegExp(`^${year}-\\d{2}-\\d{2}$`).test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

type RegionResult = { holidays: Holiday[]; quality: HolidayDataQuality };
const pending = new Map<string, Promise<RegionResult>>();
const unavailable = (): RegionResult => ({ holidays: [], quality: { status: 'unavailable', verification: REGION_MODE } });

function validRegionReview(value: unknown, path: string): value is NonNullable<HolidayDataQuality['regionReview']> {
  if (!value || typeof value !== 'object') return false;
  const review = value as NonNullable<HolidayDataQuality['regionReview']>;
  return review.path === path && Number.isSafeInteger(review.issueCount) && review.issueCount > 0;
}

function validScopeChoices(value: unknown, path: string): value is OfficialScope[] {
  if (!Array.isArray(value) || !value.length || !value.every(scope => validOfficialRegionScope(scope,path))) return false;
  return new Set(value.map(scope=>scope.basis)).size===value.length &&
    new Set(value.map(scope=>scope.id)).size===value.length &&
    value.every(scope=>scope.revision===value[0].revision);
}

export async function fetchRegionalYear(year: number, country: string, path: string, scope: RequestScope, includeDescription = true, basis: CalendarBasis | null = null): Promise<RegionResult> {
  if (!validYear(year) || !validRegion(path, country) || (basis !== null && (!isCalendarBasis(basis) || scope !== 'public'))) return unavailable();
  const url = apiUrl('/api/holidays', country, scope, path, undefined, basis);
  url.searchParams.set('regionCoverage', 'available');
  url.searchParams.set('year', String(year));
  if (!includeDescription) url.searchParams.set('description', 'false');
  const key = url.toString();
  const existing = pending.get(key);
  if (existing) return existing;
  const request = (async () => {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      const data = await response.json();
      const quality = data?.qualityByCountry?.[country];
      const matchesSelection = data?.year === year && data.scope === scope && data.jurisdiction === path &&
        (basis ? data.calendarBasis === basis : data.calendarBasis == null);
      const choices = quality?.officialScopes;
      if (choices !== undefined && !validScopeChoices(choices,path)) return unavailable();
      if (!response.ok) {
        // Only a validated, structured review hold is distinguishable from
        // a failed transport or a corrupt/unknown shard. Never display rows
        // from an error response.
        if (!basis && response.status === 503 && matchesSelection && quality?.status === 'unavailable' &&
            quality.verification === REGION_MODE && validRegionReview(quality.regionReview, path)) {
          return { holidays: [], quality: { status: 'unavailable', verification: REGION_MODE, regionReview: quality.regionReview } };
        }
        if (basis && response.status===503 && matchesSelection && quality?.status==='unavailable' &&
            quality.verification===REGION_MODE && choices && !choices.some((entry: OfficialScope)=>entry.basis===basis)) {
          return {holidays:[],quality:{status:'unavailable',verification:REGION_MODE,officialScopes:choices}};
        }
        return unavailable();
      }
      if (!matchesSelection || data.countryCode !== country || quality?.verification !== REGION_MODE ||
          !['complete', 'partial'].includes(quality.status) ||
          !validInventory(data.jurisdictionInventory, country) || !data.jurisdictionInventory.includes(path) ||
          !Array.isArray(data.holidays)) return unavailable();
      // Partial coverage is explicit, nonempty, and limited to unreviewed
      // exact-path predictions. Do not accept a purported complete calendar
      // that simultaneously reports unresolved review issues.
      if (quality.status === 'partial'
        ? (!validRegionReview(quality.regionReview, path) || quality.officialScope !== undefined || !data.holidays.length)
        : quality.regionReview !== undefined) return unavailable();
      const officialScope = quality.officialScope;
      if (officialScope !== undefined && !validOfficialRegionScope(officialScope, path)) return unavailable();
      if (choices && (quality.status !== 'complete' || !officialScope ||
          !choices.some((entry: OfficialScope)=>entry.id===officialScope.id && entry.basis===officialScope.basis && entry.revision===officialScope.revision) ||
          (!basis && choices[0].id!==officialScope.id))) return unavailable();
      if (basis && (quality.status !== 'complete' || officialScope?.basis !== basis || !data.holidays.length)) return unavailable();
      const ids = new Set<string>(), uids = new Set<string>();
      for (const row of data.holidays) {
        const evidence = row?.officialEvidence;
        if (evidence !== undefined && (!validOfficialEvidence(evidence) || !officialScope ||
            evidence.path !== path || evidence.scopeId !== officialScope.id ||
            evidence.basis !== officialScope.basis || evidence.revision !== officialScope.revision ||
            // Calculated dates are always announced as such, and only those.
            (evidence.status !== 'outside-reviewed-scope' && (evidence.status === PROJECTED_VERIFICATION) !== (officialScope.projected === true)))) return unavailable();
        const official = row && evidence && isRegionScopeRow(row) && row.applicability === 'official-scope';
        const predicted = row?.verification === REGION_MODE && row.applicability === 'exact-engine-path' &&
          (evidence === undefined || evidence.status === 'outside-reviewed-scope');
        if (!row || row.countryCode !== country || row.jurisdiction !== path || (!official && !predicted) ||
            row.identity?.status !== 'adopted' || typeof row.id !== 'string' || !EVENT.test(row.id) ||
            typeof row.icsUid !== 'string' || !UID.test(row.icsUid) || ids.has(row.id) || uids.has(row.icsUid) ||
            !validCalendarDate(row.date, year) ||
            typeof row.name !== 'string' || !row.name.trim() ||
            (scope === 'public' && (row.officialEvidence?.status === 'outside-reviewed-scope' ||
              (row.legalNature !== 'statutory' && !(official && ((row.legalNature === 'bank' && row.officialEvidence?.basis === 'regional-bank') ||
                (row.legalNature === 'sector' && row.officialEvidence?.basis === 'regional-state-employee')))) ||
              (quality.officialScope?.basis === 'regional-state-employee' && row.legalNature !== 'sector') ||
              (quality.officialScope && !official)))) return unavailable();
        ids.add(row.id); uids.add(row.icsUid);
      }
      return { holidays: data.holidays, quality };
    } catch {
      return unavailable();
    }
  })().finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

// Keep the link rolling, independent of the month being browsed. Check the
// exact subscription before offering it, since any year can be blocked.
export function buildSubscriptionUrl(country: string, scope: RequestScope, path?: string | null, origin?: string, basis: CalendarBasis | null = null) {
  const url = apiUrl('/api/holidays.ics', country, scope, path, origin, basis);
  url.searchParams.set('years', '2');
  return url.toString();
}

/** `pendingYear` is the rolling year without a calendar, if any; `projectedYears` are those with calculated dates. */
export type SubscriptionCheck = { ok: boolean; pendingYear: number | null; projectedYears: number[] };
const REFUSED: SubscriptionCheck = { ok: false, pendingYear: null, projectedYears: [] };

// The Worker emits a flat, all-day calendar with a single exact path in its
// escaped title. Fail closed on malformed components or incomplete year coverage.
// Both rolling years are required, unless the feed itself declares that it ends
// with the current one; then every event must belong to the reviewed calendar of that year.
function validRegionalFeed(body: string, path: string, startYear: number, basis: CalendarBasis | null): SubscriptionCheck {
  const lines = body.replace(/\r\n[ \t]/g, '').split('\r\n');
  const years = new Set<number>(), projectedYears = new Set<number>(), uids = new Set<string>();
  const calendar = new Map<string, string>();
  let scopedOnly = true;
  let event: Map<string, string> | null = null;
  const required = ['UID', 'DTSTAMP', 'DTSTART;VALUE=DATE', 'DTEND;VALUE=DATE', 'SUMMARY', 'STATUS'];
  const dateKey = (compact: string) => compact.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  for (const line of lines.slice(1, -2)) {
    if (line === 'BEGIN:VEVENT') {
      if (event) return REFUSED;
      event = new Map();
      continue;
    }
    if (line === 'END:VEVENT') {
      if (!event || required.some(key => !event?.get(key)?.trim())) return REFUSED;
      const uid = event.get('UID')!, stamp = event.get('DTSTAMP')!;
      const start = event.get('DTSTART;VALUE=DATE')!, end = event.get('DTEND;VALUE=DATE')!;
      const year = Number(start.slice(0, 4)), date = dateKey(start);
      const verification = event.get('X-HOLIDAY-VERIFICATION'), projected = verification === PROJECTED_VERIFICATION;
      // Calculated dates must stay tentative; only official ones may be confirmed.
      const scoped = event.get('STATUS') === (projected ? 'TENTATIVE' : 'CONFIRMED') && event.get('X-HOLIDAY-SCOPE') === path &&
        (projected || isOfficialVerification(verification)) && ['regional-bank','regional-statutory','regional-state-employee'].includes(event.get('X-HOLIDAY-BASIS') || '');
      if (!UID.test(uid) || uids.has(uid) || !/^\d{8}T\d{6}Z$/.test(stamp) ||
          !/^\d{8}$/.test(start) || !validCalendarDate(date, year) ||
          ![startYear, startYear + 1].includes(year) || (event.get('STATUS') !== 'TENTATIVE' && !scoped)) return REFUSED;
      if (basis && (!scoped || event.get('X-HOLIDAY-BASIS') !== basis)) return REFUSED;
      const next = new Date(date + 'T00:00:00Z');
      next.setUTCDate(next.getUTCDate() + 1);
      if (end !== next.toISOString().slice(0, 10).replace(/-/g, '')) return REFUSED;
      scopedOnly &&= scoped;
      if (projected && scoped) projectedYears.add(year);
      years.add(year); uids.add(uid); event = null;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) return REFUSED;
    const key = line.slice(0, colon), name = key.split(';')[0];
    if (name === 'BEGIN' || name === 'END' || !/^[A-Z][A-Z0-9-]*$/.test(name)) return REFUSED;
    const target = event ?? calendar;
    // Reject duplicate or alternate parameterizations of singleton fields.
    if ([...target.keys()].some(existing => existing.split(';')[0] === name)) return REFUSED;
    if (!event && required.some(field => field.split(';')[0] === name)) return REFUSED;
    target.set(key, line.slice(colon + 1));
  }
  const title = calendar.get('X-WR-CALNAME')?.replace(/\\([\\;,nN])/g, (_, c: string) => c.toLowerCase() === 'n' ? '\n' : c);
  const through = calendar.get('X-HOLIDAY-COVERED-THROUGH');
  const covered = through === undefined ? years.size === 2
    : through === String(startYear) && scopedOnly && years.size === 1 && years.has(startYear);
  const ok = !event && calendar.get('VERSION') === '2.0' && Boolean(calendar.get('PRODID')?.trim()) &&
    Boolean(title?.endsWith(' (' + path + ', ' + (basis || REGION_MODE) + ') holidays')) && covered;
  return ok ? { ok, pendingYear: through === undefined ? null : startYear + 1, projectedYears: [...projectedYears].sort() } : REFUSED;
}

export async function checkSubscription(url: string, signal?: AbortSignal): Promise<SubscriptionCheck> {
  try {
    const params = new URL(url).searchParams;
    const path = params.get('jurisdiction');
    const { basis, error } = parseCalendarBasis(params, path, params.get('scope') ?? 'public');
    if (error || (basis && (params.getAll('jurisdiction').length !== 1 || params.getAll('country').length !== 1 || params.has('countries') || params.getAll('regionMode').length !== 1 || params.getAll('years').length !== 1))) return REFUSED;
    // The Worker uses UTC, not the user's local calendar year.
    const startYear = new Date().getUTCFullYear();
    if (path && (!validRegion(path, params.get('country') ?? '') ||
        params.get('regionMode') !== REGION_MODE || params.get('years') !== '2' || params.has('year') ||
        !validYear(startYear) || !validYear(startYear + 1))) return REFUSED;
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok || !/^text\/calendar\b/i.test(response.headers.get('Content-Type') ?? '')) return REFUSED;
    const body = await response.text();
    if (!body.startsWith('BEGIN:VCALENDAR\r\n') || !body.endsWith('END:VCALENDAR\r\n')) return REFUSED;
    return path ? validRegionalFeed(body, path, startYear, basis) : { ok: true, pendingYear: null, projectedYears: [] };
  } catch { return REFUSED; }
}

// Friendly labels for common, exact provider paths. Unknown paths retain
// their actual codes rather than guessing names or inferring ISO equivalence.
const labels: Record<string, string> = {
  'GB/ENG': 'England', 'GB/SCT': 'Scotland', 'GB/WLS': 'Wales', 'GB/NIR': 'Northern Ireland', 'GB/ALD': 'Alderney',
  'AU/ACT': 'Australian Capital Territory', 'AU/NSW': 'New South Wales', 'AU/NT': 'Northern Territory', 'AU/QLD': 'Queensland', 'AU/SA': 'South Australia', 'AU/TAS': 'Tasmania', 'AU/VIC': 'Victoria', 'AU/WA': 'Western Australia',
  'CA/AB': 'Alberta', 'CA/BC': 'British Columbia', 'CA/MB': 'Manitoba', 'CA/NB': 'New Brunswick', 'CA/NL': 'Newfoundland and Labrador', 'CA/NS': 'Nova Scotia', 'CA/NT': 'Northwest Territories', 'CA/NU': 'Nunavut', 'CA/ON': 'Ontario', 'CA/PE': 'Prince Edward Island', 'CA/QC': 'Québec', 'CA/SK': 'Saskatchewan', 'CA/YT': 'Yukon',
  'DE/BB': 'Brandenburg', 'DE/BE': 'Berlin', 'DE/BW': 'Baden-Württemberg', 'DE/BY': 'Bayern', 'DE/HB': 'Bremen', 'DE/HE': 'Hessen', 'DE/HH': 'Hamburg', 'DE/MV': 'Mecklenburg-Vorpommern', 'DE/NI': 'Niedersachsen', 'DE/NW': 'Nordrhein-Westfalen', 'DE/RP': 'Rheinland-Pfalz', 'DE/SH': 'Schleswig-Holstein', 'DE/SL': 'Saarland', 'DE/SN': 'Sachsen', 'DE/ST': 'Sachsen-Anhalt', 'DE/TH': 'Thüringen',
  'US/AK':'Alaska','US/AL':'Alabama','US/AR':'Arkansas','US/AZ':'Arizona','US/CA':'California','US/CO':'Colorado','US/CT':'Connecticut','US/DC':'District of Columbia','US/DE':'Delaware','US/FL':'Florida','US/GA':'Georgia','US/HI':'Hawaii','US/IA':'Iowa','US/ID':'Idaho','US/IL':'Illinois','US/IN':'Indiana','US/KS':'Kansas','US/KY':'Kentucky','US/LA':'Louisiana','US/MA':'Massachusetts','US/MD':'Maryland','US/ME':'Maine','US/MI':'Michigan','US/MN':'Minnesota','US/MO':'Missouri','US/MS':'Mississippi','US/MT':'Montana','US/NC':'North Carolina','US/ND':'North Dakota','US/NE':'Nebraska','US/NH':'New Hampshire','US/NJ':'New Jersey','US/NM':'New Mexico','US/NV':'Nevada','US/NY':'New York','US/OH':'Ohio','US/OK':'Oklahoma','US/OR':'Oregon','US/PA':'Pennsylvania','US/RI':'Rhode Island','US/SC':'South Carolina','US/SD':'South Dakota','US/TN':'Tennessee','US/TX':'Texas','US/UT':'Utah','US/VA':'Virginia','US/VT':'Vermont','US/WA':'Washington','US/WI':'Wisconsin','US/WV':'West Virginia','US/WY':'Wyoming',
  'US/CA/LA': 'Los Angeles', 'US/LA/NO': 'New Orleans'
};
/** The subdivision's own name, or its path when no label is known. */
export function regionPathName(path: string): string {
  return labels[path] || path;
}
export function regionPathLabel(path: string): string {
  const name = labels[path];
  return name ? `${name} (${path})` : path;
}
