import test from 'node:test';
import assert from 'node:assert/strict';
import {transform} from '../integration/stage-h1.mjs';
test('H1 holiday transform removes old primary and secondary HTTP runtime paths',()=>{
  const sample=`import { getCountryCode, getCountryName, isValidCountryCode, parseCountryParams } from './countries.js';
import {
  SCOPE_EXTENDED,
  SCOPE_PUBLIC,
  getScopeForType,
  hasRecognizedHolidayType,
  normalizeHolidayType,
  normalizeNagerType,
  normalizeScopeParam
} from '../shared/holiday-taxonomy.js';
import { getCulturalObservances } from './observances.js';
const CACHE_VERSION = '6';
export async function getCountryHolidayData(year, countryCode, env, ctx) { return fetchHolidays(year,countryCode,env); }
export async function getCountryHolidays(year,countryCode,env,ctx) { return getCountryHolidayData(year,countryCode,env,ctx); }
async function fetchHolidays(year,countryCode,env) { return fetchFromNager(year,countryCode); }
// 'complete' means the configured providers answered
export function classifyQuality() { return 'complete'; }
async function fetchFromNager() {return fetch('https://date.nager.at/api/v3/PublicHolidays');}
async function fetchFromCalendarific(){return fetch('https://calendarific.com/api/v2/holidays');}
function normalizeName(name) {return name;}
`;
  const changed=transform('worker/holidays.js',sample);assert(changed.includes('loadDatasetCountryYear(env, code, year'));assert(!changed.includes('https://date.nager.at'));assert(!changed.includes('calendarific.com/api'));assert(!changed.includes('normalizeNagerType'));assert(changed.includes('export async function getCountryHolidays'));
});
test('H1 ICS transform leaves original UID expression unchanged and blocks empty feed',()=>{
  const oldUid='`UID:${compactDate(holiday.date)}-${encodeURIComponent(String(holiday.name).trim())}-${holiday.countryCode}@global-holiday-calendar`';
  const sample="import { compactDate, escapeIcsText, foldLine, nextDayCompact } from '../shared/ics-format.js';\n  const calendarName = 'holidays';\n    'X-PUBLISHED-TTL:PT24H',\n"+oldUid;
  const changed=transform('worker/ics.js',sample);assert(changed.includes(oldUid));assert(changed.includes('!holidays.length'));assert(changed.includes('status: 503'));assert(changed.includes('X-WR-CALDESC'));
});
test('browser cache transform separates release versions and rejects mismatched complete data',()=>{
 const sample="const CACHE_STORAGE_PREFIX = 'holiday-cache-v4';\nconst quality = readQuality(data.qualityByCountry?.[code]);";
 const changed=transform('src/services/holidayApi.ts',sample);assert(changed.includes('holiday-cache-dataset-v1:'));assert(changed.includes('quality.datasetVersion !== import.meta.env.VITE_HOLIDAY_DATASET_VERSION'));assert(changed.includes("status: 'unavailable'"));
});
test('country list reads only dataset, failure is 503 and no-store',()=>{
 const changed=transform('worker/country-list.js','');assert(changed.includes('loadDatasetCountries'));assert(changed.includes('ok?200:503'));assert(changed.includes('no-store'));assert(!changed.includes('fetchSupportedCountries'));
});
test('unknown H1 revision anchor fails closed',()=>{assert.throws(()=>transform('worker/ics.js','unexpected source'),/anchor/);});
