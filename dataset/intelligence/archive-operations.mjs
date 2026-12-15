// Operational filesystem controls for the existing private evidence archive.
// Trusted single-operator filesystem; all cooperating mutations take one lock.
import { createHash } from 'node:crypto';
import { lstat, realpath, readdir, mkdir, rmdir, readFile, writeFile, mkdtemp, rename, rm } from 'node:fs/promises';
import { join, resolve, relative, dirname, basename, isAbsolute } from 'node:path';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const hashPattern=/^[a-f0-9]{64}$/;
const idPattern=/^[a-z0-9][a-z0-9-]{0,100}$/;
const dirs=['objects','receipts','failure-receipts'];
const LOCK='.maintenance-lock';
const MAX_FILES=50_000;
const MAX_OBJECT=16_000_000;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const quotaError=()=>Error('evidence archive capacity exceeded');
const outside=(parent,path)=>{const rel=relative(parent,path);return rel==='..'||rel.startsWith('../')||isAbsolute(rel);};
function checkQuota(q){check(q&&Number.isSafeInteger(q.maxBytes)&&q.maxBytes>0&&q.maxBytes<=100_000_000_000&&Number.isInteger(q.maxFiles)&&q.maxFiles>0&&q.maxFiles<=MAX_FILES,'invalid archive quota');return q;}
async function statMaybe(path){try{return await lstat(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function privateDirectory(path){
  const s=await lstat(path);
  check(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,'archive directory must be private and operator-owned');
}
async function privateRoot(path){
  check(isAbsolute(path)&&resolve(path)===path&&path!=='/'&&await realpath(path)===path,'noncanonical archive root');
  await privateDirectory(path);
}
export function archiveQuota(value=process.env.HOLIDAY_EVIDENCE_MAX_BYTES??'1073741824'){
  check(typeof value==='string'&&/^[1-9]\d{0,11}$/.test(value),'invalid evidence archive byte quota');
  const maxBytes=Number(value);
  check(Number.isSafeInteger(maxBytes)&&maxBytes<=100_000_000_000,'invalid evidence archive byte quota');
  return {maxBytes,maxFiles:MAX_FILES};
}
export async function withArchiveLock(root,fn){
  await privateRoot(root);
  const lock=join(root,LOCK);
  // EEXIST is an explicit busy/stale-lock failure. Never break it automatically.
  await mkdir(lock,{mode:0o700});
  try{return await fn();}
  finally{await rmdir(lock);}
}
function validName(dir,name){
  return dir==='objects'?hashPattern.test(name):/^[a-f0-9]{64}\.json$/.test(name);
}
function objectLimit(dir){return dir==='failure-receipts'?64_000:MAX_OBJECT;}
function nameHash(name){return name.endsWith('.json')?name.slice(0,-5):name;}
async function fileStat(root,dir,name){
  check(dirs.includes(dir)&&validName(dir,name),'unexpected archive file');
  const s=await lstat(join(root,dir,name));
  check(s.isFile()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=objectLimit(dir),'invalid private archive file');
  return s;
}
async function scan(root,{requireLayout=true}={}){
  await privateRoot(root);
  const entries=await readdir(root);
  check(entries.every(name=>dirs.includes(name)||name===LOCK),'unexpected archive root entry');
  if(entries.includes(LOCK)){
    await privateDirectory(join(root,LOCK));
    check((await readdir(join(root,LOCK))).length===0,'invalid archive lock');
  }
  const files=[];let totalBytes=0;
  for(const dir of dirs){
    if(!entries.includes(dir)){
      check(!requireLayout||dir==='failure-receipts','missing archive layout');continue;
    }
    await privateDirectory(join(root,dir));
    for(const name of (await readdir(join(root,dir))).sort()){
      const s=await fileStat(root,dir,name);
      check(files.length<MAX_FILES,'archive file-count safety limit exceeded');
      files.push({dir,name,bytes:s.size,sha256:nameHash(name)});
      totalBytes+=s.size;
    }
  }
  return {files,totalBytes};
}
async function readEntry(root,entry){
  const s=await fileStat(root,entry.dir,entry.name);
  const bytes=await readFile(join(root,entry.dir,entry.name));
  check(s.size===entry.bytes&&bytes.length===entry.bytes&&digest(bytes)===entry.sha256,'archive file hash/size mismatch');
  return bytes;
}
// Must be called under the archive lock, before writing ANY new object.
// Dedup counts exactly once; existing objects are still verified by the writer.
export async function reserveArchive(root,additions,quota=archiveQuota()){
  checkQuota(quota);
  const {files,totalBytes}=await scan(root,{requireLayout:false});
  const existing=new Map(files.map(f=>[f.dir+'/'+f.name,f]));
  let addedBytes=0,addedFiles=0;
  for(const {dir,name,bytes} of additions){
    check(dirs.includes(dir)&&validName(dir,name)&&Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=objectLimit(dir)&&digest(bytes)===nameHash(name),'invalid archive reservation');
    const key=dir+'/'+name,old=existing.get(key);
    if(old){check(old.bytes===bytes.length,'archive reservation size conflict');continue;}
    existing.set(key,{bytes:bytes.length});addedBytes+=bytes.length;addedFiles++;
  }
  if(totalBytes+addedBytes>quota.maxBytes||files.length+addedFiles>quota.maxFiles)throw quotaError();
  return {totalBytes:totalBytes+addedBytes,totalFiles:files.length+addedFiles,addedBytes,addedFiles};
}
// The injected verification functions are the existing authoritative receipt
// verifiers; no competing retention/receipt implementation is introduced.
async function auditUnlocked(root,{contextFor,verifySuccess,verifyFailure,quota=archiveQuota()}){
  checkQuota(quota);
  const {files,totalBytes}=await scan(root);
  const issues=[],referenced=new Set(),rawObjects=new Set(files.filter(f=>f.dir==='objects').map(f=>f.name));
  let rawReceipts=0,metadataReceipts=0,failureReceipts=0;
  for(const f of files){
    // The inventory contains only stat metadata. Raw objects are read exclusively
    // by verifySuccess, after it checks receipt bindings and current permission.
    if(f.dir==='objects')continue;
    try{
      const bytes=await readEntry(root,f);
      const receipt=JSON.parse(bytes.toString('utf8'));
      check(receipt&&typeof receipt.profileId==='string'&&idPattern.test(receipt.profileId),'invalid receipt profile');
      const c=contextFor(receipt.profileId);
      check(c&&c.profile.id===receipt.profileId,'unknown current source profile');
      if(f.dir==='failure-receipts'){
        const verified=await verifyFailure(c,root,f.sha256);
        check(verified?.metadataIntegrity===true&&verified.rawIntegrity===false&&verified.replayed===false&&verified.disposition==='unverified-failure','invalid failed receipt verification');
        failureReceipts++;
      }else{
        const verified=await verifySuccess(c,root,f.sha256);
        check(verified?.metadataIntegrity===true&&verified.replayed===false,'invalid receipt verification');
        if(verified.retention==='raw-permitted'){
          check(verified.rawIntegrity===true&&receipt.objects&&['raw','report','context'].every(k=>hashPattern.test(receipt.objects[k])&&rawObjects.has(receipt.objects[k])),'invalid raw references');
          for(const key of ['raw','report','context'])referenced.add(receipt.objects[key]);
          rawReceipts++;
        }else{
          check(verified.retention==='metadata-only'&&verified.rawIntegrity===false&&receipt.objects===null,'invalid restricted receipt');
          metadataReceipts++;
        }
      }
    }catch(error){
      // The authoritative verifier identifies an object only after authorization.
      // Never open an unreferenced object to diagnose why verification failed.
      if(rawObjects.has(error?.archiveObjectSha256))issues.push({file:'objects/'+error.archiveObjectSha256,code:'object-integrity-failed'});
      // No remote strings or error bodies in an operator audit summary.
      issues.push({file:f.dir+'/'+f.name,code:'receipt-verification-failed'});
    }
  }
  for(const name of rawObjects)if(!referenced.has(name))issues.push({file:'objects/'+name,code:'unreferenced-or-unverifiable-object'});
  const overQuota=totalBytes>quota.maxBytes||files.length>quota.maxFiles;
  const manifest={schema:'holiday-intelligence-archive-manifest-v1',files};
  const result={schema:'holiday-intelligence-archive-audit-v1',ok:issues.length===0&&!overQuota,integrityVerified:issues.length===0,overQuota,quota,totalBytes,totalFiles:files.length,rawObjects:rawObjects.size,rawReceipts,metadataReceipts,failureReceipts,manifestSha256:digest(json(manifest)),issues};
  return {result,manifest};
}
export async function auditArchive(root,options){
  return withArchiveLock(root,async()=> (await auditUnlocked(root,options)).result);
}
// Destination must be absent, canonical, outside checkout, and in an existing
// private parent. Never overwrite or merge an archive.
export async function newArchiveTarget(path,repositoryRoot){
  check(typeof path==='string'&&isAbsolute(path)&&resolve(path)===path&&path!=='/','absolute new archive path required');
  const repo=await realpath(repositoryRoot);
  check(outside(repo,path),'archive must be outside repository');
  const parent=dirname(path);
  await privateRoot(parent);
  check(await statMaybe(path)===null,'destination already exists');
  return path;
}
// Backup and restoration are the same verified byte-copy operation. A restore
// additionally requires the manifest hash previously recorded by the operator.
export async function copyArchive(source,destination,options,{expectedManifest=null}={}){
  check(isAbsolute(destination)&&resolve(destination)===destination&&outside(source,destination)&&outside(destination,source),'archive paths overlap');
  await privateRoot(dirname(destination));
  check(await statMaybe(destination)===null,'destination already exists');
  if(expectedManifest!==null)check(typeof expectedManifest==='string'&&hashPattern.test(expectedManifest),'invalid expected manifest hash');
  // A second lock serializes cooperating copies targeting the same path.
  const destinationLock=join(dirname(destination),'.'+basename(destination)+'.copy-lock');
  await mkdir(destinationLock,{mode:0o700});
  try{return await withArchiveLock(source,async()=>{
    const before=await auditUnlocked(source,options);
    check(before.result.ok,'source archive audit failed; no copy made');
    check(expectedManifest===null||before.result.manifestSha256===expectedManifest,'backup manifest mismatch');
    const stage=await mkdtemp(join(dirname(destination),'.'+basename(destination)+'.staging-'));
    let published=false;
    try{
      await privateRoot(stage);
      for(const dir of dirs)await mkdir(join(stage,dir),{mode:0o700});
      for(const f of before.manifest.files){
        const bytes=await readEntry(source,f);
        await writeFile(join(stage,f.dir,f.name),bytes,{flag:'wx',mode:0o600});
      }
      const after=await auditUnlocked(stage,options);
      check(after.result.ok&&after.result.manifestSha256===before.result.manifestSha256,'destination verification failed');
      // Cooperating operators must not mutate paths outside the lock protocol.
      check(await statMaybe(destination)===null,'destination already exists');
      await rename(stage,destination);published=true;
      return {schema:'holiday-intelligence-archive-copy-v1',verified:true,restored:expectedManifest!==null,manifestSha256:after.result.manifestSha256,totalBytes:after.result.totalBytes,totalFiles:after.result.totalFiles};
    }finally{if(!published)await rm(stage,{recursive:true,force:true});}
  });}finally{await rmdir(destinationLock);}
}
