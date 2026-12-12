import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateRegionalExpansion, regionalSpecialHints } from '../lib/regional-official-evidence.mjs';
const read = path => JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const au = read('../config/regional-official-evidence.json');
const eu = read('../config/european-regional-evidence.json');
const scope = (path,year) => eu.scopes.find(s=>s.path===path && s.year===year);
const event = (s,k) => s.events.find(e=>e.key===k);
const special = (s,k) => s.exceptions.find(e=>e.key===k);
const mutate = fn => { const data=structuredClone(eu); fn(data); return data; };
const validate = data => validateRegionalExpansion(data,au.scopes,'europe');

test('all 16 German states and 10 French provider paths for both years are diagnostic, separate from AU',()=>{
  assert.equal(validate(eu),true);
  assert.equal(validateRegionalExpansion(au),true);
  assert.equal(eu.scopes.length,52);
  assert.equal(eu.scopes.filter(s=>s.country==='DE').length,32);
  assert.equal(eu.scopes.filter(s=>s.country==='FR').length,20);
  assert.equal(eu.scopes.reduce((n,s)=>n+s.events.length,0),588);
  assert.equal(eu.scopes.reduce((n,s)=>n+s.exceptions.length,0),14);
  assert.equal(Object.keys(eu.sources).length,13);
  assert.ok(eu.scopes.every(s=>s.comparisonPolicy==='diagnostic'));
});
test('fixed profile rejects incomplete, duplicate, foreign, national or promoted scopes',()=>{
  assert.throws(()=>validateRegionalExpansion(eu),/scope/);
  assert.throws(()=>validateRegionalExpansion(eu,[],'unknown'),/profile/);
  assert.throws(()=>validate(mutate(d=>d.scopes.pop())),/incomplete/);
  assert.throws(()=>validate(mutate(d=>d.scopes.push(d.scopes[0]))),/overlapping/);
  assert.throws(()=>validate(mutate(d=>d.scopes[0].country='FR')),/scope/);
  assert.throws(()=>validate(mutate(d=>d.scopes[0].path='DE')),/scope/);
  assert.throws(()=>validate(mutate(d=>d.scopes[0].path='DE/BY/A')),/scope/);
  assert.throws(()=>validate(mutate(d=>d.scopes[0].comparisonPolicy='reviewed')),/scope/);
  assert.throws(()=>validateRegionalExpansion(eu,[eu.scopes[0]],'europe'),/overlapping/);
});
test('Brandenburg Sunday holidays are statutory, not automatically substituted or generalized',()=>{
  for(const y of [2026,2027]) {
    const a=y===2026;
    assert.equal(event(scope('DE/BB',y),'easter-sunday').date,`${y}-${a?'04-05':'03-28'}`);
    assert.equal(event(scope('DE/BB',y),'pentecost').date,`${y}-${a?'05-24':'05-16'}`);
    assert.equal(event(scope('DE/BE',y),'easter-sunday'),undefined);
    assert.ok(scope('DE/BB',y).events.every(e=>e.role==='nominal'));
  }
});
test('Bavarian census applicability and Augsburg festival are not statewide; Saarland Assumption is',()=>{
  for(const y of [2026,2027]) {
    const by=scope('DE/BY',y);
    assert.equal(event(by,'assumption'),undefined);
    assert.equal(special(by,'assumption').kind,'local-only');
    assert.match(special(by,'assumption').applicability,/2022 census/);
    assert.equal(special(by,'augsburg-peace').date,`${y}-08-08`);
    assert.equal(event(by,'augsburg-peace'),undefined);
    assert.equal(event(scope('DE/SL',y),'assumption').date,`${y}-08-15`);
  }
});
test('Corpus Christi is statewide only in the applicable six states, not Saxony or Thuringia',()=>{
  for(const y of [2026,2027]) {
    const expected=['BW','BY','HE','NW','RP','SL'];
    assert.deepEqual(eu.scopes.filter(s=>s.country==='DE'&&s.year===y&&event(s,'corpus-christi')).map(s=>s.path.slice(3)).sort(),expected);
    for(const r of ['SN','TH'])assert.equal(special(scope(`DE/${r}`,y),'corpus-christi').kind,'local-only');
  }
});
test('regional German holidays, bank business closures and Berlin one-off dates remain distinct',()=>{
  for(const y of [2026,2027]) {
    for(const r of ['BE','MV'])assert.equal(event(scope(`DE/${r}`,y),'women').date,`${y}-03-08`);
    assert.equal(event(scope('DE/TH',y),'children').date,`${y}-09-20`);
    assert.equal(event(scope('DE/SN',y),'prayer').date,`${y}-11-${y===2026?'18':'17'}`);
    assert.ok(scope('DE/BE',y).events.every(e=>!['05-08','06-17','12-24','12-31'].includes(e.date.slice(5))));
  }
});
test('Alsace-Moselle second Christmas day is general, Good Friday is conditional and not a national claim',()=>{
  for(const y of [2026,2027])for(const r of ['57','67','68']) {
    const s=scope(`FR/${r}`,y);
    assert.equal(event(s,'boxing').date,`${y}-12-26`);
    assert.equal(event(s,'good-friday'),undefined);
    assert.match(special(s,'good-friday').applicability,/Protestant church/);
    if(r==='57')assert.ok(s.sourceIds.includes('fr-am-commerce'));
  }
});
test('overseas abolition commemorations are exact provider paths, not national or interchangeable',()=>{
  const dates={BL:'10-09',GF:'06-10',GP:'05-27',MF:'05-27',MQ:'05-22',RE:'12-20',YT:'04-27'};
  for(const y of [2026,2027])for(const [r,md] of Object.entries(dates)) {
    const s=scope(`FR/${r}`,y);
    assert.equal(event(s,'abolition').date,`${y}-${md}`);
    assert.equal(event(s,'boxing'),undefined);
    assert.ok(s.sourceIds.includes('fr-overseas-law'));
    assert.match(s.scopeNote,/not adjudicated/);
  }
});
test('special-claim hints never erase same-date discrepancies or imply an available endpoint',()=>{
  const s=scope('DE/BY',2026),rows=[{id:'assumption',date:'2026-08-15',name:'Assumption',role:'nominal'}];
  const copy=structuredClone(rows);
  const hint=regionalSpecialHints(s,rows,null).find(e=>e.key==='assumption');
  assert.deepEqual(hint.engineDateCandidates,rows);
  assert.equal(hint.ledgerDateCandidates,null);
  assert.deepEqual(rows,copy);
  assert.throws(()=>validate(mutate(d=>{const s=d.scopes.find(s=>s.path==='DE/BY');s.events.push({...s.events[0],key:'assumption'});})),/special/);
});
