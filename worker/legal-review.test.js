import { test } from 'vitest';
import assert from 'node:assert/strict';
import { handleLegalReview } from './legal-review.js';

const url = 'https://example.test/api/holidays/legal-review?country=US&jurisdiction=US%2FMD&regionMode=rule-predicted&calendarBasis=regional-legal-definition&year=';
test('legal preview exposes bounded evidence only, not publishable events or identities', async () => {
  for (const year of [2026,2027]) {
    const response = handleLegalReview(new Request(url + year));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const data = await response.json();
    assert.equal(data.year, year);
    assert.equal(data.state, 'diagnostic-only');
    assert.equal(data.coverage, 'enumerated-only');
    assert.equal(data.designationStatus, 'open-review');
    assert.equal(data.events.length, year === 2026 ? 17 : 16);
    assert.equal(data.events.filter(row => row.dateDisagreement).length, year === 2026 ? 1 : 2);
    assert(data.events.some(row => row.key === 'maryland-day'));
    assert(data.events.every(row => !('icsUid' in row) && !('id' in row)));
    assert(!('holidays' in data) && !('qualityByCountry' in data));
  }
});
test('legal review rejects mismatched scope, duplicates, unreviewed years and paths', () => {
  for (const invalid of [url+'2026&scope=public',url+'2026&calendarBasis=regional-legal-definition',url+'2026&year=2027',
    (url+'2026').replace('country=US','country=GB'),(url+'2026').replace('regionMode=rule-predicted&','')]) {
    assert.equal(handleLegalReview(new Request(invalid)).status,400);
  }
  for (const unavailable of [url+'2028',(url+'2026').replace('US%2FMD','US%2FVA')]) {
    assert.equal(handleLegalReview(new Request(unavailable)).status,404);
  }
  assert.equal(handleLegalReview(new Request(url+'2026',{method:'POST'})).status,405);
});

test('D5 keeps additional designation candidates outside the existing legal preview event array',async()=>{
 for(const year of [2026,2027]){
  const response=handleLegalReview(new Request(url+year));assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.designationStatus,'open-review');
  assert(!data.events.some(e=>e.nominalDate==='2026-12-24'||e.nominalDate==='2027-12-31'));
  assert(data.sources.some(s=>s.id==='md-court-rule'));
  assert(data.sources.some(s=>s.id==='md-bank-law'));
  assert(!('holidays' in data)&&!('qualityByCountry' in data));
 }
});
