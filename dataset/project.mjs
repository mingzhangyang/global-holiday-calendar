// Recalculate dataset/config/rule-projections.json from the reviewed rules.
// Needs a built dataset (npm run build:data) for the assigned event UIDs.
import { readFile, writeFile } from 'node:fs/promises';
import { buildProjections } from './lib/rule-projections.mjs';

const read = async path => JSON.parse(await readFile(path, 'utf8'));
const config = name => new URL(`./config/${name}.json`, import.meta.url);
const shardFor = (country, year) => read(new URL(`../public/data/holidays/${country}/${year}.json`, import.meta.url));
const result = await buildProjections({ evidence: await read(config('official-evidence')), rules: await read(config('holiday-rules')),
  intake: await read(config('us-state-governance')) }, shardFor);
await writeFile(config('rule-projections'), JSON.stringify(result, null, 2) + '\n');
for (const s of result.scopes) {
  console.log(`${s.id}: ${s.events.length} days, ${s.events.filter(e => !e.before).length} new UIDs, ${s.exclusions.length} engine days left out`);
}
