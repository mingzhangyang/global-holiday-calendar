import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {assert, canonicalJson, SOURCE_VERSION} from '../lib/contract.mjs';
import {compareOfficialCalendar} from '../lib/official-calendar-audit.mjs';
const [output] = process.argv.slice(2);
assert(output, 'usage: probe-official-calendars.mjs OUTPUT_JSON');
const {default:Engine}=await import('date-holidays');
const require=createRequire(import.meta.url);
assert(require('date-holidays/package.json').version===SOURCE_VERSION,'wrong engine version');
const specs=JSON.parse(await readFile(new URL('../config/official-calendars-2027.json',import.meta.url),'utf8'));
const results=[];
for(const spec of specs){
  try{results.push(compareOfficialCalendar(Engine,spec));}
  catch(error){results.push({country:spec.country,state:spec.state??null,year:spec.year,error:String(error.message??error),reviewRequired:true});}
}
const result={scope:'independent-official-date-set-probe-not-release',sourceVersion:SOURCE_VERSION,results,releaseEligible:0,reviewRequired:results.some(x=>x.reviewRequired)};
await writeFile(output,canonicalJson(result),{flag:'wx'});
console.log(JSON.stringify(results.map(({publicRows,...x})=>x),null,2));
// Extra dates are review signals (nominal anniversaries next to observed
// workdays, regional bank holidays), reported in the JSON but not a failure.
// A missing official date or an unusable spec is an engine/coverage failure.
const hard=results.filter(x=>x.error||x.missing?.length);
if(hard.length){console.error(`${hard.length} official calendar probe(s) have missing dates or errors`);process.exitCode=2;}
else if(result.reviewRequired)console.error('Extra engine public dates need review (not a failure); see report.');
