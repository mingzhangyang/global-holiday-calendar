// Offline fixture acceptance; never authorizes live acquisition or publication.
import assert from 'node:assert/strict';
import { capture, sha256 } from './collector.mjs';
import { assertPartitionDrift } from './verification.mjs';

const fixtureTypes={
  'rendered-table':['tsv','rendered-table-projection'],
  'json-projection':['json','selected-year-json-projection'],
  json:['json','selected-year-json-projection'],
  html:['html','synthetic-html-fixture'],
  csv:['csv','synthetic-csv-fixture'],
  ics:['ics','synthetic-ics-fixture'],
  xlsx:['xlsx','synthetic-xlsx-fixture'],
  'pdf-text':['pdf','synthetic-pdf-fixture']
};
const countKeys=['sourceRows','matched','missing','extra','ambiguous','exceptions'];

export async function replayFixtures({manifest,config,context,cache,readFixture}){
  assert.equal(manifest.schema,'holiday-intelligence-replay-v2');
  assert.ok(Array.isArray(manifest.fixtures));
  assert.equal(new Set(manifest.fixtures.map(f=>f.profile)).size,manifest.fixtures.length);
  assert.ok(config.profiles.filter(p=>p.mode==='replay-only').every(p=>manifest.fixtures.some(f=>f.profile===p.id)),'missing replay-only fixture');
  const plan=manifest.fixtures.map(f=>{
    const c=context(f.profile),p=c.profile;
    assert.ok(p.mode==='replay-only'||p.mode==='live-json','unsupported fixture profile mode');
    assert.ok(Object.hasOwn(fixtureTypes,p.format),'unsupported fixture format');
    const [ext,kind]=fixtureTypes[p.format];
    assert.match(f.file,/^[a-z0-9-]+\.[a-z]+$/);
    assert.ok(f.file.endsWith('.'+ext),'fixture extension does not match profile format');
    assert.equal(f.kind,kind);assert.equal(f.url,c.source.url);
    assert.ok(f.expectedCounts&&Object.keys(f.expectedCounts).length===countKeys.length&&
      countKeys.every(k=>Object.hasOwn(f.expectedCounts,k)&&Number.isInteger(f.expectedCounts[k])&&f.expectedCounts[k]>=0),'invalid fixture expected counts');
    return {f,c};
  });
  const results=[];
  for(const {f,c} of plan){
    const body=await readFixture(f.file);
    const first=await capture(c,cache,{kind:'source-projection',body});
    const second=await capture(c,cache,{kind:'source-projection',body});
    assert.deepEqual(Object.fromEntries(countKeys.map(k=>[k,first.report.counts[k]])),f.expectedCounts);
    assert.equal(second.meta.changed,false);assert.equal(first.meta.reportSha256,second.meta.reportSha256);
    assert.equal(first.meta.sha256,sha256(body));assert.deepEqual(first.report,second.report);
    assert.equal(first.report.disposition,'diagnostic-only');
    if(!['xlsx','pdf-text'].includes(c.profile.format))assertPartitionDrift(body.toString('utf8'),c);
    results.push({id:f.profile,fixtureKind:f.kind,counts:first.report.counts,snapshotSha256:first.meta.sha256,reportSha256:first.meta.reportSha256,replayIdentical:true});
  }
  return results;
}
