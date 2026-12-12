import { test } from 'vitest';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../lib/contract.mjs';
import assert from 'node:assert/strict';
import { verifyUidRevision, verifyInitialUidContinuity } from '../lib/uid-migration.mjs';
import { PUBLIC_SCHEMA, legacySubscriptionUid } from '../../shared/public-identity.js';
const legacy = { id:'old', name:'Old', date:'2027-01-01' };
const uid = id => id === 'old' ? legacySubscriptionUid({...legacy,countryCode:'US'}) : `${id}@global-holiday-calendar`;
const record = (id, icsUid = uid(id)) => ({ id, legacyId:id, icsUid });
const snapshot = (rows, variants = []) => ({ manifest: { schema: PUBLIC_SCHEMA }, rowCount: rows.length,
  shards: new Map([['US/2027', new Map(rows.map(row => [row.id,row]))]]),
  regionalLedgers: new Map([['US/2027', { records: variants }]]) });
const v2 = row => ({manifest:{schema:'global-holiday-dataset-v2'},rowCount:1,shards:new Map([['US/2027',new Map([[row.id,row]])]])});
const genesis = before => verifyInitialUidContinuity(v2(legacy),before).uidHistory;
const decision = (extra = {}) => ({ country: 'US', fromId: 'old', expectedUid: uid('old'), action: 'transfer', toId: 'replacement',
  authority: 'Synthetic test authority', reason: 'Reviewed identity replacement in test only', reference: 'https://example.test/evidence', reviewedOn: '2027-01-01', ...extra });
const config = (decisions, history) => ({ schema: 'global-holiday-uid-reviews-v1', decisions,
  previousHistorySha256: createHash('sha256').update(canonicalJson(history)).digest('hex') });
const revise = (before, after, decisions, history) => verifyUidRevision(before,after,config(decisions,history),history);

