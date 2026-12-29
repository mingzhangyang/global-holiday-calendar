// Compare a calculated calendar with the official list. If the dates agree and
// --write is given, publish it as official: same events and UIDs, new status.
//
//   node dataset/confirm.mjs us-2028-md-state-employee --dates 2028-01-17,2028-02-21,... \
//     --source-id md-dbm-2028 --authority "..." --url https://... --document "..." --write
//
// Needs a current build (npm run build:data). Exit code 2 means the dates differ.
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { compareDates, confirmProjection } from './lib/confirm-projection.mjs';
import { buildProjections } from './lib/rule-projections.mjs';
import { loadBaseline } from './intelligence/candidates.mjs';

const { values, positionals: [id] } = parseArgs({ allowPositionals: true, options: { dates: { type: 'string' }, 'source-id': { type: 'string' },
  authority: { type: 'string' }, url: { type: 'string' }, document: { type: 'string' }, write: { type: 'boolean', default: false },
  'public-data': { type: 'string', default: 'public/data' }, cache: { type: 'string', default: '.cache/dataset' } } });
const FILES = { evidence: 'official-evidence', corrections: 'official-corrections', publication: 'official-publication', rules: 'holiday-rules', intake: 'us-state-governance' };
const config = name => new URL(`./config/${name}.json`, import.meta.url);
const texts = Object.fromEntries(await Promise.all(Object.entries(FILES).map(async ([key, name]) => [key, await readFile(config(name), 'utf8')])));
const projections = JSON.parse(await readFile(config('rule-projections'), 'utf8'));
const projection = projections.scopes.find(s => s.id === id);
if (!projection || !values.dates) {
  console.error(`Usage: node dataset/confirm.mjs <id> --dates YYYY-MM-DD,...\nCalculated calendars: ${projections.scopes.map(s => s.id).join(', ')}`);
  process.exit(1);
}
const dates = values.dates.split(',').map(d => d.trim()), { onlyOfficial, onlyCalculated } = compareDates(projection, dates);
if (onlyOfficial.length || onlyCalculated.length) {
  console.log(`${id} differs from the official list and needs a review:`);
  for (const date of onlyOfficial) console.log(`  official only:   ${date}`);
  for (const e of onlyCalculated) console.log(`  calculated only: ${e.date} ${e.name}`);
  process.exit(2);
}
console.log(`${id}: all ${dates.length} dates agree.`);
if (values.write) {
  const source = { id: values['source-id'], authority: values.authority, url: values.url, document: values.document };
  if (Object.values(source).some(v => !v)) throw new Error('--write needs --source-id, --authority, --url and --document');
  const { files } = await confirmProjection({ projections, id, dates, source, checkedOn: new Date().toISOString().slice(0, 10), texts,
    loadContext: evidence => loadBaseline({ publicData: values['public-data'], cache: values.cache, evidence }) });
  const next = await buildProjections({ evidence: JSON.parse(files.evidence), rules: JSON.parse(files.rules), intake: JSON.parse(files.intake) },
    async (country, year) => JSON.parse(await readFile(`${values['public-data']}/holidays/${country}/${year}.json`, 'utf8')));
  await Promise.all(Object.entries(FILES).map(([key, name]) => writeFile(config(name), files[key])));
  await writeFile(config('rule-projections'), JSON.stringify(next, null, 2) + '\n');
  console.log('Now official. Rebuild and run the tests and audits before publishing.');
}
