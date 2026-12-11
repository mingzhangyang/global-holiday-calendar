import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {generateCountryYear,appendH1Observances,checkOfficial} from '../lib/generator.mjs';
import {stageCorrection} from '../lib/correction-evidence.mjs';
import {MIN_YEAR,MAX_YEAR,SOURCE_VERSION,canonicalJson,sha256,assert,isCountry} from '../lib/contract.mjs';
const here=dirname(new URL(import.meta.url).pathname),root=resolve(here,'..');
const readJson=async p=>JSON.parse(await readFile(p,'utf8'));
const maybe=async p=>{try{return await readFile(p);}catch(e){if(e.code==='ENOENT')return undefined;throw e;}};
const [outArg,repoArg,inventoryArg,correctionsArg]=process.argv.slice(2);
assert(outArg&&repoArg&&inventoryArg,'usage: npm run generate -- NEW_OUTPUT_DIR H1_CHECKOUT OLD_INVENTORY_JSON [CORRECTIONS_DIR]');
const out=resolve(outArg),repo=resolve(repoArg),inventory=await readJson(inventoryArg);
// Require a real checkout of the merged H1 main baseline or a descendant.
// PR #9 was squash merged; the old PR HEAD is not an ancestor. Read only.
const h1='e24197a6bc28c98197c0d205c919303b91c690a7';
execFileSync('git',['-C',repo,'merge-base','--is-ancestor',h1,'HEAD']);
const repoHead=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert(!execFileSync('git',['-C',repo,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim(),'H1 source checkout has modified tracked files');
const {getCulturalObservances}=await import(pathToFileURL(resolve(repo,'worker/observances.js')));
const {default:Engine}=await import('date-holidays');
const require=createRequire(import.meta.url),pkg=require('date-holidays/package.json');
assert(pkg.version===SOURCE_VERSION,'engine version mismatch');
const packageRoot=dirname(require.resolve('date-holidays/package.json'));
const lock=await readFile(resolve(root,'package-lock.json'),'utf8');
const lockJson=JSON.parse(lock);
assert(lockJson.packages?.['node_modules/date-holidays']?.version===SOURCE_VERSION&&lockJson.packages?.['node_modules/date-holidays']?.integrity,'missing locked package integrity');
const config=await readJson(resolve(root,'config/countries.json')), checks=await readJson(resolve(root,'config/official-checks.json'));
const actual=new Engine().getCountries('en');
assert(actual&&Object.keys(actual).length,'engine country catalog empty');
const pinned=config.ruleCountries.split(' '),popular=config.h1Popular.split(' ');
const old=inventory.countries?.map(x=>x.code)||[];
assert(old.every(isCountry),'invalid inventory code');
const codes=[...new Set([...pinned,...Object.keys(actual),...popular,...old])].sort();
assert(codes.every(isCountry),'invalid engine country code');
await mkdir(out,{recursive:false});
await mkdir(resolve(out,'candidates'));
await copyFile(resolve(packageRoot,'LICENSE'),resolve(out,'UPSTREAM-LICENSE.txt'));
await copyFile(resolve(root,'package-lock.json'),resolve(out,'dependency-lock.json'));
await copyFile(resolve(root,'config/official-checks.json'),resolve(out,'official-checks.json'));
const report={sourceVersion:SOURCE_VERSION,repoHead,lockSha256:await sha256(lock),licenseSha256:await sha256(await readFile(resolve(out,'UPSTREAM-LICENSE.txt'),'utf8')),candidateCountryCount:codes.length,ruleFileCount:pinned.length,engineCountryCount:Object.keys(actual).length,catalogMissing:pinned.filter(x=>!Object.hasOwn(actual,x)),catalogAdded:Object.keys(actual).filter(x=>!pinned.includes(x)),popularMissing:popular.filter(x=>!Object.hasOwn(actual,x)),oldInventoryMissing:old.filter(x=>!Object.hasOwn(actual,x)),inventoryReference:inventory.reference??null,results:[],officialChecks:[]};
for(const country of codes){
  await mkdir(resolve(out,'candidates',country));
  for(let year=MIN_YEAR;year<=MAX_YEAR;year++){
    try {
      let c=generateCountryYear(Engine,country,year,actual[country]||country);
      let correction;
      if(c.status==='candidate'){
        c=appendH1Observances(c,getCulturalObservances(year,country));
        const patch=correctionsArg?await maybe(resolve(correctionsArg,country,`${year}.json`)):undefined;
        if(patch!==undefined){
          const staged=await stageCorrection(out,c,patch);
          c=staged.candidate;correction=staged.evidence;
        }
      }
      const text=canonicalJson(c);await writeFile(resolve(out,'candidates',country,`${year}.json`),text,{flag:'wx'});
      report.results.push({country,year,status:c.status,holidayCount:c.holidays.length,issues:c.issues,sha256:await sha256(text),...(correction?{correction}:{})});
      report.officialChecks.push(...checkOfficial(c,checks));
    }catch(e){report.results.push({country,year,status:'unavailable',reason:e.message});report.officialChecks.push(...checks.filter(c=>c.country===country&&c.year===year).map(c=>({...c,passed:false,reason:e.message})));}
  }
  console.log(`scanned ${country}`);
}
report.summary=Object.fromEntries(['candidate','unsupported','unavailable'].map(s=>[s,report.results.filter(x=>x.status===s).length]));
report.releaseEligible=0; // generation never confers approval
await writeFile(resolve(out,'audit.json'),canonicalJson(report),{flag:'wx'});
console.log(JSON.stringify({summary:report.summary,officialChecks:report.officialChecks,releaseEligible:0},null,2));
if(report.summary.unavailable||report.catalogMissing.length||report.oldInventoryMissing.length||report.officialChecks.some(x=>!x.passed))process.exitCode=2;
