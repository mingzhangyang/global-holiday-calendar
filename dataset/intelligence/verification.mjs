// Read-back acceptance is bound to the current reviewed source/configuration.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fingerprint, sha256 } from './collector.mjs';
import { parseInput, reconcile } from './pipeline.mjs';
import { validateCandidate } from './registry.mjs';

// Independent traversal of the parent of the row collection, including a root array.
function partitionParent(root,p){
  let parent=root;
  for(const key of p.rowsPath.slice(0,-1)){
    assert.ok(parent!==null&&typeof parent==='object'&&Object.hasOwn(parent,key),'JSON partition path missing');
    parent=parent[key];
  }
  return parent;
}
function normalizedText(value){return value.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu,'').replace(/\s+/gu,' ').trim();}

export function assertPartitionDrift(text,c){
  const p=c.profile.parser;
  if(!p.partitionField)return;
  const broken=JSON.parse(text);
  const parent=partitionParent(broken,p);
  // Delete rather than substitute a magic string that might itself be a valid identity.
  assert.ok(Object.hasOwn(parent,p.partitionField));delete parent[p.partitionField];
  assert.throws(()=>parseInput(JSON.stringify(broken),c),/partition identity drift/);
}

export async function verifyLive(c,cacheRoot){
  assert.equal(c.profile.mode,'live-json');
  validateCandidate(c.source);assert.equal(c.source.status,'approved-for-acquisition');
  const id=c.profile.id;
  const dir=join(cacheRoot,'live-http',id);
  const meta=JSON.parse(await readFile(join(dir,'last.json'),'utf8'));
  assert.equal(meta.schema,'holiday-intelligence-capture-v1');
  assert.equal(meta.inputKind,'live-http');assert.equal(meta.profileId,id);assert.equal(meta.sourceUrl,c.source.url);
  assert.match(meta.sha256,/^[a-f0-9]{64}$/);assert.match(meta.reportSha256,/^[a-f0-9]{64}$/);
  const body=await readFile(join(dir,'raw',meta.sha256+'.bin'));
  const reportBytes=await readFile(join(dir,'reports',meta.reportSha256+'.json'));
  assert.equal(body.length,meta.bytes);assert.equal(sha256(body),meta.sha256);assert.equal(sha256(reportBytes),meta.reportSha256);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(body);
  const stored=JSON.parse(reportBytes.toString('utf8'));
  const {inputKind,sourceUrl,snapshotSha256,configSha256,parserVersion,...storedReport}=stored;
  assert.equal(inputKind,'live-http');assert.equal(sourceUrl,c.source.url);assert.equal(snapshotSha256,meta.sha256);
  assert.equal(configSha256,meta.configSha256);assert.equal(configSha256,fingerprint(c),'reviewed configuration changed; recapture required');assert.equal(parserVersion,'1');
  assert.deepEqual(storedReport,reconcile(parseInput(text,c),c));
  // Independently traverse the selected partition and compare original fields.
  const p=c.profile.parser;
  const partition=partitionParent(JSON.parse(text),p);
  if(p.partitionField){assert.ok(Object.hasOwn(partition,p.partitionField));assert.equal(partition[p.partitionField],p.partitionValue);}
  const items=p.rowsPath.length?partition[p.rowsPath.at(-1)]:partition;assert.ok(Array.isArray(items));
  const selected=items.filter(e=>e[p.dateField].startsWith(String(c.scope.year)+'-'));
  const normalized=parseInput(text,c);
  assert.deepEqual(normalized.map(e=>[e.date,e.sourceName,e.note]),selected.map(e=>[e[p.dateField],normalizedText(e[p.nameField]),normalizedText(e[p.notesField])]));
  const result={schema:'holiday-intelligence-live-acceptance-v1',profileId:id,sourceUrl:c.source.url,inputKind:'live-http',checkedAt:meta.checkedAt,bytes:body.length,snapshotSha256:meta.sha256,reportSha256:meta.reportSha256,configSha256,etag:meta.etag,lastModified:meta.lastModified,notModified:meta.notModified,partitionRows:items.length,selectedRows:selected.length,counts:stored.counts,independentBodyHash:true,independentPartitionCheck:true,offlineReplayIdentical:true,disposition:'diagnostic-only',authority:c.source.authority,document:c.source.document,license:c.source.review.license,attribution:c.source.review.attribution};
  await writeFile(join(dir,'verification.json'),JSON.stringify(result,null,2)+'\n');
  return result;
}
