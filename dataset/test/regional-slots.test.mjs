import { test } from 'vitest';
import assert from 'node:assert/strict';
import { fixture, raw } from './regional-fixtures.mjs';

const make = claims => fixture('US',2027,['US','US/CA','US/NY'],claims);
const ca = f => f.regionalLedger.records.filter(row => row.sourceKey === 'shared-rule' && row.paths.includes('US/CA'));
const identity = row => [row.id,row.holidayKey,row.occurrenceId,row.icsUid,row.slot];

test('sibling-only date changes cannot renumber exact-path regional allocations', () => {
  const local = raw('US/CA','2027-02-02','shared-rule','California Day');
  const before = make([local,raw('US/NY','2027-02-03','shared-rule','New York Day')]);
  const after = make([local,raw('US/NY','2027-02-01','shared-rule','New York Day')]);
  assert.notEqual(ca(before)[0].candidateId,ca(after)[0].candidateId);
  assert.equal(ca(before)[0].allocation,'new');assert.equal(ca(after)[0].allocation,'new');
  assert.deepEqual(identity(ca(before)[0]),identity(ca(after)[0]));
  assert.equal(ca(after)[0].slot,1);
});

test('path slots count distinct dates per role, not sibling dates or legal types', () => {
  const claims = [raw('US/CA','2027-02-02','shared-rule','First'),
    raw('US/CA','2027-02-02','shared-rule','First bank','bank'),
    raw('US/CA','2027-02-04','shared-rule','Second'),
    raw('US/CA','2027-02-05','shared-rule','Substitute','public',true),
    raw('US/NY','2027-02-01','shared-rule','Sibling'),
    raw('US/NY','2027-02-03','shared-rule','Sibling again')];
  const rows = ca(make(claims));
  const first = rows.filter(row=>row.date==='2027-02-02');
  assert.equal(first.length,2);assert.equal(first[0].slot,1);assert.equal(first[1].slot,1);
  assert.equal(first[0].occurrenceId,first[1].occurrenceId);assert.notEqual(first[0].id,first[1].id);
  assert.equal(rows.find(row=>row.date==='2027-02-04').slot,2);
  assert.equal(rows.find(row=>row.role==='substitute').slot,1);
  assert.deepEqual(rows.map(identity),ca(make([...claims].reverse())).map(identity));
});
