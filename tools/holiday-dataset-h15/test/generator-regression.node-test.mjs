import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {generateCountryYear} from '../lib/generator.mjs';
import {canonicalType} from '../lib/contract.mjs';
import {createReleaseFixture} from './release-fixture.mjs';
// Regression tests for the PR #10 review findings. Engines are synthetic
// fixtures that reproduce the real date-holidays behaviours that were observed.
const row=(date,name,rule,extra={})=>({date:`${date} 00:00:00`,name,rule,type:'public',...extra});
function engine(states,regions,holidays){
  return class {
    constructor(country,state,region,opts){this.country=country;this.state=state;this.region=region;this.english=!!opts?.languages?.includes('en');}
    getCountries(){return {XX:'Testland'};}
    getStates(){return states;}
    getRegions(c,s){return regions[s];}
    getHolidays(y){return holidays({state:this.state,region:this.region,english:this.english,y});}
  };
}
const find=(c,name)=>c.holidays.find(h=>h.name===name);
test('national holiday is kept as nationwide when states replace the national rule set (SO)',()=>{
  const E=engine({A:'A',B:'B'},{},({state,y})=>state?[row(`${y}-05-01`,'Labour Day','05-01')]:[row(`${y}-01-01`,"New Year's Day",'01-01'),row(`${y}-05-01`,'Labour Day','05-01')]);
  const c=generateCountryYear(E,'XX',2027);
  const h=find(c,"New Year's Day");
  assert(h,'root-only holiday must not be dropped');
  assert.equal(h.global,true);assert.deepEqual(h.jurisdictions,['XX']);assert.deepEqual(h.subdivisionCodes,[]);
  assert(c.issues.some(i=>i.startsWith('national holiday absent in 2 region(s):')&&i.includes('XX/A,XX/B')));
  assert.equal(find(c,'Labour Day').global,true);
  assert(!c.issues.some(i=>i.includes('Labour')));
});
test('state-level holiday survives when one child region lacks it (BA/BIH)',()=>{
  const E=engine({S:'S'},{S:{W:'W',X:'X'}},({state,region,y})=>{
    const l=[row(`${y}-01-01`,"New Year's Day",'01-01')];
    if(state==='S'&&region!=='W')l.push(row(`${y}-11-25`,'Statehood Day','11-25'));
    return l;
  });
  const c=generateCountryYear(E,'XX',2027),h=find(c,'Statehood Day');
  assert(h);assert.equal(h.global,false);assert.deepEqual(h.jurisdictions,['XX/S']);assert.deepEqual(h.subdivisionCodes,['XX-S']);
  assert(c.issues.some(i=>i.startsWith('state holiday absent in region(s):')&&i.includes('XX/S/W')));
});
test('state that only has the holiday in some regions lists those regions',()=>{
  const E=engine({S:'S'},{S:{W:'W',X:'X'}},({region,y})=>[row(`${y}-01-01`,"New Year's Day",'01-01'),...(region==='X'?[row(`${y}-03-03`,'Local Day','03-03')]:[])]);
  const h=find(generateCountryYear(E,'XX',2027),'Local Day');
  assert.deepEqual(h.jurisdictions,['XX/S/X']);assert.deepEqual(h.subdivisionCodes,[]);
});
test('holiday without an English name falls back to the local name instead of failing the country-year (CH)',()=>{
  const E=engine({},{},({english,y})=>[row(`${y}-01-01`,"New Year's Day",'01-01'),...(english?[]:[row(`${y}-12-26`,'Saint-Etienne','12-26')])]);
  const c=generateCountryYear(E,'XX',2016);
  assert.equal(c.status,'candidate');
  const h=find(c,'Saint-Etienne');assert(h);assert.equal(h.localName,'Saint-Etienne');
  assert(c.issues.some(i=>i.startsWith('no English name, local name used:')));
});
test('English event with no local counterpart still fails closed',()=>{
  const E=engine({},{},({english,y})=>[row(`${y}-01-01`,'Test',english?'a':'b')]);
  assert.throws(()=>generateCountryYear(E,'XX',2027),/unmatched/);
});
test('regional rename of a national holiday does not demote it to regional (US MLK)',()=>{
  const E=engine({A:'A',B:'B',C:'C'},{},({state,y})=>[row(`${y}-01-18`,state==='B'?'MLK / Lee Day':'Martin Luther King Jr. Day','3rd monday in January')]);
  const c=generateCountryYear(E,'XX',2027),h=find(c,'Martin Luther King Jr. Day');
  assert.equal(h.global,true);assert.deepEqual(h.jurisdictions,['XX']);
  assert.equal(h.localNameVariants['XX/B'],'MLK / Lee Day');
  assert(!c.issues.some(i=>i.startsWith('national holiday absent')),'a rename is not an omission');
  assert.equal(find(c,'MLK / Lee Day').global,false);
});
test('national holiday omitted by some states stays nationwide and the omission is reported (US Columbus Day)',()=>{
  const E=engine({A:'A',B:'B'},{},({state,y})=>state==='B'?[row(`${y}-01-01`,"New Year's Day",'01-01')]:[row(`${y}-10-11`,'Columbus Day','2nd monday in October'),row(`${y}-01-01`,"New Year's Day",'01-01')]);
  const c=generateCountryYear(E,'XX',2027);
  assert.equal(find(c,'Columbus Day').global,true);
  assert(c.issues.some(i=>i.startsWith('national holiday absent in 1 region(s):')&&i.endsWith('XX/B')));
});
test('conflicting classification is deterministic and national classification wins',()=>{
  const E=engine({A:'A',B:'B',C:'C'},{},({state,y})=>[row(`${y}-01-01`,"New Year's Day",'01-01'),row(`${y}-02-15`,'Anthony Day','02-15',{type:state?'public':'observance'})]);
  const c=generateCountryYear(E,'XX',2027),h=find(c,'Anthony Day');
  assert.equal(h.providerType,'observance');assert.equal(h.scope,'extended');
  assert(c.issues.some(i=>i.startsWith('classification conflict:')&&i.includes('kept observance')));
  assert.deepEqual(generateCountryYear(E,'XX',2027),c);
});
test('without a national row the classification shared by most paths wins, then public',()=>{
  const E=engine({A:'A',B:'B',C:'C'},{},({state,y})=>state?[row(`${y}-02-15`,'Regional Day','02-15',{type:state==='A'?'observance':'public'}),row(`${y}-01-01`,"New Year's Day",'01-01')]:[row(`${y}-01-01`,"New Year's Day",'01-01')]);
  const h=find(generateCountryYear(E,'XX',2027),'Regional Day');
  assert.equal(h.providerType,'public');assert.deepEqual(h.jurisdictions,['XX/A','XX/B','XX/C']);
});
test('bank days are provider-typed but not scope=public (JP Jan 2/3, Dec 31)',()=>{
  assert.equal(canonicalType('public'),'public');
  assert.notEqual(canonicalType('bank'),'public');
  const E=engine({},{},({y})=>[row(`${y}-01-01`,"New Year's Day",'01-01'),row(`${y}-01-02`,'January 2nd','01-02',{type:'bank'})]);
  const h=find(generateCountryYear(E,'XX',2027),'January 2nd');
  assert.equal(h.providerType,'bank');assert.equal(h.scope,'extended');assert.equal(h.type,'observance');
});
test('check.mjs does not depend on the caller working directory',()=>{
  const r=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/check.mjs',import.meta.url))],{cwd:tmpdir(),encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
});
test('release.mjs: a blocked run leaves no staging directory and can be re-run',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'h15-release-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const fixture=await createReleaseFixture(dir);
  mkdirSync(join(dir,'out.staging')); // stale leftover from an earlier interrupted run
  for(let i=0;i<2;i++){
    const r=fixture.runRelease();
    assert.equal(r.status,2,r.stderr);
    assert(!existsSync(join(dir,'out.staging')));assert(!existsSync(join(dir,'out')));
    const gaps=JSON.parse(readFileSync(join(dir,'out.BLOCKED.json'),'utf8'));
    assert.equal(gaps.length,56*21);
    assert(gaps.every(g=>g.reason.includes('ENOENT')&&g.reason.includes('/reviews/')), 'every gap must be a deliberately missing shard review');
    assert(r.stderr.includes('out.BLOCKED.json'));
  }
});
test('release.mjs rejects a mismatched candidate-run approval before publishing',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'h15-release-provenance-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const fixture=await createReleaseFixture(dir);
  writeFileSync(fixture.licenseReviewFile,JSON.stringify({...fixture.licenseReview,candidateRun:{...fixture.licenseReview.candidateRun,auditSha256:'b'.repeat(64)}}));
  const r=fixture.runRelease();
  assert.equal(r.status,1,r.stderr);
  assert.match(r.stderr,/license review not bound to candidate run/);
  assert(!existsSync(join(dir,'out.staging')));assert(!existsSync(join(dir,'out')));assert(!existsSync(join(dir,'out.BLOCKED.json')));
});
