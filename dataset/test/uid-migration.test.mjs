import { test } from 'vitest';
import assert from 'node:assert/strict';
import { verifyUidRevision, verifyInitialUidContinuity } from '../lib/uid-migration.mjs';
import { PUBLIC_SCHEMA, legacySubscriptionUid } from '../../shared/public-identity.js';
const uid = id => `${id}@global-holiday-calendar`;
const record = (id, icsUid = uid(id)) => ({ id, icsUid });
const snapshot = (rows, variants = []) => ({ manifest: { schema: PUBLIC_SCHEMA }, rowCount: rows.length,
  shards: new Map([['US/2027', new Map(rows.map(row => [row.id,row]))]]),
  regionalLedgers: new Map([['US/2027', { records: variants }]]) });
const decision = (extra = {}) => ({ country: 'US', fromId: 'old', expectedUid: uid('old'), action: 'transfer', toId: 'replacement',
  authority: 'Synthetic test authority', reason: 'Reviewed identity replacement in test only', reference: 'https://example.test/evidence', reviewedOn: '2027-01-01', ...extra });
const config = decisions => ({ schema: 'global-holiday-uid-reviews-v1', decisions });

test('stable identity keeps UID despite name and date changes, new variants get distinct UIDs', () => {
  const old = snapshot([record('old')],[{...record('old'),allocation:'retained'}]);
  const current = snapshot([{...record('old'),date:'2027-02-01',name:'New name'}],[{...record('old'),allocation:'retained'},{...record('new'),allocation:'new'}]);
  assert.deepEqual(verifyUidRevision(old,current),{schema:'global-holiday-uid-reviews-v1',preserved:1,transferred:0,retired:0,newAllocated:1,totalUnique:2,reviewCount:0,reviews:[]});
  assert.throws(()=>verifyUidRevision(old,snapshot([record('old',uid('changed'))])),/UID changed/);
});
test('one-to-one reviewed transfer only, no automatic name-based matching', () => {
  const old = snapshot([record('old')]);
  const current = snapshot([record('replacement',uid('old'))]);
  assert.throws(()=>verifyUidRevision(old,current),/unreviewed missing identity/);
  assert.equal(verifyUidRevision(old,current,config([decision()])).transferred,1);
  assert.throws(()=>verifyUidRevision(old,snapshot([record('replacement')]),config([decision()])),/invalid UID transfer/);
  assert.throws(()=>verifyUidRevision(old,snapshot([record('old')]),config([decision()])),/stale decision/);
});
test('retirement is explicit and the old UID cannot be reused', () => {
  const old = snapshot([record('old')]), review = decision({action:'retire'});delete review.toId;
  assert.equal(verifyUidRevision(old,snapshot([record('new')]),config([review])).retired,1);
  assert.throws(()=>verifyUidRevision(old,snapshot([record('new',uid('old'))]),config([review])),/retired UID reused/);
  assert.throws(()=>verifyUidRevision(old,snapshot([record('new')]),config([{...review,reference:'no evidence'}])),/invalid UID review/);
});
test('initial migration verifies every old subscription UID and refuses reuse', () => {
  const row={id:'old',name:'New Year',date:'2027-01-01'};
  const old={manifest:{schema:'global-holiday-dataset-v2'},rowCount:1,shards:new Map([['US/2027',new Map([[row.id,row]])]])};
  const migrated={id:'canonical',legacyId:row.id,icsUid:legacySubscriptionUid({...row,countryCode:'US'})};
  const current=snapshot([migrated],[{...migrated,allocation:'retained'},{...record('new'),allocation:'new'}]);
  assert.deepEqual(verifyInitialUidContinuity(old,current),{historicalPreserved:1,newAllocated:1,totalUnique:2});
  assert.throws(()=>verifyInitialUidContinuity(old,snapshot([{...migrated,icsUid:uid('changed')}],[])),/historical UID changed/);
  assert.throws(()=>verifyInitialUidContinuity(old,snapshot([migrated],[{...record('new',migrated.icsUid),allocation:'new'}])),/duplicate/);
});
