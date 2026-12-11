import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {assert, canonicalJson, isDigest} from './contract.mjs';
import {applyCorrections} from './generator.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = bytes => new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes);
const paths = (directory, country, year) => {
  const folder = resolve(directory, 'correction-evidence', country);
  return {folder, base:resolve(folder, `${year}.base.json`), patch:resolve(folder, `${year}.correction.json`)};
};

// Retain the unmodified engine+H1 candidate and the exact approved correction
// file, not a reserialized approximation. Both digests enter audit.json.
export async function stageCorrection(directory, raw, patchBytes) {
  assert(!Object.hasOwn(raw, 'correction'), 'correction base must be uncorrected');
  const baseBytes = Buffer.from(canonicalJson(raw));
  const candidate = await applyCorrections(raw, JSON.parse(decode(patchBytes)));
  assert(candidate.correction, 'missing correction payload');
  const evidence = {baseSha256:digest(baseBytes), patchSha256:digest(patchBytes)};
  const p = paths(directory, raw.country, raw.year);
  await mkdir(p.folder, {recursive:true});
  await writeFile(p.base, baseBytes, {flag:'wx'});
  await writeFile(p.patch, patchBytes, {flag:'wx'});
  return {candidate, evidence};
}

// A correction marker alone never authorizes a departure from engine rules.
// Re-read both exact inputs and replay the existing approval/base checks.
export async function inspectCorrection(directory, candidate, evidence) {
  if (!Object.hasOwn(candidate, 'correction') && evidence === undefined) return candidate;
  assert(candidate.correction && isDigest(evidence?.baseSha256) && isDigest(evidence?.patchSha256), 'missing correction evidence');
  const p = paths(directory, candidate.country, candidate.year);
  const [baseBytes, patchBytes] = await Promise.all([readFile(p.base), readFile(p.patch)]);
  assert(digest(baseBytes) === evidence.baseSha256 && digest(patchBytes) === evidence.patchSha256, 'correction evidence hash mismatch');
  const baseText = decode(baseBytes), raw = JSON.parse(baseText);
  assert(baseText === canonicalJson(raw) && !Object.hasOwn(raw, 'correction'), 'invalid raw correction base');
  const replay = await applyCorrections(raw, JSON.parse(decode(patchBytes)));
  assert(replay.correction && canonicalJson(replay) === canonicalJson(candidate), 'correction replay mismatch');
  return raw;
}
