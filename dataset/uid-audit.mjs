// node dataset/uid-audit.mjs <old-data> <new-data> [reviewed-uid-decisions.json]
import { readFile } from 'node:fs/promises';
import { assert } from './lib/contract.mjs';
import { readSnapshot } from './lib/dataset-diff.mjs';
import { verifyInitialUidContinuity, verifyUidRevision } from './lib/uid-migration.mjs';
const [before, after, reviewPath, ...rest] = process.argv.slice(2);
assert(before && after && !rest.length, 'usage: node dataset/uid-audit.mjs <old-data> <new-data> [reviewed-uid-decisions.json]');
const old = await readSnapshot(before), current = await readSnapshot(after);
const config = reviewPath ? JSON.parse(await readFile(reviewPath, 'utf8')) : undefined;
assert(!config || old.manifest.schema !== 'global-holiday-dataset-v2', 'initial migration uses the frozen legacy mapping, not manual UID decisions');
console.log(JSON.stringify(old.manifest.schema === 'global-holiday-dataset-v2'
  ? verifyInitialUidContinuity(old, current) : verifyUidRevision(old, current, config), null, 2));
