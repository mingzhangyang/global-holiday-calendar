import {readdir,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
for(const dir of ['lib','scripts','test','integration'])for(const f of await readdir(new URL(`../${dir}/`,import.meta.url)))if(f.endsWith('.mjs'))execFileSync(process.execPath,['--check',resolve(dir,f)],{stdio:'inherit'});
const config=JSON.parse(await readFile(new URL('../config/countries.json',import.meta.url),'utf8'));const rule=config.ruleCountries.split(' '),popular=config.h1Popular.split(' ');
if(rule.length!==199||new Set(rule).size!==199||popular.length!==56||popular.some(c=>!rule.includes(c)))throw new Error('inventory mismatch');
console.log('Syntax check passed; pinned rule inventory 199/199, H1 popular list 56/56 (file presence only).');
