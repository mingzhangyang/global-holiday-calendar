// B2 format regression and capture/read-back integration. All example
// feeds in this suite are synthetic, not official sources or live evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture, sha256, downloadJson } from './collector.mjs';
import { parseInput, reconcile } from './pipeline.mjs';
import { readCsv, readIcs } from './formats.mjs';
import { robotsAllowed } from './robots.mjs';
import { validateParser, validateCandidate, validateRegistry, resolveProfile } from './registry.mjs';
import { verifyLive } from './verification.mjs';
import { replayFixtures } from './replay.mjs';
import { pilotSourceRetention } from './evidence-archive.mjs';

const csvParser={kind:'csv-rows-v1',header:['Name','Date','Note','Region'],nameColumn:0,dateColumn:1,notesColumn:2,scopeColumn:3,scopeValue:'GB/ENG'};
const icsParser={kind:'ics-events-v1',calendarNameField:'X-WR-CALNAME',calendarName:'Example England 2026'};
const htmlParser={kind:'html-table-v1',columns:3,nameColumn:0,dateColumn:1,weekdayColumn:2,header:['Holiday','Date','Day'],pageTokens:['Example England 2026','Standard employee schedule'],markers:{'**':{kind:'part-day-local',note:'Local half-day only'}},footnotes:{'**':'Local half-day only.'}};
const csv='Name,Date,Note,Region\r\n"New Year\'s Day",2026-01-01,"One ""quoted"", note\r\ncontinued",GB/ENG\r\nNext,2027-01-01,,GB/ENG\r\n';
const ics=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Example//Calendar//EN','X-WR-CALNAME:Example England 2026','BEGIN:VEVENT','UID:one@example.com','DTSTART;VALUE=DATE:20260101','DTEND;VALUE=DATE:20260102',"SUMMARY:New Year's D",' ay','DESCRIPTION:One\\, two\\nthree\\\\path','END:VEVENT','END:VCALENDAR',''].join('\r\n');
const html='<html><head><title>Example England 2026</title><script>fake table</script></head><body><h1>Example England 2026</h1><p>Standard employee schedule</p><table><tr><td>layout</td></tr><tr><td><table><thead><tr><th>Holiday</th><th>Date</th><th>Day</th></tr></thead><tbody><tr><td><span>New Year&#39;s</span>&nbsp;Day</td><td>January 1</td><td>Thursday</td></tr><tr><td>Local &amp; special</td><td>November 5<sup>**</sup></td><td>Thursday</td></tr></tbody></table><p><sup>**</sup> Local half-day only.</p></td></tr></table></body></html>';
const parsers={csv:csvParser,ics:icsParser,html:htmlParser};
function context(format){
  const p=structuredClone(parsers[format]);
  const scope={ref:'official-evidence:example-scope',path:'GB/ENG',country:'GB',year:2026,basis:'regional-bank'};
  const source={id:'example-'+format,url:'https://example.com/calendar.'+format,authority:'Example Office',document:'Synthetic test calendar',format,path:scope.path,basis:scope.basis,years:[scope.year],status:'approved-for-acquisition',discovery:'Synthetic test lead',limitations:'Tests only',review:{checkedOn:'2026-12-15',authorityEvidence:'https://example.com/authority',accessEvidence:'https://example.com/terms',robotsEvidence:'https://example.com/robots.txt',license:'Synthetic test data',attribution:'Example Office',decision:'Test only; no live request'}};
  validateCandidate(source);validateParser(p,p.kind);
  return {profile:{id:'example-'+format,sourceRef:'candidate:'+source.id,scopeRef:scope.ref,mode:'live-'+format,format,parser:p,limitations:'Synthetic fixture only'},scope,source,expected:{id:'example-scope',path:scope.path,year:scope.year,basis:scope.basis,events:[{key:'new-year',name:"New Year's Day",date:'2026-01-01',aliases:["New Year's Day"],role:'nominal'}]}};
}
test('CSV handles BOM, CRLF, quoted delimiters, escaped quotes and multiline fields with source line locations',()=>{
  const rows=readCsv('\ufeff'+csv,csvParser,2026);
  assert.deepEqual(rows,[{name:"New Year's Day",date:'2026-01-01',note:'One "quoted", note continued',locator:'csv:line:2'}]);
});
test('CSV rejects malformed, mixed-scope, formula-like and invalid-date inputs',()=>{
  for(const value of [csv.replace('Name,Date','Label,Date'),csv.replace('GB/ENG\r\n','GB/SCT\r\n'),csv.replace('2027-01-01','2027-02-30'),csv.replace('"New Year\'s Day"','"unclosed'),csv.replace('"New Year\'s Day"','=1+1'),csv.replace('Next,2027-01-01,,GB/ENG','Next,2027-01-01,GB/ENG'),csv.replace(/\r\n/g,'\r')])assert.throws(()=>readCsv(value,csvParser,2026));
});
test('ICS unfolds lines, decodes escaped text and checks exclusive end date',()=>{
  assert.deepEqual(readIcs(ics,icsParser,2026),[{name:"New Year's Day",date:'2026-01-01',note:'One, two three\\path',locator:'ics:line:5'}]);
});
test('ICS rejects calendar identity drift, recurrence, times, multi-day, cancellation, duplicate UIDs and malformed escapes',()=>{
  const event=ics.slice(ics.indexOf('BEGIN:VEVENT'),ics.indexOf('END:VCALENDAR'));
  for(const value of [ics.replace('Example England 2026','Example Scotland'),ics.replace('20260102','20260103'),ics.replace('DTSTART;VALUE=DATE:20260101','DTSTART:20260101T000000Z'),ics.replace('END:VEVENT','RRULE:FREQ=YEARLY\r\nEND:VEVENT'),ics.replace('END:VEVENT','STATUS:CANCELLED\r\nEND:VEVENT'),ics.replace('END:VCALENDAR',event+'END:VCALENDAR'),ics.replace('One\\, two','One\\q two'),ics.replace('20260101','20260230')])assert.throws(()=>readIcs(value,icsParser,2026));
});
test('HTML selects nested schedule, decodes entities and preserves local exception',()=>{
  const c=context('html'),rows=parseInput(html,c),report=reconcile(rows,c);
  assert.equal(rows.length,2);assert.equal(rows[0].sourceName,"New Year's Day");
  assert.equal(rows[1].kind,'part-day-local');assert.equal(rows[1].sourceName,'Local & special');
  assert.match(rows[0].locator,/^html:table:2:line:\d+$/);
  assert.equal(report.counts.matched,1);assert.equal(report.counts.exceptions,1);
  assert.equal(report.disposition,'diagnostic-only');
});
test('HTML supports explicitly headerless schedule and rejects ambiguity, missing scope notes, hidden cells, invalid date and unknown marker',()=>{
  const c=context('html');
  const header='<thead><tr><th>Holiday</th><th>Date</th><th>Day</th></tr></thead>';
  const noHeader=structuredClone(c);noHeader.profile.parser.header=null;
  assert.equal(parseInput(html.replace(header,''),noHeader).length,2);
  const table='<table>'+header+'<tr><td>New Year</td><td>January 1</td><td>Thursday</td></tr></table>';
  for(const value of [html.replace('</body>',table+'</body>'),html.replace('Standard employee schedule','Other calendar'),html.replace('<td>January 1','<td hidden>January 1'),html.replace('January 1','January 2'),html.replace('**','***'),html.replace('<td>January 1','<td colspan="2">January 1'),html.replace('</tbody></table><p>','</tbody><p>')])assert.throws(()=>parseInput(value,c));
});
test('HTML marker semantics require the adjacent reviewed footnote blocks',()=>{
  const c=context('html'),p=c.profile.parser;
  p.markers['*']={kind:'full-day-conditional',note:'Alternate date'};
  p.footnotes['*']='Alternate date for 24/7 employees.';
  validateParser(p,p.kind);
  const note='<p><sup>**</sup> Local half-day only.</p>';
  const first='<p><sup>*</sup> Alternate date for 24/7 employees.</p>';
  const valid=html.replace(note,first+note);
  assert.equal(parseInput(valid,c).length,2);
  const swapped=valid.replace('<sup>*</sup> Alternate','<sup>**</sup> Alternate')
    .replace('<sup>**</sup> Local','<sup>*</sup> Local');
  for(const value of [swapped,valid.replace(first,''),valid.replace(note,note+note),
    valid.replace('Local half-day only.','Local full-day only.'),
    valid.replace(first,'<h2>Other section</h2>'+first),
    valid.replace(note,'<p hidden>** Local half-day only.</p>'),
    valid.replace(first,'<p>Unrelated text</p>'+first)])assert.throws(()=>parseInput(value,c),/HTML footnote/);
  const bad=structuredClone(p);delete bad.footnotes['*'];
  assert.throws(()=>validateParser(bad,bad.kind),/footnote configuration/);
});
test('new replay-only CSV profile uses the same validated registry-to-replay path',async t=>{
  const cache=await mkdtemp(join(tmpdir(),'holiday-replay-'));t.after(()=>rm(cache,{recursive:true,force:true}));
  const c=context('csv');
  c.profile.mode='replay-only';c.source.status='pending';delete c.source.review;
  const config={schema:'holiday-intelligence-sources-v1',candidates:[c.source],profiles:[c.profile]};
  const cat={sources:[],scopes:[{...c.scope,status:'reviewed',sourceRefs:[]}]};
  const regs={'official-evidence':{scopes:[c.expected]}};
  validateRegistry(config,cat);
  const fixture={profile:c.profile.id,file:'example-csv.csv',url:c.source.url,kind:'synthetic-csv-fixture',
    expectedCounts:{sourceRows:1,matched:1,missing:0,extra:0,ambiguous:0,exceptions:0}};
  const manifest={schema:'holiday-intelligence-replay-v2',fixtures:[fixture]};
  const run=m=>replayFixtures({manifest:m,config,context:id=>resolveProfile(config,cat,regs,id),cache,
    readFixture:async file=>{assert.equal(file,fixture.file);return Buffer.from(csv);}});
  const result=await run(manifest);
  assert.equal(result[0].counts.matched,1);assert.equal(result[0].replayIdentical,true);
  for(const change of [{file:'example-csv.json'},{kind:'selected-year-json-projection'},{url:'https://example.com/other.csv'},
    {expectedCounts:{...fixture.expectedCounts,matched:0}}])await assert.rejects(run({...manifest,fixtures:[{...fixture,...change}]}));
  await assert.rejects(run({...manifest,fixtures:[]}));
  await assert.rejects(run({...manifest,fixtures:[fixture,fixture]}));
});
test('pilot source retention is checked independently of parsing and fails closed on revoked or missing permission',()=>{
  const c=context('csv');
  assert.equal(pilotSourceRetention(c,'metadata-only').archiveMode,'metadata-only');
  assert.throws(()=>pilotSourceRetention(c,'raw'),/source retention/);
  c.source.review.retention={mode:'raw-permitted',reason:'Reviewed synthetic test reuse'};
  const p=pilotSourceRetention(c,'raw');
  assert.equal(p.archiveMode,'raw');
  assert.equal(p.disposition,'unverified-failure-evidence');
  assert.equal(p.sourceUrl,c.source.url);
  assert.equal(p.attribution,c.source.review.attribution);
  assert.match(p.configSha256,/^[a-f0-9]{64}$/);
  assert.throws(()=>pilotSourceRetention(c,'metadata-only'),/source retention/);
  c.source.review.retention.mode='metadata-only';
  assert.throws(()=>pilotSourceRetention(c,'raw'),/source retention/);
  assert.equal(pilotSourceRetention(c,'metadata-only').archiveMode,'metadata-only');
  c.source.status='pending';delete c.source.review;
  assert.throws(()=>pilotSourceRetention(c,'raw'),/source not approved/);
});
test('live pilot retains approved raw failure evidence separately without uploading restricted HTML',async()=>{
  const workflow=await readFile(new URL('../../.github/workflows/intelligence-pilot.yml',import.meta.url),'utf8');
  // The H2.7G cohort job follows the live-pilot job and has one metadata-only upload.
  const cohortAt=workflow.indexOf('\n  cohort-acquisition:');
  assert.ok(cohortAt>0);
  const uploads=workflow.slice(0,cohortAt).split('- uses: actions/upload-artifact@v4').slice(1);
  assert.equal(uploads.length,4);
  const cohortUploads=workflow.slice(cohortAt).split('- uses: actions/upload-artifact@v4').slice(1);
  assert.equal(cohortUploads.length,1);
  assert.doesNotMatch(cohortUploads[0],/\/raw\/|\/reports\/|last\.json|\.bin/);
  const preflight=workflow.indexOf('id: retention'),acquisition=workflow.indexOf('id: acquisition'),evidence=workflow.indexOf('id: evidence');
  assert.ok(preflight>=0&&preflight<acquisition&&acquisition<evidence);
  assert.match(workflow.slice(preflight,acquisition),/if \[ -L \.cache \] \|\| \[ -e \.cache\/intelligence \] \|\| \[ -L \.cache\/intelligence \]; then\n\s+echo[^\n]+\n\s+exit 1/);
  assert.match(workflow.slice(preflight,acquisition),/run\.mjs pilot-retention "\$PROFILE" "\$EXPECTED_ARCHIVE"/);
  assert.match(workflow.slice(evidence),/EXPECTED_ARCHIVE: \$\{\{ steps\.retention\.outputs\.archive_mode \}\}/);
  assert.match(uploads[0],/if: success\(\) && steps\.evidence\.outputs\.archive_mode == 'raw'/);
  assert.match(uploads[1],/if: success\(\) && steps\.evidence\.outputs\.archive_mode == 'metadata-only'/);
  assert.match(uploads[1],/\/verification\.json\n/);
  assert.match(uploads[1],/\/evidence-receipt\.json\n/);
  assert.doesNotMatch(uploads[1],/\/raw\/|\/reports\//);
  assert.match(uploads[2],/if: failure\(\) && steps\.retention\.outcome == 'success' && steps\.retention\.outputs\.archive_mode == 'raw' && steps\.acquisition\.outcome == 'failure' && hashFiles\(/);
  assert.match(uploads[2],/-unverified-failure\n/);
  assert.match(uploads[2],/\/raw\/\*\.bin\n/);
  assert.match(uploads[2],/\/pilot-retention\.json\n/);
  assert.doesNotMatch(uploads[2],/\/reports\/|last\.json|evidence-receipt\.json|verification\.json/);
  assert.match(uploads[3],/if: failure\(\) && steps\.retention\.outcome == 'success' && steps\.acquisition\.outcome == 'failure' && hashFiles\(format\('\.cache\/intelligence\/live-http\/\{0\}\/failures\/\*\.json', matrix\.profile\)\) != ''\n/);
  assert.match(uploads[3],/name: holiday-intelligence-failure-receipts-/);
  assert.match(uploads[3],/path: \.cache\/intelligence\/live-http\/\$\{\{ matrix\.profile \}\}\/failures\/\*\.json\n\s+include-hidden-files: true/);
  assert.doesNotMatch(uploads[3],/\/raw\/|\/reports\/|last\.json|evidence-receipt\.json|verification\.json/);
  assert.ok(uploads.every(upload=>!upload.includes("matrix.archive ==")));
});
test('robots preflight is conservative for wildcard/anchored paths, unknown directives and rate restrictions',()=>{
  assert.equal(robotsAllowed('User-agent: *\nDisallow: /private\n','/calendar'),true);
  assert.equal(robotsAllowed('User-agent: *\nDisallow: /cal*\nAllow: /calendar\n','/calendar'),false);
  assert.equal(robotsAllowed('User-agent: *\nDisallow: /calendar$\n','/calendar/next'),true);
  assert.equal(robotsAllowed('User-agent: *\nDisallow: /calendar$\n','/calendar'),false);
  assert.equal(robotsAllowed('User-agent: OtherBot\nDisallow: /\nUser-agent: *\nDisallow:\n','/calendar'),true);
  assert.equal(robotsAllowed('User-agent: *\nCrawl-delay: 1\n','/calendar'),false);
  assert.equal(robotsAllowed('User-agent: *\nDisallow: /%2F\n','/calendar'),false);
  assert.equal(robotsAllowed('User-agent: *\nUnknown: yes\n','/calendar'),false);
});
test('robots preflight handles unrelated legacy versioned agent names without weakening applicable rules',()=>{
  const path='/bank-holidays/england-and-wales.ics';
  const legacy='User-agent: MS Search 6.0 Robot\nDisallow: /\n';
  const ordinary='User-agent: *\nDisallow: /*/print$\nDisallow: /search/all*\n';
  assert.equal(robotsAllowed(ordinary+legacy,path),true);
  assert.equal(robotsAllowed(ordinary+legacy,'/search/all'),false);
  assert.equal(robotsAllowed(legacy+ordinary,'/calendar/print'),false);
  assert.equal(robotsAllowed('User-agent: MS Search 6.0 Robot\nUser-agent: *\nDisallow: /\n',path),false);
  assert.equal(robotsAllowed(ordinary+legacy+'User-agent: GlobalHolidayCalendar-Intelligence\nDisallow: /\n',path),false);
  assert.equal(robotsAllowed(ordinary+legacy+'User-agent: *\nCrawl-delay: 10\n',path),false);
  for(const agent of ['GlobalHolidayCalendar-Intelligence 0.2','globalholidaycalendar 1.2 Bot','Bot.unknown','MS Search 6..0 Robot','MS Search 6.0 *']){
    assert.equal(robotsAllowed(ordinary+'User-agent: '+agent+'\nDisallow: /\n',path),false);
  }
  assert.equal(robotsAllowed(ordinary+legacy+'Unknown: yes\n',path),false);
});
test('new format candidates use the same registry and exact scope without new business code',()=>{
  for(const format of ['csv','ics','html']){
    const c=context(format),config={schema:'holiday-intelligence-sources-v1',candidates:[c.source],profiles:[c.profile]};
    const cat={sources:[],scopes:[{...c.scope,status:'reviewed',sourceRefs:[]}]};
    const regs={'official-evidence':{scopes:[c.expected]}};
    validateRegistry(config,cat);
    assert.deepEqual(resolveProfile(config,cat,regs,c.profile.id).source,c.source);
    const pending=structuredClone(config);pending.candidates[0].status='pending';delete pending.candidates[0].review;
    assert.throws(()=>validateRegistry(pending,cat));
    const mismatched=structuredClone(config);mismatched.candidates[0].path='GB/SCT';
    assert.throws(()=>validateRegistry(mismatched,cat));
  }
});
for(const [format,text] of Object.entries({csv,ics,html})){
  test(format+' capture/read-back, immutable raw bytes, 304 and failure retention',async t=>{
    const root=await mkdtemp(join(tmpdir(),'holiday-b2-'));t.after(()=>rm(root,{recursive:true,force:true}));
    const c=context(format),body=Buffer.from(text);
    const run=requestJson=>capture(c,root,{kind:'live-http',requestJson});
    const first=await run(async(_,previous)=>{assert.equal(previous,null);return {status:200,body,etag:'"a"'};});
    const dir=join(root,'live-http',c.profile.id);
    assert.equal(first.meta.sha256,sha256(body));assert.deepEqual(await readFile(join(dir,'raw',first.meta.sha256+'.bin')),body);
    assert.equal(first.report.counts.matched,1);
    const acceptance=await verifyLive(c,root);assert.equal(acceptance.format,format);assert.equal(acceptance.independentPartitionCheck,false);
    assert.equal(acceptance.offlineReplayIdentical,true);assert.equal(acceptance.disposition,'diagnostic-only');
    const second=await run(async(_,prev)=>{assert.equal(prev.etag,'"a"');return {status:304};});
    assert.equal(second.meta.changed,false);assert.equal(second.meta.reportSha256,first.meta.reportSha256);
    const last=await readFile(join(dir,'last.json'),'utf8');
    const failedBody=Buffer.from('bad source body');
    await assert.rejects(run(async()=>({status:200,body:failedBody})));
    assert.deepEqual(await readFile(join(dir,'raw',sha256(failedBody)+'.bin')),failedBody);
    assert.equal(await readFile(join(dir,'last.json'),'utf8'),last);
  });
}

test('robots denial prevents actual source request, approval is bound to same origin and format media type',async()=>{
  const c=context('html'),calls=[];
  const denied=async(url,media,prior,options)=>{calls.push([url.href,media,prior,options]);return {status:200,body:Buffer.from('User-agent: *\nDisallow: /\n')};};
  await assert.rejects(downloadJson(c,null,denied),/robots policy disallows/);
  assert.equal(calls.length,1);assert.equal(calls[0][0],'https://example.com/robots.txt');
  const permitted=async(url,media,prior,options)=>{
    calls.push([url.href,media,prior,options]);
    if(options?.robots)return {status:200,body:Buffer.from('User-agent: *\nDisallow: /private\n')};
    return {status:200,body:Buffer.from(html)};
  };
  const response=await downloadJson(c,null,permitted);
  assert.equal(response.status,200);assert.equal(response.robotsPolicy.decision,'allowed');assert.equal(response.robotsPolicy.sha256,sha256(Buffer.from('User-agent: *\nDisallow: /private\n')));
  assert.equal(calls.at(-1)[0],c.source.url);assert.equal(calls.at(-1)[1],'text/html');
  c.source.review.robotsEvidence='https://other.example/robots.txt';
  const count=calls.length;await assert.rejects(downloadJson(c,null,permitted),/same|origin/);assert.equal(calls.length,count);
});
test('legacy source approval is bound to exact endpoint; locator and reproduction are not acquisition approvals',()=>{
  const c=context('html');
  const legacy={ref:'official-evidence:example-html',registry:'official-evidence',id:'example-html',url:c.source.url,authority:c.source.authority,document:c.source.document,retrievalStatus:'content-read',authorityStatus:'legacy-reference-not-newly-verified'};
  c.profile.sourceRef=legacy.ref;c.profile.acquisitionReview={...c.source.review,authorityEvidence:legacy.url};
  const cat={sources:[legacy],scopes:[{...c.scope,status:'reviewed',sourceRefs:[legacy.ref]}]};
  const config={schema:'holiday-intelligence-sources-v1',candidates:[],profiles:[c.profile]};
  validateRegistry(config,cat);
  const regs={'official-evidence':{scopes:[c.expected]}};
  assert.equal(resolveProfile(config,cat,regs,c.profile.id).source.url,legacy.url);
  const moved=structuredClone(cat);moved.sources[0].url='https://example.com/new-calendar.html';
  assert.throws(()=>validateRegistry(config,moved),/endpoint changed/);
  const locator=structuredClone(cat);locator.sources[0].retrievalStatus='locator-only';
  assert.throws(()=>validateRegistry(config,locator),/not eligible/);
  const thirdParty=structuredClone(cat);thirdParty.sources[0].authorityStatus='third-party-or-hosted-reproduction';
  assert.throws(()=>validateRegistry(config,thirdParty),/not eligible/);
});
