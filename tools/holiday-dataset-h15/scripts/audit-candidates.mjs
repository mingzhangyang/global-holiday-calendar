import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {assert, canonicalJson} from '../lib/contract.mjs';
import {inspectCandidateRun, compareCandidateAudits} from '../lib/candidate-audit.mjs';
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const [mode, ...args] = process.argv.slice(2);
if (mode === 'inspect') {
  const [directory, output, expectedCommit] = args;
  assert(directory && output && expectedCommit, 'usage: audit-candidates.mjs inspect CANDIDATE_DIR OUTPUT_JSON EXPECTED_COMMIT');
  const config = await readJson(new URL('../config/countries.json', import.meta.url));
  const officialChecks = await readJson(new URL('../config/official-checks.json', import.meta.url));
  const result = await inspectCandidateRun({directory: resolve(directory), config, officialChecks, expectedCommit});
  await writeFile(output, canonicalJson(result), {flag: 'wx'});
  console.log(JSON.stringify({expectedCountryYears: result.expectedCountryYears, totals: result.totals, years: [2015, 2027, 2035].map(year => ({year, ...result.byYear[year]})), officialChecks: result.officialChecks, gates: result.gates, reviewSignals: result.reviewSignals, releaseEligible: 0}, null, 2));
  if (!Object.values(result.gates).every(Boolean)) process.exitCode = 2;
} else if (mode === 'compare') {
  const [left, right, output] = args;
  assert(left && right && output, 'usage: audit-candidates.mjs compare PLUS14_JSON MINUS11_JSON OUTPUT_JSON');
  const result = compareCandidateAudits(await readJson(left), await readJson(right));
  await writeFile(output, canonicalJson(result), {flag: 'wx'});
  console.log(JSON.stringify({...result, differences: result.differences.length}, null, 2));
  if (!result.byteParity || !result.bothCandidateAuditGatesPass) process.exitCode = 2;
} else throw new Error('mode must be inspect or compare');
