import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectCandidateRun} from '../lib/candidate-audit.mjs';
import {canonicalJson,sha256} from '../lib/contract.mjs';
import {createReleaseFixture} from './release-fixture.mjs';

const readJson = async path=>JSON.parse(await readFile(path,'utf8'));
test('approved official public correction is replayed and passes the actual release CLI; tampering fails closed',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'h15-correction-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const f=await createReleaseFixture(dir,{corrected:true,reviews:true});
  const inspect=()=>inspectCandidateRun({directory:f.directory,config:f.config,officialChecks:f.checks,expectedCommit:f.licenseReview.candidateRun.repoHead});
  const audit=await inspect();
  assert.equal(audit.releaseEligible,0);
  assert.equal(audit.gates.officialSamplesPass,true);
  const entry=audit.entries.find(e=>e.country==='US'&&e.year===2027);
  assert(entry.correction&&entry.public===4);
  const reviewPath=join(f.reviewDir,'US','2027.json');
  const reviewText=await readFile(reviewPath,'utf8'), review=JSON.parse(reviewText);
  // Correction approval alone does not authorize a new public-scope UID.
  review.uidScopes.public.approvedAddedUids=[];
  await writeFile(reviewPath,canonicalJson(review));
  const blocked=f.runRelease('uid-blocked');
  assert.equal(blocked.status,2,blocked.stderr);
  assert((await readJson(join(dir,'uid-blocked.BLOCKED.json'))).some(g=>g.country==='US'&&g.year===2027&&g.reason==='UID additions mismatch (public)'));
  assert(!existsSync(join(dir,'uid-blocked')));assert(!existsSync(join(dir,'uid-blocked.staging')));
  await writeFile(reviewPath,reviewText);
  const released=f.runRelease();
  assert.equal(released.status,0,released.stderr);
  const prefix=join(dir,'out','datasets','v1');
  const manifest=await readJson(join(prefix,'manifest.json'));
  assert.equal(Object.keys(manifest.entries).length,56*21);
  const shard=await readJson(join(prefix,'holidays','US','2027.json'));
  const official=shard.holidays.find(h=>h.source==='official-fixture');
  assert.equal(official.scope,'public');assert.equal(official.name,'Juneteenth');assert(!('providerType' in official));
  assert.equal(shard.correction.reference,'synthetic official source');
  assert.match(await readFile(join(prefix,'attribution.txt'),'utf8'),/synthetic official source \| synthetic correction license/);
  assert(!existsSync(join(dir,'out.staging')));
  const patchPath=join(f.directory,'correction-evidence','US','2027.correction.json');
  const rawPath=join(f.directory,'correction-evidence','US','2027.base.json');
  const shardPath=join(f.directory,'candidates','US','2027.json');
  const reportPath=join(f.directory,'audit.json');
  const patch=await readFile(patchPath), raw=await readFile(rawPath), candidateText=await readFile(shardPath,'utf8'), reportText=await readFile(reportPath,'utf8');
  await t.test('even a whitespace-only change to approved bytes is rejected',async()=>{
    try{
      await writeFile(patchPath,Buffer.concat([patch,Buffer.from(' ')]));
      await assert.rejects(inspect,/correction evidence hash mismatch/);
      const r=f.runRelease('tampered');assert.equal(r.status,1,r.stderr);assert.match(r.stderr,/correction evidence hash mismatch/);
      assert(!existsSync(join(dir,'tampered')));assert(!existsSync(join(dir,'tampered.staging')));
    }finally{await writeFile(patchPath,patch);}
  });
  await t.test('changing candidate and recomputing its audit hash cannot bypass replay',async()=>{
    try{
      const c=JSON.parse(candidateText);c.holidays.find(h=>h.source==='official-fixture').name='Unapproved change';
      const text=canonicalJson(c),report=JSON.parse(reportText);report.results.find(r=>r.country==='US'&&r.year===2027).sha256=await sha256(text);
      await writeFile(shardPath,text);await writeFile(reportPath,canonicalJson(report));
      await assert.rejects(inspect,/correction replay mismatch/);
    }finally{await writeFile(shardPath,candidateText);await writeFile(reportPath,reportText);}
  });
  await t.test('the original raw base cannot contain an unapproved public source',async()=>{
    try{
      const base=JSON.parse(raw);base.holidays[0].source='not-engine';
      const baseText=canonicalJson(base),baseSha256=await sha256(baseText);
      const changedPatch=JSON.parse(patch);changedPatch.baseSha256=baseSha256;
      const patchText=canonicalJson(changedPatch);
      const c=JSON.parse(candidateText);c.correction.baseSha256=baseSha256;
      const text=canonicalJson(c),report=JSON.parse(reportText),row=report.results.find(r=>r.country==='US'&&r.year===2027);
      row.sha256=await sha256(text);row.correction={baseSha256,patchSha256:await sha256(patchText)};
      await writeFile(rawPath,baseText);await writeFile(patchPath,patchText);await writeFile(shardPath,text);await writeFile(reportPath,canonicalJson(report));
      await assert.rejects(inspect,/unexpected non-engine row/);
    }finally{await writeFile(rawPath,raw);await writeFile(patchPath,patch);await writeFile(shardPath,candidateText);await writeFile(reportPath,reportText);}
  });
});
