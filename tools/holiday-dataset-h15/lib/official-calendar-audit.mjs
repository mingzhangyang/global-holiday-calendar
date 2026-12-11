import {assert, isCountry, isYear, isDate, nonempty, canonicalJson, canonicalType} from './contract.mjs';

// Independent national/region-level probe, before the candidate adapter merges
// jurisdictions. The official scopes are not interchangeable. In particular,
// OPM observes federal workdays and GOV.UK lists bank holidays. Extra nominal
// weekend dates are review signals, not automatically deleted or relabeled.
export function compareOfficialCalendar(Engine, spec) {
  assert(isCountry(spec.country) && isYear(spec.year) && nonempty(spec.authority) && nonempty(spec.reference) && Array.isArray(spec.dates) && spec.dates.length > 0, 'invalid official calendar spec');
  assert(!spec.state || /^[A-Z0-9_-]+$/.test(spec.state), 'invalid state');
  const expected = spec.dates.map(date => `${spec.year}-${date}`);
  assert(new Set(expected).size === expected.length && expected.every(date => isDate(date,spec.year)), 'invalid official date set');
  const catalog = new Engine();
  assert(Object.hasOwn(catalog.getCountries('en') ?? {}, spec.country), 'engine country missing');
  if (spec.state) assert(Object.hasOwn(catalog.getStates(spec.country, 'en') ?? {}, spec.state), 'engine state missing');
  const instance = new Engine(spec.country, spec.state, undefined, {languages:['en']});
  const data = new Map();
  for (const year of [spec.year-1,spec.year,spec.year+1]) {
    const rows = instance.getHolidays(year);
    assert(Array.isArray(rows), 'bad engine result');
    for (const h of rows) {
      assert(nonempty(h?.date) && nonempty(h.name) && nonempty(h.rule), 'bad engine field');
      const date = h.date.slice(0,10);
      assert(isDate(date,Number(date.slice(0,4))), 'bad engine date');
      if (!isDate(date,spec.year) || canonicalType(h.type) !== 'public') continue;
      const row={date,name:h.name.trim(),rule:h.rule,providerType:h.type,substitute:h.substitute===true};
      data.set(canonicalJson(row), row);
    }
  }
  const publicRows=[...data.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'en')||a.rule.localeCompare(b.rule,'en'));
  const actual = new Set(publicRows.map(h=>h.date));
  const missing = expected.filter(date=>!actual.has(date)).sort();
  const extra = publicRows.filter(h=>!expected.includes(h.date));
  return {country:spec.country,state:spec.state??null,year:spec.year,authority:spec.authority,reference:spec.reference,expectedDateCount:expected.length,actualDateCount:actual.size,matchedDateCount:expected.length-missing.length,missing,extra,publicRows,exactDateMatch:missing.length===0&&extra.length===0,reviewRequired:missing.length>0||extra.length>0};
}
