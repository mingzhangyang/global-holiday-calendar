// Keeps event identity stable across date-holidays releases.
//
// IDs and subscription UIDs are derived from the engine's rule strings, names
// and dates. A release that only rewrites a rule, respells a name or switches
// to typographic apostrophes would otherwise replace the events of every
// subscriber. dataset/config/engine-adapter.json maps those back to the
// published spelling; real date corrections pass through untouched.
import { assert, nonempty, SOURCE_VERSION } from './contract.mjs';
import { FEDERAL_HOLIDAYS } from '../../shared/federal-holidays.js';

const SUBSTITUTE = ' (substitute day)';
const own = (map, key) => map && Object.hasOwn(map, key) ? map[key] : undefined;

/** Typographic apostrophes and the ʿ/ʾ transliteration marks, as published. */
export const plainName = name => name.trim().replace(/[\u2019\u02bf\u02be]/g, "'");

function shift(date, days) {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

export function createEngineAdapter(config) {
  assert(config?.schema === 'global-holiday-engine-adapter-v1' && config.engineVersion === SOURCE_VERSION,
    'engine adapter was not reviewed for this date-holidays version');
  for (const field of ['names', 'ruleNames', 'rules', 'shiftDays', 'drop']) assert(config[field] && typeof config[field] === 'object', `engine adapter: missing ${field}`);

  function name(country, value) {
    const plain = plainName(value), names = own(config.names, country);
    const exact = own(names, plain);
    if (exact) return exact;
    const base = plain.endsWith(SUBSTITUTE) ? own(names, plain.slice(0, -SUBSTITUTE.length)) : undefined;
    return base ? base + SUBSTITUTE : plain;
  }

  /** @returns {{date: string, name: string, rule: string} | null} null: not used by this app */
  function adapt(country, holiday) {
    const { rule } = holiday;
    assert(nonempty(rule) && nonempty(holiday.name), 'missing engine field');
    if (own(config.drop, country)?.rules.includes(rule)) return null;
    const days = own(own(config.shiftDays, country), rule) ?? 0;
    const date = holiday.date.slice(0, 10);
    return {
      date: days ? shift(date, days) : date,
      name: own(own(config.ruleNames, country), rule) ?? name(country, holiday.name),
      rule: own(own(config.rules, country), rule) ?? rule
    };
  }

  /** Put back the federal holidays that the engine lists by province only. */
  adapt.prepare = (instance, country, path) => {
    for (const { rule, name: en, paths } of own(FEDERAL_HOLIDAYS, country) ?? []) {
      if (paths.includes(path)) assert(instance.setHoliday(rule, { name: { en }, type: 'public' }), `engine adapter: cannot keep ${path} ${rule}`);
    }
    return instance;
  };
  return adapt;
}
