import { test } from 'vitest';
import assert from 'node:assert/strict';
import { generateCountryYear, appendObservances, checkOfficial } from '../lib/generator.mjs';
import { validateRows, SCHEMA } from '../lib/contract.mjs';
import { countryDefaultScope, legalNatureFor, validJurisdictionInventory, appliesToJurisdiction, parseJurisdictionSelection, selectHolidayRows } from '../../shared/holiday-jurisdictions.js';

const inventory = ['XX', 'XX/A', 'XX/B', 'XX/B/X', 'XX/B/Y', 'XX/C'];
const row = (name, date, jurisdictions, type = 'public', providerType = type) => ({
  name, localName: name, date, countryCode: 'XX', type, providerType,
  legalNature: legalNatureFor(type, providerType), global: jurisdictions.includes('XX'),
  scope: countryDefaultScope(type, jurisdictions.includes('XX')), jurisdictions,
  subdivisionCodes: [], substitute: false
});
const national = row('National day', '2027-01-01', ['XX']);
const state = row('State day', '2027-02-01', ['XX/A']);
const majority = row('Majority day', '2027-03-01', ['XX/A', 'XX/B']);
const childOnly = row('Child day', '2027-04-01', ['XX/B/X']);
const everyChild = row('Every child day', '2027-05-01', ['XX/B/X', 'XX/B/Y']);
const bank = row('Bank day', '2027-06-01', ['XX/B'], 'observance', 'bank');
const holidays = [national, state, majority, childOnly, everyChild, bank];

test('the country default is root statutory only, independent of regional population or count', () => {
  assert.equal(national.scope, 'public');
  assert.equal(state.type, 'public');
  assert.equal(state.scope, 'extended');
  assert.equal(majority.scope, 'extended');
  assert.deepEqual(selectHolidayRows(holidays, 'public'), [national]);
  assert.deepEqual(selectHolidayRows(holidays, 'all'), holidays);
});
test('statutory, bank, sector and unknown optional claims are not interchangeable', () => {
  assert.equal(legalNatureFor('public', 'public'), 'statutory');
  assert.equal(legalNatureFor('observance', 'bank'), 'bank');
  assert.equal(legalNatureFor('cultural', 'school'), 'sector');
  assert.equal(legalNatureFor('cultural', 'optional'), 'unknown');
  assert.equal(legalNatureFor('seasonal'), 'none');
});
test('selected state includes root, state and all-child statutory coverage, never partial children', () => {
  assert.deepEqual(selectHolidayRows(holidays, 'public', 'XX/B', inventory), [national, majority, everyChild]);
  assert.deepEqual(selectHolidayRows(holidays, 'all', 'XX/B', inventory), [national, majority, everyChild, bank]);
  assert.deepEqual(selectHolidayRows(holidays, 'public', 'XX/B/X', inventory), [national, majority, childOnly, everyChild]);
});
test('all listed states never imply a national rule', () => {
  const allStates = row('All states', '2027-09-01', ['XX/A', 'XX/B', 'XX/C']);
  assert.equal(appliesToJurisdiction(allStates, 'XX', inventory), false);
  assert.equal(allStates.scope, 'extended');
});
test('inventory must contain root and all parent paths, without duplicates', () => {
  assert.equal(validJurisdictionInventory('XX', inventory), true);
  assert.equal(validJurisdictionInventory('XX', ['XX/A']), false);
  assert.equal(validJurisdictionInventory('XX', ['XX', 'XX/B/X']), false);
  assert.equal(validJurisdictionInventory('XX', ['XX', 'XX/A', 'XX/A']), false);
  assert.equal(validJurisdictionInventory('XX', ['XX', 'YY/A']), false);
  assert.equal(validJurisdictionInventory('XX', ['XX', 'XX/A/B/C']), false);
});
test('unknown or malformed region selection cannot be silently treated as a national query', () => {
  const parse = (query, countries = ['XX']) => parseJurisdictionSelection(new URLSearchParams(query), countries);
  assert.equal(parse('').jurisdiction, null);
  assert.equal(parse('jurisdiction=XX/B/X').jurisdiction, 'XX/B/X');
  for (const query of ['jurisdiction=', 'jurisdiction=YY/B', 'jurisdiction=XX', 'jurisdiction=XX/B&jurisdiction=XX/C']) {
    assert.ok(parse(query).error, query);
  }
  assert.ok(parse('jurisdiction=XX/A', ['XX', 'YY']).error);
  assert.throws(() => selectHolidayRows(holidays, 'public', 'XX/Z', inventory), /Unknown jurisdiction/);
});
test('v2 contract rejects demotion, regional leakage, unknown paths and an empty root default', () => {
  assert.equal(SCHEMA, 'global-holiday-dataset-v2');
  assert.equal(validateRows(holidays, 'XX', 2027, inventory), holidays);
  assert.throws(() => validateRows([national, { ...state, type: 'cultural' }], 'XX', 2027, inventory), /legal nature/);
  assert.throws(() => validateRows([national, { ...state, scope: 'public' }], 'XX', 2027, inventory), /invalid normalized holiday/);
  assert.throws(() => validateRows([national, { ...state, jurisdictions: ['XX/Z'] }], 'XX', 2027, inventory), /unknown or duplicate/);
  assert.throws(() => validateRows([national, { ...state, jurisdictions: ['XX/A', 'XX/A'] }], 'XX', 2027, inventory), /unknown or duplicate/);
  assert.throws(() => validateRows([national, { ...state, providerType: 'mystery' }], 'XX', 2027, inventory), /invalid provider type/);
  assert.throws(() => validateRows([state], 'XX', 2027, inventory), /no public holidays in country default/);
});

