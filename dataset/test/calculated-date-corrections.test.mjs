import assert from 'node:assert/strict';
import { test } from 'vitest';
import { applyCalculatedDateCorrections, calculatedDateCorrections } from '../../shared/calculated-date-corrections.js';

function fixture(country, year, date) {
  const [id, source, before, after] = calculatedDateCorrections.shards[`${country}/${year}`].find(entry => entry[2] === date);
  return { row: { id, source, date: before, scope: 'extended', global: true, identity: {status: 'adopted'}, icsUid: `${id}@global-holiday-calendar` }, after };
}

test('2016 minor heat and Japanese seasonal dates retain the original UID', () => {
  for (const [country, year, oldDate, newDate] of [['CN',2016,'2016-07-06','2016-07-07'],['JP',2025,'2025-02-03','2025-02-02'],['JP',2026,'2026-03-18','2026-03-17'],['JP',2025,'2025-07-25','2025-07-19'],['JP',2026,'2026-07-25','2026-07-26'],['JP',2027,'2027-07-25','2027-07-21']]) {
    const {row, after} = fixture(country,year,oldDate);
    const result = applyCalculatedDateCorrections([row],country,year)[0];
    assert.equal(after,newDate);
    assert.equal(result.date,newDate);
    assert.equal(result.icsUid,row.icsUid);
    assert.equal(result.id,row.id);
    assert.equal(result.verification,'rule-predicted');
    assert.equal(row.date,oldDate);
  }
});

test('do not modify other country-years, public holidays, or unmatched raw dates', () => {
  const {row} = fixture('CN',2016,'2016-07-06');
  const pub = {...row,scope:'public'};
  const stale = {...row,date:'2016-07-05'};
  assert.deepEqual(applyCalculatedDateCorrections([pub],'CN',2016),[pub]);
  const regional = {...row,global:false};
  assert.deepEqual(applyCalculatedDateCorrections([regional],'CN',2016),[regional]);
  assert.equal(applyCalculatedDateCorrections([row],'JP',2016)[0].date,row.date);
  assert.equal(applyCalculatedDateCorrections([row],'CN',2017)[0].date,row.date);
  assert.equal(applyCalculatedDateCorrections([stale],'CN',2016)[0].date,stale.date);
  assert.equal(applyCalculatedDateCorrections([{...row,identity:{status:'needs-review'}}],'CN',2016)[0].date,row.date);
});

test('astronomical dates use the representative local civil day', () => {
  const {row} = fixture('FJ',2026,'2026-03-20');
  const result = applyCalculatedDateCorrections([row],'FJ',2026)[0];
  assert.equal(result.date,'2026-03-21');
  assert.equal(result.icsUid,row.icsUid);
});
