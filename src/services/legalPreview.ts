// Legal-review evidence is intentionally NOT Holiday data.
import { LEGAL_REVIEW_BASIS } from '../../shared/calendar-basis.js';
export interface LegalPreviewDate {
  key: string;
  clause: number;
  name: string;
  nominalDate: string;
  statuteDate: string;
  manualDate: string;
  dateDisagreement: boolean;
}
export interface LegalPreview {
  year: number;
  checkedOn: string;
  sources: { id: string; authority: string; document: string; url: string }[];
  events: LegalPreviewDate[];
}

function validDate(value: unknown, year?: number): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value &&
    (year === undefined || date.getUTCFullYear() === year);
}
function shiftDate(value: string, days: number): string {
  const date = new Date(value + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
function secureLink(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export async function fetchLegalPreview(year: number, signal?: AbortSignal): Promise<LegalPreview> {
  if (year !== 2026 && year !== 2027) throw new Error('No reviewed legal evidence for this year');
  const params = new URLSearchParams({ country: 'US', jurisdiction: 'US/MD',
    regionMode: 'rule-predicted', calendarBasis: LEGAL_REVIEW_BASIS, year: String(year) });
  const response = await fetch('/api/holidays/legal-review?' + params, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Legal evidence unavailable');
  const data = await response.json();
  const count = year === 2026 ? 17 : 16;
  if (!data || data.schema !== 'global-holiday-legal-preview-v1' || !text(data.revision) ||
      data.countryCode !== 'US' || data.jurisdiction !== 'US/MD' || data.year !== year ||
      data.calendarBasis !== LEGAL_REVIEW_BASIS || data.state !== 'diagnostic-only' ||
      data.coverage !== 'enumerated-only' || data.designationStatus !== 'open-review' ||
      !validDate(data.checkedOn) || !Array.isArray(data.events) || data.events.length !== count ||
      !Array.isArray(data.sources) || !data.sources.length ||
      'holidays' in data || 'qualityByCountry' in data) throw new Error('Invalid legal evidence');
  const sourceIds = new Set<string>(), keys = new Set<string>(), clauses = new Set<number>();
  const sources: LegalPreview['sources'] = [];
  for (const source of data.sources) {
    if (!source || !text(source.id) || sourceIds.has(source.id) ||
        !text(source.authority) || !text(source.document) || !secureLink(source.url)) {
      throw new Error('Invalid legal evidence source');
    }
    sourceIds.add(source.id);
    sources.push({ id: source.id, authority: source.authority, document: source.document, url: source.url });
  }
  for (const id of ['md-general-provisions', 'md-manual-legal']) {
    if (!sourceIds.has(id)) throw new Error('Missing primary legal source');
  }
  const events: LegalPreviewDate[] = [];
  for (const row of data.events) {
    if (!row || !text(row.key) || keys.has(row.key) || !Number.isInteger(row.clause) ||
        row.clause < 1 || row.clause > count || clauses.has(row.clause) || !text(row.name) ||
        !validDate(row.nominalDate, year) || !validDate(row.statuteDate, year) ||
        !validDate(row.manualDate, year) || row.dateDisagreement !== (row.statuteDate !== row.manualDate) ||
        'icsUid' in row || 'id' in row || 'officialEvidence' in row) {
      throw new Error('Invalid legal evidence date');
    }
    const weekday = new Date(row.nominalDate + 'T00:00:00Z').getUTCDay();
    const statuteDate = weekday === 0 ? shiftDate(row.nominalDate, 1) : row.nominalDate;
    if (row.statuteDate !== statuteDate || (row.manualDate !== statuteDate &&
        (weekday !== 6 || row.manualDate !== shiftDate(row.nominalDate, -1)))) {
      throw new Error('Invalid legal observation rule');
    }
    keys.add(row.key);
    clauses.add(row.clause);
    events.push({ key: row.key, clause: row.clause, name: row.name, nominalDate: row.nominalDate,
      statuteDate: row.statuteDate, manualDate: row.manualDate, dateDisagreement: row.dateDisagreement });
  }
  return { year, checkedOn: data.checkedOn, sources, events: events.sort((a, b) => a.nominalDate.localeCompare(b.nominalDate) || a.clause - b.clause) };
}
