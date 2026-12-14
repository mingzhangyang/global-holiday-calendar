// node dataset/diff.mjs <before-data-dir> <after-data-dir> > h2-dataset-diff.json
import { readFile } from 'node:fs/promises';
import { verifyReviewedRegionalMigration } from './lib/reviewed-regional-migration.mjs';
import { readSnapshot, compareSnapshots } from './lib/dataset-diff.mjs';
import { assert } from './lib/contract.mjs';
import { PUBLIC_SCHEMA } from '../shared/public-identity.js';
import { legacyIdentitySnapshot } from './lib/identity-adoption.mjs';
import { verifyInitialUidContinuity } from './lib/uid-migration.mjs';

const [before, after, ...rest] = process.argv.slice(2);
const reviewedMigration = rest[0] === '--regional-review-migration';
assert(before && after && (rest.length === 0 || (rest.length === 1 && ['--scope-migration', '--identity-migration'].includes(rest[0])) ||
  (reviewedMigration && rest.length === 3)), 'usage: node dataset/diff.mjs <before-data-dir> <after-data-dir> [--scope-migration|--identity-migration|--regional-review-migration <before-reviews> <after-reviews>]');
const [oldData, newData] = await Promise.all([readSnapshot(before), readSnapshot(after)]);
const mode = rest[0];
const identityMigration = mode === '--identity-migration';
if (identityMigration) assert(oldData.manifest.schema === 'global-holiday-dataset-v2' && newData.manifest.schema === PUBLIC_SCHEMA, 'identity migration requires v2 -> v3');
const projected = newData.manifest.schema === PUBLIC_SCHEMA && (identityMigration || mode === '--scope-migration')
  ? legacyIdentitySnapshot(newData) : newData;
const diff = compareSnapshots(oldData, projected, { scopeMigration: mode === '--scope-migration' });
if (identityMigration) {
  const counts = diff.counts;
  assert(counts.added === 0 && counts.removed === 0 && counts.changed === 0 &&
    Object.values(diff.coverage).every(entries => entries.length === 0), 'identity migration changed legacy projection');
  diff.identity = 'v2 -> v3 explicit identity allocation; legacy row fields and subscription UIDs unchanged';
  diff.after = newData.manifest;
  diff.uidContinuity = verifyInitialUidContinuity(oldData, newData);
}
if (reviewedMigration) {
  assert(oldData.manifest.schema === PUBLIC_SCHEMA && newData.manifest.schema === PUBLIC_SCHEMA, 'regional review migration requires same public identity schema');
  const [oldReviews, newReviews] = await Promise.all(rest.slice(1).map(async path => JSON.parse(await readFile(path, 'utf8'))));
  diff.reviewedRegionalMigration = verifyReviewedRegionalMigration(oldData, newData, diff, oldReviews, newReviews);
  diff.identity = 'same public identity schema; only exact newly registered regional review decisions may change';
}
console.log(JSON.stringify(diff, null, 2));
