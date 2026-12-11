import {readFile,writeFile,mkdir,rename,stat,rm} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {makeRelease} from '../lib/release.mjs';
import {inspectCandidateRun} from '../lib/candidate-audit.mjs';
import {checkOfficial} from '../lib/generator.mjs';
import {assert,canonicalJson,isVersion} from '../lib/contract.mjs';
const [version,candidatesDir,inventoryFile,reviewDir,licenseReviewFile,outputArg]=process.argv.slice(2);
assert(isVersion(version)&&candidatesDir&&inventoryFile&&reviewDir&&licenseReviewFile&&outputArg,'usage: npm run release -- VERSION CANDIDATES_DIR OLD_INVENTORY REVIEWS_DIR LICENSE_REVIEW NEW_OUTPUT_DIR');
const out=resolve(outputArg),staging=`${out}.staging`,blocked=`${out}.BLOCKED.json`;
try{await stat(out);throw new Error('release directory already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
// `.staging` is owned by this script and is never a published release; a stale
// one left by an interrupted or blocked run must not wedge reruns.
await rm(staging,{recursive:true,force:true});
await mkdir(staging,{recursive:false});
try{
const readJson=async p=>JSON.parse(await readFile(p,'utf8'));
const config=await readJson(new URL('../config/countries.json',import.meta.url)),checks=await readJson(new URL('../config/official-checks.json',import.meta.url));
const licenseText=await readFile(resolve(candidatesDir,'UPSTREAM-LICENSE.txt'),'utf8'),dependencyLock=await readFile(resolve(candidatesDir,'dependency-lock.json'),'utf8');
const licenseReview=await readJson(licenseReviewFile);
assert(/^[a-f0-9]{40}$/.test(licenseReview?.candidateRun?.repoHead??''),'license review must identify the generation checkout');
const candidateAudit=await inspectCandidateRun({directory:resolve(candidatesDir),config,officialChecks:checks,expectedCommit:licenseReview.candidateRun.repoHead});
const result=await makeRelease({version,candidateAudit,inventory:await readJson(inventoryFile),popularCodes:config.h1Popular.split(' '),licenseText,dependencyLock,licenseReview,readCandidate:(c,y)=>readJson(resolve(candidatesDir,'candidates',c,`${y}.json`)),readReview:(c,y)=>readJson(resolve(reviewDir,c,`${y}.json`)),readOfficialChecks:c=>checkOfficial(c,checks),writeShard:async(p,text)=>{const f=resolve(staging,p);await mkdir(dirname(f),{recursive:true});await writeFile(f,text,{flag:'wx'});}});
if(result.gaps.length){await rm(staging,{recursive:true,force:true});await writeFile(blocked,canonicalJson(result.gaps));console.error(`${result.gaps.length} coverage/UID/review gaps; no manifest published; details in ${blocked}`);process.exitCode=2;}
else {
  const prefix=resolve(staging,'datasets',version);await mkdir(prefix,{recursive:true});
  await writeFile(resolve(prefix,'LICENSE.txt'),licenseText,{flag:'wx'});
  await writeFile(resolve(prefix,'attribution.txt'),result.attributionText,{flag:'wx'});await writeFile(resolve(prefix,'dependency-lock.json'),dependencyLock,{flag:'wx'});
  await writeFile(resolve(prefix,'manifest.json'),result.text,{flag:'wx'});
  await writeFile(resolve(staging,'PIN.json'),canonicalJson({HOLIDAY_DATASET_VERSION:version,HOLIDAY_DATASET_MANIFEST_SHA256:result.digest,VITE_HOLIDAY_DATASET_VERSION:version,VITE_HOLIDAY_DATASET_MANIFEST_SHA256:result.digest}),{flag:'wx'});
  await rename(staging,out);await rm(blocked,{force:true});console.log(`Local immutable release generated: ${result.digest}`);
}
}catch(e){await rm(staging,{recursive:true,force:true});throw e;}
