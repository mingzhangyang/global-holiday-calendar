import { test } from 'vitest';
import assert from 'node:assert/strict';
import { compareScope, engineScopeRows, publishedScopeRows } from '../lib/official-evidence.mjs';
import { regionalScopeComparisons, summarizeRegionalExpansion } from '../lib/regional-official-evidence.mjs';

const scope = {id:'au-nt-2026',country:'AU',year:2026,path:'AU/NT',events:[
  {key:'new-year',date:'2026-01-01',aliases:['New Year'],engineRole:'nominal'},
  {key:'unique',date:'2026-01-02',aliases:['Unique'],engineRole:'nominal'},
  {key:'missing',date:'2026-01-03',aliases:['Missing'],engineRole:'nominal'}
]};
const id = n => `ev1-${String(n).repeat(64)}`;
const rows = [[1,'2026-01-01','New Year'],[2,'2026-01-01','New Year'],
  [3,'2026-01-02','Unique'],[4,'2026-01-04','Extra']];
const engine = engineScopeRows({country:scope.country,year:scope.year,jurisdictionInventory:[scope.path],
  records:rows.map(([n,date,name])=>({id:id(n),date,source:'date-holidays',providerType:'public',
    legalNature:'statutory',observedPaths:[scope.path],labels:[{name,paths:[scope.path]}],
    sourceKey:`source-${n}`,role:'nominal'})),
  migration:rows.map(([n])=>({candidateIds:[id(n)],publishedId:`legacy-${n}`,
    publishedUid:`legacy-${n}@example.test`,status:'matched',reasons:['fixture']}))},scope);
const ledger = publishedScopeRows({country:scope.country,year:scope.year,jurisdictionInventory:[scope.path],
  regionalLedger:{records:rows.map(([n,date,name])=>({id:`ledger-${n}`,date,paths:[scope.path],
    labels:[{name,paths:[scope.path]}],legalNature:'statutory',role:'nominal',icsUid:`uid-${n}@example.test`}))}},scope);

const roundTrip = value => JSON.parse(JSON.stringify(value));

test('regional diagnostic JSON retains ambiguous engine provenance and ledger UIDs',()=>{
  const original = structuredClone({engine,ledger});
  const result = roundTrip(regionalScopeComparisons(scope,engine,ledger));
  assert.equal(result.publishedComparison.layer,'regional-ledger-not-endpoint');
  for (const [comparison,selected] of [[result.engineComparison,engine],[result.publishedComparison.comparison,ledger]]) {
    assert.equal(comparison.ambiguous.length,1);
    const ambiguous = comparison.ambiguous[0];
    assert.equal(ambiguous.event.key,'new-year');
    assert.deepEqual(ambiguous.candidateIds,selected.slice(0,2).map(row=>row.id));
    assert.deepEqual(ambiguous.candidateRows,selected.slice(0,2));
    assert.deepEqual(comparison.matched.map(item=>item.row),[selected[2]]);
    assert.deepEqual(comparison.extra,[selected[3]]);
    assert.deepEqual(comparison.missing.map(event=>event.key),['missing']);
  }
  assert.deepEqual(result.engineComparison.ambiguous[0].candidateRows.map(row=>row.sourceKey),['source-1','source-2']);
  assert.deepEqual(result.engineComparison.ambiguous[0].candidateRows.map(row=>row.migration[0].legacyUid),
    ['legacy-1@example.test','legacy-2@example.test']);
  assert.deepEqual(result.publishedComparison.comparison.ambiguous[0].candidateRows.map(row=>row.icsUid),
    ['uid-1@example.test','uid-2@example.test']);
  assert.deepEqual({engine,ledger},original);
  const summary = summarizeRegionalExpansion([{...result,officialEvents:scope.events,specialClaims:[]}]);
  assert.deepEqual(summary.engine,{matched:1,missing:1,extra:1,ambiguous:1});
  assert.deepEqual(summary.regionalLedger,summary.engine);
});

test('reverse ambiguity preserves the shared row and does not change A/B1 or replay semantics',()=>{
  const shared = {...scope,events:[scope.events[0],{...scope.events[0],key:'other-claim'}]};
  const result = roundTrip(regionalScopeComparisons(shared,[engine[0]],null));
  assert.equal(result.publishedComparison,null);
  assert.equal(result.engineComparison.ambiguous.length,2);
  assert.ok(result.engineComparison.ambiguous.every(item=>item.candidateIds[0]===engine[0].id));
  for (const item of result.engineComparison.ambiguous) assert.deepEqual(item.candidateRows,[engine[0]]);
  assert.deepEqual(result.engineComparison.extra,[]);
  const legacy = roundTrip(compareScope(shared,[engine[0]]));
  assert.deepEqual(legacy.ambiguous,result.engineComparison.ambiguous.map(({event,candidateIds})=>({event,candidateIds})));
  assert.ok(legacy.ambiguous.every(item=>!Object.hasOwn(item,'candidateRows')));
  const empty = regionalScopeComparisons(scope,[],[]);
  assert.equal(empty.publishedComparison.comparison.missing.length,3);
  assert.deepEqual(empty.publishedComparison.comparison.ambiguous,[]);
});