// A synthetic engine exercises the actual adapter, not merely the filter.
// It deliberately has different legal coverage despite the same calendar year.
class Engine {
  constructor(country, state, region) { this.state = state; this.region = region; }
  getCountries() { return { XX: 'Testland' }; }
  getStates() { return { A: 'A', B: 'B', C: 'C' }; }
  getRegions(country, state) { return state === 'B' ? { X: 'X', Y: 'Y' } : {}; }
  getHolidays(year) {
    const h = (date, name, type = 'public') => ({ date: `${year}-${date} 00:00:00`, name, type, rule: date });
    const rows = [h('01-01', 'National day')];
    if (this.state === 'A') rows.push(h('02-01', 'State day'));
    if (this.state === 'A' || this.state === 'B') rows.push(h('03-01', 'Majority day'));
    if (this.state === 'B' && this.region === 'X') rows.push(h('04-01', 'Child day'));
    if (this.state === 'B' && this.region) rows.push(h('05-01', 'Every child day'));
    if (this.state === 'B') rows.push(h('06-01', 'Bank day', 'bank'));
    return rows;
  }
}
test('adapter keeps regional statutory types for one, most, or all listed subdivisions', () => {
  const candidate = generateCountryYear(Engine, 'XX', 2027);
  const result = Object.fromEntries(candidate.holidays.map(h => [h.name, h]));
  for (const name of ['State day', 'Majority day', 'Child day', 'Every child day']) {
    assert.equal(result[name].type, 'public');
    assert.equal(result[name].legalNature, 'statutory');
    assert.equal(result[name].scope, 'extended');
    assert.equal(result[name].global, false);
  }
  assert.deepEqual(result['Every child day'].jurisdictions, ['XX/B/X', 'XX/B/Y']);
  assert.equal(result['Bank day'].legalNature, 'bank');
  assert.deepEqual(candidate.jurisdictionInventory, inventory);
});
test('official national sample cannot be satisfied by a regional majority; state samples use full coverage', () => {
  const c = generateCountryYear(Engine, 'XX', 2027);
  const check = (date, state, excludedState) => checkOfficial(c, [{ country: 'XX', year: 2027, date: `2027-${date}`, state, excludedState }])[0].passed;
  assert.equal(check('03-01'), false);
  assert.equal(check('03-01', 'B', 'C'), true);
  assert.equal(check('04-01', 'B'), false);
  assert.equal(check('05-01', 'B'), true);
  assert.equal(check('01-01', 'B', 'C'), false);
  assert.equal(check('06-01', 'B'), false);
});
test('calculated observance receives a non-statutory legal claim', () => {
  const c = generateCountryYear(Engine, 'XX', 2027);
  const result = appendObservances(c, [{ countryCode: 'XX', date: '2027-06-21', name: 'Solstice', type: 'seasonal', scope: 'extended' }]);
  assert.equal(result.holidays.find(h => h.name === 'Solstice').legalNature, 'none');
});