test('stable identity keeps UID despite name and date changes, new variants get distinct UIDs', () => {
  const old = snapshot([record('old')],[{...record('old'),allocation:'retained'}]);
  const current = snapshot([{...record('old'),date:'2027-02-01',name:'New name'}],[{...record('old'),allocation:'retained'},{...record('new'),allocation:'new'}]);
  const result = revise(old,current,[],genesis(old));
  const {uidHistory,uidHistorySha256,...counts} = result;
  assert.match(uidHistorySha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(counts,{schema:'global-holiday-uid-reviews-v1',preserved:1,transferred:0,retired:0,newAllocated:1,totalUnique:2,reviewCount:0,reviews:[]});
  assert.deepEqual(uidHistory.retired,[]);
  assert.throws(()=>revise(old,snapshot([record('old',uid('changed'))]),[],genesis(old)),/UID changed/);
});
test('one-to-one reviewed transfer only, no automatic name-based matching', () => {
  const old = snapshot([record('old')]);
  const current = snapshot([record('replacement',uid('old'))]), history = genesis(old);
  assert.throws(()=>revise(old,current,[],history),/unreviewed missing identity/);
  assert.equal(revise(old,current,[decision()],history).transferred,1);
  assert.throws(()=>revise(old,snapshot([record('replacement')]),[decision()],history),/invalid UID transfer/);
  assert.throws(()=>revise(old,snapshot([record('old')]),[decision()],history),/stale decision/);
});
test('retirement is explicit and the old UID cannot be reused', () => {
  const old = snapshot([record('old')]), review = decision({action:'retire'});delete review.toId;
  const history = genesis(old);
  assert.equal(revise(old,snapshot([record('new')]),[review],history).retired,1);
  assert.throws(()=>revise(old,snapshot([record('new',uid('old'))]),[review],history),/retired UID reused/);
  assert.throws(()=>revise(old,snapshot([record('new')]),[{...review,reference:'no evidence'}],history),/invalid UID review/);
});
test('A -> B -> C -> D persists tombstones and rejects a retired UID or identity', () => {
  const a = snapshot([record('old')]), review = decision({action:'retire'});delete review.toId;
  const b = snapshot([record('new')]);
  const hA = genesis(a), hB = revise(a,b,[review],hA).uidHistory;
  assert.deepEqual(hB.retired,[review]);
  assert.throws(()=>verifyUidRevision(b,b,config([],hB)),/approved UID history/);
  assert.throws(()=>revise(b,b,[],hA),/approved UID history/);
  assert.throws(()=>revise(b,snapshot([record('new'),record('unrelated',uid('old'))]),[],hB),/retired identity or UID reused/);
  assert.throws(()=>revise(b,snapshot([record('new'),record('old',uid('fresh'))]),[],hB),/retired identity or UID reused/);
  assert.throws(()=>revise(b,b,[review],hB),/stale or unknown/);
  const c = snapshot([record('new'),record('another')]);
  const hC = revise(b,c,[],JSON.parse(JSON.stringify(hB))).uidHistory;
  assert.deepEqual(hC.retired,[review]);
  assert.notEqual(hC.previousHistorySha256,hB.previousHistorySha256);
  assert.throws(()=>revise(c,snapshot([record('new'),record('another')],[{...record('regional',uid('old')),allocation:'new'}]),[],hC),/retired identity or UID reused/);
  const second = decision({fromId:'another',expectedUid:uid('another'),action:'retire'});delete second.toId;
  const hD = revise(c,b,[second],hC).uidHistory;
  assert.deepEqual(new Set(hD.retired.map(x=>x.expectedUid)),new Set([uid('old'),uid('another')]));
  // B and D have identical live allocations; the approved receipt pin must
  // still reject substituting the older B history with fewer tombstones.
  assert.equal(hB.snapshotSha256,hD.snapshotSha256);
  assert.throws(()=>verifyUidRevision(b,b,config([],hD),hB),/history digest mismatch/);
  assert.throws(()=>verifyUidRevision(b,b,config([],hD),{...hD,retired:[]}),/history digest mismatch/);
  assert.throws(()=>revise(b,snapshot([record('new'),record('yet-another',uid('another'))]),[],hD),/retired identity or UID reused/);
});
test('initial migration verifies every old subscription UID and refuses reuse', () => {
  const row={id:'old',name:'New Year',date:'2027-01-01'};
  const old=v2(row);
  const migrated={id:'canonical',legacyId:row.id,icsUid:legacySubscriptionUid({...row,countryCode:'US'})};
  const current=snapshot([migrated],[{...migrated,allocation:'retained'},{...record('new'),allocation:'new'}]);
  const {uidHistory,uidHistorySha256,...counts} = verifyInitialUidContinuity(old,current);
  assert.match(uidHistorySha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(counts,{historicalPreserved:1,newAllocated:1,totalUnique:2});
  assert.deepEqual(uidHistory.retired,[]);assert.equal(uidHistory.previousHistorySha256,null);
  assert.match(uidHistory.snapshotSha256,/^[a-f0-9]{64}$/);
  assert.throws(()=>verifyInitialUidContinuity(old,snapshot([{...migrated,icsUid:uid('changed')}],[])),/historical UID changed/);
  assert.throws(()=>verifyInitialUidContinuity(old,snapshot([migrated],[{...record('new',migrated.icsUid),allocation:'new'}])),/duplicate/);
});

// A transfer vacates an ID but does not retire its live subscription UID.
test('A -> B -> C -> D reserves transferred-away IDs across chained transfers and retirement', () => {
  const a = snapshot([record('old')]);
  const b = snapshot([record('replacement',uid('old'))]);
  const first = decision();
  const hB = revise(a,b,[first],genesis(a)).uidHistory;
  assert.deepEqual(hB.transferredSources,[first]);
  assert.deepEqual(hB.retired,[]);
  assert.equal(revise(b,b,[],hB).preserved,1);
  assert.throws(()=>revise(b,snapshot([record('replacement',uid('old')),record('old',uid('fresh'))]),[],hB),/transferred identity reused/);
  assert.throws(()=>revise(b,snapshot([record('replacement',uid('old'))],[{...record('old',uid('fresh')),allocation:'new'}]),[],hB),/transferred identity reused/);
  const reversal = decision({fromId:'replacement',toId:'old'});
  assert.throws(()=>revise(b,a,[reversal],hB),/transferred identity reused/);
  const c = snapshot([record('third',uid('old'))]);
  const second = decision({fromId:'replacement',toId:'third'});
  const hC = revise(b,c,[second],hB).uidHistory;
  assert.deepEqual(hC.transferredSources,[first,second]);
  assert.deepEqual(hC.retired,[]);
  for (const id of ['old','replacement']) {
    assert.throws(()=>revise(c,snapshot([record('third',uid('old')),record(id,uid('fresh'))]),[],hC),/transferred identity reused/);
  }
  const retire = decision({fromId:'third',action:'retire'});delete retire.toId;
  const d = snapshot([record('new')]);
  const hD = revise(c,d,[retire],hC).uidHistory;
  assert.deepEqual(hD.transferredSources,[first,second]);
  assert.deepEqual(hD.retired,[retire]);
  assert.equal(revise(d,d,[],hD).preserved,1);
  assert.throws(()=>revise(d,snapshot([record('new'),record('old',uid('fresh'))]),[],hD),/transferred identity reused/);
  assert.throws(()=>revise(d,snapshot([record('new'),record('unrelated',uid('old'))]),[],hD),/retired identity or UID reused/);
  assert.throws(()=>verifyUidRevision(d,d,config([],hD),{...hD,transferredSources:[]}),/history digest mismatch/);
});

test('transfer history validates mandatory reservations, genesis and successor evidence', () => {
  const a = snapshot([record('old')]), b = snapshot([record('replacement',uid('old'))]);
  const initial = genesis(a);
  assert.equal(initial.schema,'global-holiday-uid-history-v2');
  assert.deepEqual(initial.transferredSources,[]);
  const hB = revise(a,b,[decision()],initial).uidHistory;
  const {transferredSources,...missing} = hB;
  assert.throws(()=>revise(b,b,[],missing),/approved UID history/);
  assert.throws(()=>revise(b,b,[],{...hB,schema:'global-holiday-uid-history-v1'}),/approved UID history/);
  assert.throws(()=>revise(b,b,[],{...hB,previousHistorySha256:null}),/invalid genesis/);
  assert.throws(()=>revise(b,b,[],{...hB,transferredSources:[...transferredSources,...transferredSources]}),/duplicate historical identity/);
  assert.throws(()=>revise(b,b,[],{...hB,transferredSources:[decision({fromId:'replacement',toId:'third'})]}),/transferred identity active/);
  assert.throws(()=>revise(b,b,[],{...hB,transferredSources:[decision({toId:'missing'})]}),/missing historical UID successor/);
  assert.throws(()=>revise(b,b,[],{...hB,transferredSources:[decision({toId:'third'}),decision({fromId:'third',toId:'old'})]}),/cyclic historical UID transfer/);
});
