// node dataset/uid-audit.mjs <old-data> <new-data> [reviewed-uid-decisions.json approved-uid-history.json]
import { readFile } from 'node:fs/promises';
import { assert } from './lib/contract.mjs';
import { readSnapshot } from './lib/dataset-diff.mjs';
import { verifyInitialUidContinuity, verifyUidRevision } from './lib/uid-migration.mjs';
const [before, after, reviewPath, historyPath, ...rest] = process.argv.slice(2);
assert(before && after && !rest.length, 'usage: node dataset/uid-audit.mjs <old-data> <new-data> [reviewed-uid-decisions.json approved-uid-history.json]');
const old = await readSnapshot(before), current = await readSnapshot(after);
const initial = old.manifest.schema === 'global-holiday-dataset-v2';
assert(initial ? !reviewPath && !historyPath : reviewPath && historyPath,
  'initial migration takes no review/history files; later revisions require decisions and the previous approved UID history');
const config = reviewPath ? JSON.parse(await readFile(reviewPath, 'utf8')) : undefined;
const history = historyPath ? JSON.parse(await readFile(historyPath, 'utf8')) : undefined;
console.log(JSON.stringify(initial
  ? verifyInitialUidContinuity(old, current) : verifyUidRevision(old, current, config, history), null, 2));
