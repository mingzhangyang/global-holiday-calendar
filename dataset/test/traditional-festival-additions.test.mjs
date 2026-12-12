import assert from 'node:assert/strict';
import { test } from 'vitest';
import { applyTraditionalFestivalAdditions } from '../../shared/traditional-festival-additions.js';

test('fills only the documented Indian cultural dates without changing raw public rows', () => {
  const raw = [{id:'existing',icsUid:'existing@global-holiday-calendar',name:'New Year',date:'2027-01-01',scope:'public'}];
  const copy = structuredClone(raw);
  const expected = {2025:['2025-03-14','2025-10-20'],2026:['2026-03-04','2026-11-08'],2027:['2027-03-23','2027-10-29']};
  const seen = new Set();
  for (const [year,dates] of Object.entries(expected)) {
    const added = applyTraditionalFestivalAdditions([], 'IN', Number(year));
    assert.deepEqual(added.map(r=>r.date),dates);
    for (const row of added) {
      assert.equal(row.scope,'extended'); assert.equal(row.legalNature,'none');
      assert.equal(row.verification,'rule-predicted'); assert.equal(row.source,'traditional-festival-reference');
      assert.match(row.icsUid,/^ev1-[a-f0-9]{64}@global-holiday-calendar$/);
      assert(!seen.has(row.icsUid)); seen.add(row.icsUid);
    }
  }
  assert.deepEqual(applyTraditionalFestivalAdditions(raw,'IN',2027).filter(r=>r.scope==='public'),raw);
  assert.deepEqual(raw,copy);
  assert.strictEqual(applyTraditionalFestivalAdditions(raw,'IN',2028),raw);
  assert.strictEqual(applyTraditionalFestivalAdditions(raw,'PK',2027),raw);
});

test('a later provider festival or allocation conflict fails closed rather than duplicating it', () => {
  const entry = applyTraditionalFestivalAdditions([],'IN',2027)[0];
  assert.throws(()=>applyTraditionalFestivalAdditions([{name:'Holi',id:'provider',icsUid:'provider@global-holiday-calendar'}],'IN',2027),/overlaps/);
  assert.throws(()=>applyTraditionalFestivalAdditions([{...entry,name:'Other'}],'IN',2027),/overlaps/);
  assert.throws(()=>applyTraditionalFestivalAdditions([{name:'Deepawali',id:'provider',icsUid:'provider@global-holiday-calendar'}],'IN',2027),/overlaps/);
});
