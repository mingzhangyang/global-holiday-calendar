// node dataset/diff.mjs <before-data-dir> <after-data-dir> > h2-dataset-diff.json
import { readSnapshot, compareSnapshots } from './lib/dataset-diff.mjs';
import { assert } from './lib/contract.mjs';

const [before, after, ...rest] = process.argv.slice(2);
assert(before && after && (rest.length === 0 || (rest.length === 1 && rest[0] === '--scope-migration')), 'usage: node dataset/diff.mjs <before-data-dir> <after-data-dir> [--scope-migration]');
const [oldData, newData] = await Promise.all([readSnapshot(before), readSnapshot(after)]);
console.log(JSON.stringify(compareSnapshots(oldData, newData, { scopeMigration: rest.length === 1 }), null, 2));
