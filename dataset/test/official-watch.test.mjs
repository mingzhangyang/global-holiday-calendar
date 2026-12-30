import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confirmCommand, neededYears, officialFindings, onPage, pageText, readList } from '../lib/official-watch.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../config/${name}.json`, import.meta.url), 'utf8'));
const scope = (year, dates, extra = {}) => ({ id: `xx-${year}`, path: 'XX', basis: 'legal', year, comparisonPolicy: 'reviewed', events: dates.map(date => ({ date })), ...extra });
const source = (read, extra = {}) => ({ id: 'xx', name: 'Testland', calendars: ['XX|legal'], url: 'https://example.test/days', read, month: 10, ...extra });
const find = (source, { today = '2027-02-03', body, official = [scope(2027, ['2027-01-01'])], projected = [] } = {}) => officialFindings({ sources: [source], today,
  evidence: { scopes: official }, projections: { scopes: projected }, bodies: new Map(body === undefined ? [] : [['xx', body]]) }).map(f => [f.year, f.text]);

test('every official or calculated calendar has exactly one source to watch', () => {
  const watched = read('official-watch').sources.flatMap(s => s.calendars);
  const served = [...read('official-evidence').scopes.filter(s => s.comparisonPolicy === 'reviewed'), ...read('rule-projections').scopes].map(s => `${s.path}|${s.basis}`);
  assert.deepEqual([...watched].sort(), [...new Set(served)].sort());
});
test('the next year matters from November of the year before it', () => {
  assert.deepEqual(neededYears('2027-10-31'), [2027, 2028]);
  assert.deepEqual(neededYears('2027-11-03'), [2027, 2028, 2029]);
});
test('dates count only with their year or the right weekday', () => {
  const text = pageText('<style>1 May 2028</style><td>Monday&nbsp;17 January</td><td>February 21, 2028</td><td>01 March, 2028</td><td>Friday June 2</td>\u200b<td>4 July</td>');
  assert.deepEqual(['2028-01-17', '2028-02-21', '2028-03-01', '2028-06-02', '2028-07-04', '2028-05-01'].map(d => onPage(text, d)), [true, true, true, true, false, false]);
  assert.equal(onPage('Monday 17 January', '2027-01-17'), false);
});
test('machine-readable lists: a new year, agreement with calculated dates, and a later change', () => {
  const list = (...dates) => ['name,date', ...dates.map(d => d.replaceAll('-', '/') + ',x')].join('\n');
  assert.deepEqual(readList('cao', list('2027-01-01', '2028-1-3'), 'JP'), ['2027-01-01', '2028-01-03']);
  assert.deepEqual(readList('govuk', JSON.stringify({ scotland: { events: [{ date: '2029-01-01' }] } }), 'GB/SCT'), ['2029-01-01']);
  assert.deepEqual(find(source('cao'), { body: list('2027-01-01') }), []);
  assert.match(find(source('cao'), { body: list('2027-01-01', '2028-01-01') })[0][1], /published, 1 dates/);
  const projected = [scope(2028, ['2028-01-01'])];
  assert.match(find(source('cao'), { body: list('2027-01-01', '2028-01-01'), projected })[0][1], /all calculated dates agree/);
  assert.match(find(source('cao'), { body: list('2027-01-01', '2028-01-03'), projected })[0][1], /Only official: 2028-01-03\. Only calculated: 2028-01-01/);
  assert.deepEqual(find(source('cao'), { body: list('2027-01-01', '2027-06-15') }), [[2027, 'the official list changed. New: 2027-06-15. Removed: none.']]);
});
test('web pages: silent until the year appears, then the calculated dates are looked up', () => {
  const projected = [scope(2028, ['2028-01-17', '2028-02-21'])];
  assert.deepEqual(find(source('page'), { body: '<p>Holidays 2027</p>', projected }), []);
  assert.match(find(source('page'), { body: '<p>Holidays 2028: Monday January 17</p>', projected })[0][1], /shows 1 of our 2 calculated dates \(not found: 2028-02-21\)/);
  assert.deepEqual(find(source('page', { near: 'holiday' }), { body: 'Licences end in 2028' }), []);
});
test('sites that are not read, or cannot be read, become a yearly reminder', () => {
  for (const s of [source('by-hand'), source('page')]) {
    assert.deepEqual(find(s, { today: '2027-09-03' }), []);
    assert.match(find(s, { today: '2027-10-03' })[0][1], /please open it/);
    assert.deepEqual(find(s, { today: '2027-10-03', official: [scope(2027, []), scope(2028, [])] }), []);
  }
  for (const read of ['cao', 'govuk']) assert.match(find(source(read), { today: '2027-10-03', body: '<html>moved</html>' })[0][1], /please open it/);
});
test('a calculated calendar comes with the command that confirms it', () => {
  const projections = read('rule-projections'), plan = projections.scopes[0];
  const command = confirmCommand({ id: plan.id, path: plan.path, year: plan.year, url: 'https://example.test' }, projections);
  assert(command.startsWith(`node dataset/confirm.mjs ${plan.id} --dates ${plan.events[0].date},`));
  assert.equal(confirmCommand({ id: 'JP|national-statutory|2028' }, projections), null);
});
