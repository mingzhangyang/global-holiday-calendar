import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateRegionalExpansion, regionalSpecialHints, summarizeRegionalExpansion } from '../lib/regional-official-evidence.mjs';
const evidence = JSON.parse(readFileSync(new URL('../config/regional-official-evidence.json',import.meta.url),'utf8'));
const scope = (region,year) => evidence.scopes.find(s=>s.path===`AU/${region}` && s.year===year);
const mutate = fn => {const data=structuredClone(evidence);fn(data);return data;};
const event = (s,k) => s.events.find(e=>e.key===k);
const special = (s,k) => s.exceptions.find(e=>e.key===k);

test('all six remaining AU paths for both years have separate diagnostic evidence',()=>{
  assert.equal(validateRegionalExpansion(evidence),true);
  assert.equal(evidence.scopes.length,12);
  assert.equal(evidence.scopes.reduce((n,s)=>n+s.events.length,0),150);
  assert.equal(evidence.scopes.reduce((n,s)=>n+s.exceptions.length,0),53);
  assert.ok(evidence.scopes.every(s=>s.comparisonPolicy==='diagnostic'));
});
test('reject missing or duplicate scope, original reviewed scope overlap and publication promotion',()=>{
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes.pop())),/incomplete/);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes.push(d.scopes[0]))),/overlapping/);
  assert.throws(()=>validateRegionalExpansion(evidence,[{...evidence.scopes[0],id:'prior-scope'}]),/overlapping/);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes[0].comparisonPolicy='reviewed')),/invalid/);
});
test('reject invalid civil dates, source references, duplicate keys and ambiguous time spans',()=>{
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes[0].events[0].date='2026-02-30')),/full-day/);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes[0].sourceIds=['missing'])),/scope/);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.sources.nt.url='http://nt.gov.au/')),/source/);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes[0].exceptions[0].key=d.scopes[0].events[0].key)),/special/);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes[0].exceptions[0].startLocal='00:00')),/interval/);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>d.scopes[0].events[0].startLocal='18:00')),/full-day/);
});
test('part-day holidays retain local clock times and are not statewide all-day claims',()=>{
  for (const year of [2026,2027]) {
    for (const region of ['NT','SA','QLD']) {
      const s=scope(region,year),e=special(s,'christmas-eve');
      assert.equal(e.kind,'part-day');assert.equal(e.startLocal,region==='QLD'?'18:00':'19:00');
      assert.equal(e.endLocal,'24:00');assert.equal(event(s,'christmas-eve'),undefined);
    }
    assert.equal(special(scope('QLD',year),'new-years-eve'),undefined);
    assert.equal(special(scope('SA',year),'new-years-eve').kind,'part-day');
    assert.equal(special(scope('NT',year),'new-years-eve').kind,'part-day');
  }
});
test('Anzac substitution differs from additional holidays and Tasmania Boxing Day is substitute-only',()=>{
  for (const region of ['NT','QLD']) {
    const s=scope(region,2027);
    assert.equal(event(s,'anzac'),undefined);assert.equal(event(s,'anzac-substitute').date,'2027-04-26');
  }
  for (const year of [2026,2027]) {
    const wa=scope('WA',year),tas=scope('TAS',year);
    assert.equal(event(wa,'anzac').date,`${year}-04-25`);
    assert.equal(event(wa,'anzac-additional').date,`${year}-04-${year===2026?'27':'26'}`);
    assert.equal(event(tas,'boxing'),undefined);assert.equal(event(tas,'boxing-substitute').date,`${year}-12-28`);
  }
  assert.equal(event(scope('VIC',2027),'anzac-additional'),undefined);
});
test('Tasmania 2026 legal transition does not backdate Easter Sunday',()=>{
  assert.equal(event(scope('TAS',2026),'easter-sunday'),undefined);
  assert.equal(event(scope('TAS',2027),'easter-sunday').date,'2027-03-28');
  assert.ok(scope('TAS',2027).sourceIds.includes('tas-law'));
  assert.equal(special(scope('TAS',2027),'easter-tuesday').kind,'sector-only');
  assert.equal(event(scope('TAS',2027),'easter-tuesday'),undefined);
});
test('local alternatives and unannounced dates never appear as statewide full-day claims',()=>{
  for(const year of [2026,2027]) {
    assert.equal(special(scope('VIC',year),'melbourne-cup').kind,'local-substitution');
    assert.equal(event(scope('VIC',year),'melbourne-cup'),undefined);
    assert.equal(special(scope('WA',year),'king').kind,'local-substitution');
    assert.equal(event(scope('WA',year),'king'),undefined);
    assert.equal(event(scope('WA',year),'easter-saturday'),undefined);
    assert.equal(special(scope('QLD',year),'brisbane-show').kind,'local-only');
  }
  assert.equal(special(scope('VIC',2027),'afl').date,null);
  assert.equal(special(scope('WA',2027),'regional-king').date,null);
  assert.throws(()=>validateRegionalExpansion(mutate(d=>{d.scopes.find(s=>s.path==='AU/VIC'&&s.year===2027).exceptions.find(e=>e.key==='afl').date='2027-09-24';})),/special/);
});
test('special hints retain all same-date candidates without changing or certifying raw claims',()=>{
  const s=scope('NT',2026),rows=[{id:'one',date:'2026-12-24',name:'Christmas Eve',role:'nominal'},
    {id:'two',date:'2026-12-24',name:'Other event',role:'nominal'}];
  const original=structuredClone(rows);
  const hints=regionalSpecialHints(s,rows,null);
  const eve=hints.find(e=>e.key==='christmas-eve');
  assert.deepEqual(eve.engineDateCandidates,rows);assert.equal(eve.ledgerDateCandidates,null);
  assert.deepEqual(rows,original);
  assert.deepEqual(regionalSpecialHints(s,rows,[]).find(e=>e.key==='christmas-eve').ledgerDateCandidates,[]);
  const pending=regionalSpecialHints(scope('VIC',2027),rows,rows).find(e=>e.key==='afl');
  assert.deepEqual(pending.engineDateCandidates,[]);assert.deepEqual(pending.ledgerDateCandidates,[]);
});
test('summary keeps missing, extra and ambiguous separate; replay cannot claim published comparisons',()=>{
  const comparison={matched:[{}],missing:[{}],extra:[{},{}],ambiguous:[{}]};
  const s={officialEvents:[{}],specialClaims:[{kind:'pending-date'}],engineComparison:comparison,publishedComparison:null};
  const r=summarizeRegionalExpansion([s]);
  assert.deepEqual(r.engine,{matched:1,missing:1,extra:2,ambiguous:1});
  assert.equal(r.pendingDates,1);assert.equal(r.publishedComparisons,0);assert.equal(r.regionalLedger,null);
  const published={...s,publishedComparison:{comparison}};
  assert.throws(()=>summarizeRegionalExpansion([s,published]),/partial/);
  assert.deepEqual(summarizeRegionalExpansion([published]).regionalLedger,r.engine);
});

test('reviewed full-day promotion can coexist with the unchanged diagnostic archive',()=>{
  const reviewed = JSON.parse(readFileSync(new URL('../config/official-evidence.json',import.meta.url),'utf8')).scopes;
  assert.equal(validateRegionalExpansion(evidence,reviewed),true);
  for(const [region,year] of [['QLD',2026],['QLD',2027],['TAS',2027]]) {
    const original=scope(region,year),match=reviewed.find(s=>s.id===original.id);
    assert.equal(match.comparisonPolicy,'reviewed');
    const change=structuredClone(reviewed);
    change.find(s=>s.id===original.id).events[0].date=year+'-01-02';
    assert.throws(()=>validateRegionalExpansion(evidence,change),/overlapping/);
  }
  const same=reviewed.find(s=>s.path==='AU/QLD'&&s.year===2026);
  assert.throws(()=>validateRegionalExpansion(evidence,[{...same,sourceIds:['other']}]),/overlapping/);
  assert.throws(()=>validateRegionalExpansion(evidence,[same,{...same,id:'another-scope'}]),/overlapping/);
});
