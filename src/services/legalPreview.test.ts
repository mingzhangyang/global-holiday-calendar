import { test } from 'vitest';
import assert from 'node:assert/strict';
import evidence from '../../dataset/config/us-legal-review.json';
import { fetchLegalPreview } from './legalPreview';

function payload(year: number) {
  const scope = evidence.scopes.find(entry => entry.year === year)!;
  const events = scope.events.map(row => {
    const date = new Date(row.nominalDate + 'T00:00:00Z');
    if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate() + 1);
    const statuteDate = date.toISOString().slice(0, 10);
    return { key: row.key, clause: row.clause, name: row.name, nominalDate: row.nominalDate,
      statuteDate, manualDate: row.manualDate, dateDisagreement: statuteDate !== row.manualDate };
  });
  const sources = scope.sourceIds.map(id => ({ id, ...evidence.sources[id as keyof typeof evidence.sources] }));
  return { schema: 'global-holiday-legal-preview-v1', revision: evidence.revision, countryCode: 'US',
    jurisdiction: 'US/MD', year, calendarBasis: 'regional-legal-definition', state: 'diagnostic-only',
    coverage: 'enumerated-only', designationStatus: 'open-review', checkedOn: evidence.checkedOn, events, sources };
}
async function withPayload(value: unknown, run: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.equal(new URL(String(input), 'https://example.test').pathname, '/api/holidays/legal-review');
    assert.equal(init?.cache, 'no-store');
    return new Response(JSON.stringify(value));
  };
  try { await run(); } finally { globalThis.fetch = original; }
}

test('legal preview contains only bounded dates and evidence references', async () => {
  for (const year of [2026,2027]) {
    const data = payload(year);
    await withPayload(data, async () => {
      const preview = await fetchLegalPreview(year);
      assert.equal(preview.events.length, year === 2026 ? 17 : 16);
      assert(preview.events.some(row => row.name === 'Maryland Day'));
      assert(preview.events.every(row => !('id' in row) && !('icsUid' in row)));
      assert.equal(preview.events.filter(row => row.dateDisagreement).length, year === 2026 ? 1 : 2);
    });
  }
  await assert.rejects(fetchLegalPreview(2028));
});
test('legal preview rejects substituted year, official status, unsafe source or fabricated dates and identities', async () => {
  const good = payload(2026);
  for (const bad of [
    { ...good, year: 2027 }, { ...good, jurisdiction: 'US/VA' }, { ...good, coverage: 'complete' },
    { ...good, designationStatus: 'complete' }, { ...good, holidays: [] },
    { ...good, sources: [{ ...good.sources[0], url: 'javascript:alert(1)' }, ...good.sources.slice(1)] },
    { ...good, events: good.events.slice(1) },
    { ...good, events: [{ ...good.events[0], icsUid: 'invented' }, ...good.events.slice(1)] },
    { ...good, events: [{ ...good.events[0], statuteDate: '2026-01-03', manualDate: '2026-01-03' }, ...good.events.slice(1)] }
  ]) {
    await withPayload(bad, async () => { await assert.rejects(fetchLegalPreview(2026)); });
  }
});
