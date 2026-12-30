// Monthly check (.github/workflows/maintenance.yml): is the live site healthy,
// are the build tools and holiday database current, and has an authority
// published a calendar that is not official here yet? Reads only.
//
//   node dataset/maintenance.mjs --site https://holidays.orangely.xyz --out report.md
//
// Without --site the live site is skipped. Problems go into the report; the
// exit code is 0 unless this script itself fails.
import { execFile } from 'node:child_process';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { robotsAllowed } from './intelligence/robots.mjs';
import { confirmCommand, officialFindings } from './lib/official-watch.mjs';

const { values } = parseArgs({ options: { site: { type: 'string' }, out: { type: 'string' }, today: { type: 'string', default: new Date().toISOString().slice(0, 10) } } });
const config = async name => JSON.parse(await readFile(new URL(`./config/${name}.json`, import.meta.url), 'utf8'));
const headers = { 'user-agent': 'Mozilla/5.0 (compatible; holiday-calendar-source-check/1.0)' };

const run = (command, args) => new Promise(resolve => execFile(command, args, { timeout: 180_000, maxBuffer: 2 ** 26 },
  (error, stdout, stderr) => resolve({ code: error ? error.code ?? 1 : 0, output: stdout + stderr })));
async function read(url) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (response && response.status < 500) return response;
    if (attempt === 2) return response;
    await wait(3000);
  }
}
/** Only public pages whose robots.txt allows it; anything else is left to a person. */
async function readSource({ url }) {
  const { origin, pathname } = new URL(url), robots = await read(`${origin}/robots.txt`);
  if (!robots || !(robots.status === 404 || (robots.ok && robotsAllowed(await robots.text(), pathname)))) return undefined;
  const response = await read(url);
  return response?.ok ? response.text() : undefined;
}

async function siteChecks(site) {
  const problems = [];
  for (const [name, args] of [
    ['Site security and API', ['dataset/production-security-smoke.mjs', site]],
    ['Holiday data and feeds', ['dataset/production-smoke.mjs', site, '--expect-h24']],
    ['Search engine pages', ['scripts/seo-smoke.mjs', site]],
    ['Pages in a real browser', ['dataset/production-browser-smoke.mjs', site]]
  ]) {
    let result = await run(process.execPath, args);
    // One slow response is not news; two failures in a row are.
    if (result.code) { await wait(15_000); result = await run(process.execPath, args); }
    console.log(`${result.code ? 'FAIL' : 'ok  '} ${name}`);
    if (result.code) { console.log(result.output); problems.push(`**${name}**: \`node ${args.join(' ')}\` fails. Details are in the log of this run.`); }
  }
  return problems;
}
async function toolChecks() {
  const problems = [], audit = await run('npm', ['audit', '--json', '--audit-level=high']);
  const found = JSON.parse(audit.output.slice(audit.output.indexOf('{'))).metadata?.vulnerabilities;
  if (!found) console.log('npm audit gave no result this time');
  else if (found.high + found.critical) problems.push(`**Build tools**: ${found.high + found.critical} serious known vulnerabilities. Run \`npm audit\`, then \`npm update\`.`);
  // The pinned engine carries every country's rules. Old rules go wrong slowly and silently.
  const used = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).devDependencies['date-holidays'];
  const registry = await read('https://registry.npmjs.org/date-holidays');
  if (registry?.ok) {
    const { time } = await registry.json(), major = `${used.split('.')[0]}.`;
    const latest = Object.keys(time).filter(v => v.startsWith(major) && !v.includes('-')).sort((a, b) => time[a] < time[b] ? 1 : -1)[0];
    if (Date.parse(time[latest]) - Date.parse(time[used]) > 270 * 86_400_000) problems.push(`**Holiday database**: date-holidays ${latest} is out; this app uses ${used}, more than nine months older. See docs/H2-engine-updates.md.`);
  }
  console.log(`${problems.length ? 'FAIL' : 'ok  '} Build tools and holiday database`);
  return problems;
}
async function calendarChecks() {
  const [{ sources }, evidence, projections] = await Promise.all([config('official-watch'), config('official-evidence'), config('rule-projections')]);
  const bodies = new Map();
  await Promise.all(sources.filter(s => s.read !== 'by-hand').map(async source => {
    const body = await readSource(source);
    if (body === undefined) console.log(`not readable this time: ${source.url}`); else bodies.set(source.id, body);
  }));
  const findings = officialFindings({ sources, evidence, projections, today: values.today, bodies });
  console.log(`${findings.length ? 'NEWS' : 'ok  '} Official calendars (${bodies.size} sources read)`);
  return findings.map(finding => {
    const command = confirmCommand(finding, projections);
    return `**${finding.name} ${finding.year}** (${finding.path}): ${finding.text} ${finding.url}` + (command ? `\n  If the dates agree: \`${command}\`` : '');
  });
}

const [site, tools, calendars] = await Promise.all([values.site ? siteChecks(values.site) : [], toolChecks(), calendarChecks()]);
const section = (title, items) => items.length ? [`## ${title}`, '', ...items.map(item => `- ${item}`), ''] : [];
const attention = site.length + tools.length + calendars.length > 0;
const report = attention ? [...section('Site', site), ...section('Tools', tools), ...section('Official calendars', calendars),
  'This list is updated once a month and closes itself when nothing is left.'].join('\n') + '\n' : 'Nothing needs attention.\n';
console.log(`\n${report}`);
if (values.out) await writeFile(values.out, report);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `attention=${attention}\n`);
