import { describe, expect, it } from 'vitest';
import type { HolidayLike } from '../types';
import { SUPPORTED_LANGUAGES } from '../services/i18nService';
import { CONTENT_PACKS, CURATED_CULTURAL_INFO } from '../data/holidayContentPacks';
import { SOLAR_TERM_DESCRIPTIONS, SOLAR_TERM_NAMES } from '../data/solarTermContent';
import { loadTrivia } from '../data/trivia';
import { getChineseSolarTerms, getAstronomicalEvents } from '../../worker/observances.js';
import { getHolidayContent, getSolarTermKey, getContentLanguage } from './holidayContent';
import { getHolidayDisplayName, getHolidaySecondaryName } from './holidayDisplay';
import { generateGoogleCalendarUrl, generateIcsContent, buildHolidayUid, buildHolidayShareUrl } from './calendarExport';
import { filterLocalHolidays } from './holidaySearch';

const languages = Object.keys(SUPPORTED_LANGUAGES);
const raw = getChineseSolarTerms(2026) as (HolidayLike & { date: string })[];
const snow = { ...raw.find(row => row.sourceKey === 'major-snow')!, verification: 'rule-predicted' as const };

describe('H6 holiday content locale contract', () => {
  it('has distinct, complete entries and display names for all 24 actual source keys in every supported locale', () => {
    expect(raw).toHaveLength(24);
    const keys = raw.map(row => row.sourceKey).sort();
    expect(Object.keys(CONTENT_PACKS).sort()).toEqual(languages.slice().sort());
    for (const language of languages) {
      expect(Object.keys(SOLAR_TERM_DESCRIPTIONS[language]).sort()).toEqual(keys);
      expect(Object.keys(SOLAR_TERM_NAMES[language]).sort()).toEqual(keys);
      const descriptions = raw.map(row => getHolidayContent(row, language).description);
      expect(new Set(descriptions).size).toBe(24);
      for (const description of descriptions) {
        expect(description).toContain(CONTENT_PACKS[language].solarContext);
        expect(description).toContain(CONTENT_PACKS[language].solarNonstatutory);
      }
      expect(Object.values(CONTENT_PACKS[language]).every(Boolean)).toBe(true);
      if (language !== 'en') expect(Object.keys(CURATED_CULTURAL_INFO[language])).toHaveLength(15);
    }
  });

  it('reproduces the December 7 screenshot and localizes content without changing the record', () => {
    expect(snow.date).toBe('2026-12-07');
    const before = JSON.stringify(snow);
    const zh = getHolidayContent(snow, 'zh-CN');
    expect(zh.description).toContain('黄经255°');
    expect(zh.description).toContain('冬季第三个节气');
    expect(zh.description).not.toContain('Major Snow');
    expect(zh.culturalInfo?.origin).toContain('古代中国');
    expect(getHolidayContent(snow, 'zh-TW').description).toContain('黃經255°');
    expect(getHolidayContent(snow, 'en').description).toContain('255°');
    expect(getHolidayDisplayName(snow, 'zh-CN')).toBe('大雪');
    expect(getHolidayDisplayName(snow, 'ko')).toBe('대설');
    expect(getHolidayDisplayName(snow, 'en')).toBe('Major Snow');
    expect(getHolidaySecondaryName(snow, 'zh-CN')).toBe('Major Snow');
    expect(getHolidayDisplayName(snow, 'fr')).toBe('Grande neige');
    expect(JSON.stringify(snow)).toBe(before);
  });

  it('matches a legacy calculated record without reclassifying statutory Qingming', () => {
    expect(getSolarTermKey({ ...snow, sourceKey: undefined })).toBe('major-snow');
    expect(getSolarTermKey({ ...snow, countryCode: 'JP' })).toBeUndefined();
    const qingming: HolidayLike = { countryCode: 'CN', name: 'Qingming', localName: '清明',
      legalNature: 'statutory', type: 'public', scope: 'public', source: 'date-holidays', global: true };
    expect(getSolarTermKey(qingming)).toBeUndefined();
    expect(getHolidayContent(qingming, 'zh-CN').description).toBe(CONTENT_PACKS['zh-CN'].statutory);
    expect(getSolarTermKey({ ...snow, legalNature: 'statutory' })).toBeUndefined();
  });

  it('does not infer legal status from public category or lose regional distinctions', () => {
    const base: HolidayLike = { countryCode: 'DE', name: 'Example', type: 'public', scope: 'extended', global: false };
    expect(getHolidayContent(base, 'zh-CN').description).toBe(CONTENT_PACKS['zh-CN'].regionalOther);
    expect(getHolidayContent({ ...base, legalNature: 'statutory' }, 'zh-CN').description).toBe(CONTENT_PACKS['zh-CN'].regionalStatutory);
    expect(getHolidayContent({ ...base, legalNature: 'bank' }, 'zh-CN').description).toBe(CONTENT_PACKS['zh-CN'].regionalBank);
    expect(getHolidayContent({ ...base, jurisdiction: 'DE/BY', verification: 'rule-predicted' }, 'zh-CN').description).toBe(CONTENT_PACKS['zh-CN'].predicted);
  });

  it('keeps unrecognized original prose explicitly separate, and translates known cultural fields', () => {
    const unknown: HolidayLike = { name: 'Example', description: 'Unique source sentence.', culturalInfo: { origin: 'Original origin' } };
    const localized = getHolidayContent(unknown, 'ja');
    expect(localized.description).not.toContain('Unique source sentence');
    expect(localized.originalDescription).toBe(unknown.description);
    expect(localized.originalCulturalInfo).toEqual(unknown.culturalInfo);
    expect(getHolidayContent({ name: 'Christmas Day', culturalInfo: {
      origin: 'Christian tradition', significance: 'Celebrates the birth of Jesus Christ', traditions: 'Gift-giving, family meals, Christmas trees, church services'
    } }, 'zh-CN').culturalInfo?.significance).toContain('耶稣基督');
    expect(getContentLanguage('constructor')).toBe('en');
  });

  it('localizes calculated sources without treating the March equinox as a northern spring everywhere', () => {
    const march = getAstronomicalEvents(2026, 'AU').find(row => row.sourceKey === 'march') as HolidayLike;
    expect(getHolidayContent(march, 'zh-CN').description).toBe(CONTENT_PACKS['zh-CN'].equinox);
    expect(getHolidayContent({ name: 'Setsubun', source: 'japanese-calendar' }, 'fr').description).toBe(CONTENT_PACKS.fr.japanese);
  });

  it('localizes single-event exports while preserving canonical UID, date, status and share identity', () => {
    const original = buildHolidayUid(snow);
    const unfolded = generateIcsContent(snow, 'zh-CN').replace(/\r\n[ \t]/g, '');
    expect(unfolded).toContain('UID:' + original);
    expect(unfolded).toContain('SUMMARY:大雪');
    expect(unfolded).toContain('黄经255°');
    expect(unfolded).toContain('DTSTART;VALUE=DATE:20261207');
    expect(unfolded).toContain('STATUS:TENTATIVE');
    expect(generateIcsContent(snow, 'en').replace(/\r\n[ \t]/g, '')).toContain('UID:' + original);
    const url = new URL(generateGoogleCalendarUrl(snow, 'zh-TW'));
    expect(url.searchParams.get('text')).toContain('大雪');
    expect(url.searchParams.get('details')).toContain('黃經255°');
    expect(url.searchParams.get('details')).not.toContain('Cultural celebration');
    expect(new URL(buildHolidayShareUrl(snow, 'https://example.com/')).searchParams.get('holiday')).toBe(snow.name);
  });

  it('searches localized labels and text without dropping canonical names', () => {
    expect(filterLocalHolidays(raw, '대설', 'ko')).toEqual([raw.find(row => row.sourceKey === 'major-snow')]);
    expect(filterLocalHolidays(raw, '黄经255°', 'zh-CN')).toHaveLength(1);
    expect(filterLocalHolidays(raw, 'major snow', 'zh-CN')).toHaveLength(1);
  });

  it('loads all 32 curated trivia IDs in each locale', async () => {
    const original = await loadTrivia('en');
    expect(original).toHaveLength(32);
    for (const language of languages) {
      const data = await loadTrivia(language);
      expect(data.map(row => [row.id, row.countryCode])).toEqual(original.map(row => [row.id, row.countryCode]));
      expect(data.every(row => row.title.trim() && row.customs.trim())).toBe(true);
      if (language !== 'en') expect(data[0].customs).not.toBe(original[0].customs);
    }
  });
});
